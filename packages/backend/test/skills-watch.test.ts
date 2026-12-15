import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SkillSource } from "../src/skills/sources.js";
import { skillEventCounts, watchSkills } from "../src/skills/watch.js";

const tempRoot = (): string => mkdtempSync(join(tmpdir(), "skill-watch-"));
const source = (id: string, root: string): SkillSource => ({
  id,
  agent: "claude-code",
  scope: "user",
  root,
  layout: "plain",
  namespace: "",
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 4_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(25);
}

describe("skill watcher", () => {
  it("ignores .in_use, .staging, .trash, node_modules and .git paths", () => {
    expect(skillEventCounts("design/SKILL.md")).toBe(true);
    expect(skillEventCounts("synced\\bucket\\x\\SKILL.md")).toBe(true);
    for (const p of [
      ".in_use",
      ".staging/123/SKILL.md",
      "a/.trash/b",
      "node_modules/x/SKILL.md",
      "x/.git/HEAD",
      "synced\\.in_use\\1",
    ])
      expect(skillEventCounts(p)).toBe(false);
  });

  it("reports one scan per source for a burst of changes, and none for ignored paths", async () => {
    const a = tempRoot();
    const b = tempRoot();
    const seen: string[] = [];
    const stop = watchSkills({
      sources: () => [source("a", a), source("b", b)],
      debounceMs: 150,
      onSource: (s) => seen.push(s.id),
      onError: (e) => {
        throw e;
      },
    });
    try {
      // macOS may deliver the root creation late or miss writes made while the
      // watcher starts. Probe only during setup and leave time for the debounce.
      const ready = () => seen.includes("a") && seen.includes("b");
      for (let i = 0; i < 10 && !ready(); i++) {
        if (!seen.includes("a")) writeFileSync(join(a, "ready.md"), String(i));
        if (!seen.includes("b")) writeFileSync(join(b, "ready.md"), String(i));
        await until(ready, 400);
      }
      expect(seen).toEqual(expect.arrayContaining(["a", "b"]));
      await wait(400);
      seen.length = 0;

      // Ignored: nothing may come of it.
      mkdirSync(join(a, ".in_use"), { recursive: true });
      writeFileSync(join(a, ".in_use", "1234"), "x");
      await wait(400);
      expect(seen).toEqual([]);

      // A burst in a, one change in b.
      for (let i = 0; i < 5; i++) {
        mkdirSync(join(a, `s${i}`), { recursive: true });
        writeFileSync(join(a, `s${i}`, "SKILL.md"), "x");
      }
      mkdirSync(join(b, "s"), { recursive: true });
      writeFileSync(join(b, "s", "SKILL.md"), "x");
      await until(() => seen.includes("a") && seen.includes("b"));
      await wait(400); // no second report for the same burst
      expect(seen.filter((id) => id === "a")).toHaveLength(1);
      expect(seen.filter((id) => id === "b")).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it("watches the real folder behind a link too, and the source it belongs to is reported", async () => {
    const base = tempRoot();
    const real = join(base, "real");
    const linked = join(base, "linked");
    mkdirSync(real, { recursive: true });
    try {
      symlinkSync(real, linked, "junction");
    } catch {
      return; // this machine doesn't allow links
    }
    const seen: string[] = [];
    const stop = watchSkills({
      sources: () => [source("l", linked)],
      debounceMs: 100,
      onSource: (s) => seen.push(s.id),
      onError: () => {},
    });
    try {
      mkdirSync(join(real, "x"), { recursive: true });
      writeFileSync(join(real, "x", "SKILL.md"), "x");
      await until(() => seen.length > 0);
      expect(seen).toEqual(["l"]);
    } finally {
      stop();
    }
  });

  it("a plugin list change asks to list again; other files in that folder do not", async () => {
    const dir = tempRoot();
    let discovered = 0;
    const stop = watchSkills({
      sources: () => [],
      discovery: () => [{ dir, files: ["plugins.json"] }],
      debounceMs: 100,
      onSource: () => {},
      onDiscover: () => discovered++,
      onError: () => {},
    });
    try {
      writeFileSync(join(dir, "other.txt"), "x");
      await wait(350);
      expect(discovered).toBe(0);
      writeFileSync(join(dir, "plugins.json"), "{}");
      await until(() => discovered > 0);
      expect(discovered).toBe(1);
    } finally {
      stop();
    }
  });

  it("skips a missing folder, picks it up on refresh, and stop ends everything without throwing", async () => {
    const base = tempRoot();
    const root = join(base, "later");
    const seen: string[] = [];
    const stop = watchSkills({
      sources: () => [source("later", root)],
      debounceMs: 100,
      onSource: (s) => seen.push(s.id),
      onError: () => {},
    });
    mkdirSync(root, { recursive: true });
    stop.refresh();
    writeFileSync(join(root, "SKILL.md"), "x");
    await until(() => seen.length > 0);
    expect(seen).toEqual(["later"]);
    stop();
    writeFileSync(join(root, "again.md"), "x");
    await wait(300);
    expect(seen).toEqual(["later"]);
    expect(() => stop()).not.toThrow();
  });
});
