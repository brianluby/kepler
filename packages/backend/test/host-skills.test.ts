import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openStore } from "../src/db/open.js";
import { getSkillByIdentity } from "../src/db/skill-rows.js";
import { createHost } from "../src/host/host.js";
import { freshDataDir } from "./helpers.js";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(25);
}
const skill = (dir: string, name: string, body: string): void => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\n${body}\n`);
};

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "host-skills-"));
  const claude = join(root, "claude");
  const env = {
    KEPLER_CLAUDE_HOME: claude,
    KEPLER_CODEX_HOME: join(root, "codex"),
    KEPLER_AGENTS_HOME: join(root, "agents"),
    KEPLER_CLAUDE_DATA_DIR: join(root, "Claude-Data"),
  };
  return { root, env, skills: join(claude, "skills") };
}

describe("host skill library", () => {
  it("syncs at the start, follows a watched change, kicks only when jobs were queued, stops on close", async () => {
    const sb = sandbox();
    skill(sb.skills, "first", "One.");
    const store = openStore({ dataDir: freshDataDir() });
    let clock = 0;
    let kicks = 0;
    const errors: Error[] = [];
    const host = createHost(store, {
      onError: (e) => errors.push(e),
      now: () => (clock += 60_000), // past the kick throttle every time
      kickWorker: () => {
        kicks++;
        return true;
      },
      skills: { scanDelayMs: 20, debounceMs: 80, everyMs: 150, env: sb.env },
    });
    try {
      await until(() => getSkillByIdentity(store.db, "", "first") !== undefined);
      expect(getSkillByIdentity(store.db, "", "first")).toBeDefined();
      await until(() => kicks > 0);
      expect(kicks).toBeGreaterThan(0);

      // Unchanged rescans (several timer ticks) start nothing.
      const settled = kicks;
      await wait(500);
      expect(kicks).toBe(settled);

      // A new skill is seen by the watcher or the timer, and wakes the worker.
      skill(sb.skills, "second", "Two.");
      await until(() => getSkillByIdentity(store.db, "", "second") !== undefined);
      expect(getSkillByIdentity(store.db, "", "second")).toBeDefined();
      await until(() => kicks > settled);
      expect(kicks).toBeGreaterThan(settled);
      expect(errors).toEqual([]);
    } finally {
      host.close();
    }
    // Stopped: a new skill is no longer picked up.
    skill(sb.skills, "third", "Three.");
    await wait(500);
    expect(getSkillByIdentity(store.db, "", "third")).toBeUndefined();
    store.close();
    rmSync(sb.root, { recursive: true, force: true });
  });

  it("serves both versions to the Skills tab after a manual Codex rescan", async () => {
    const sb = sandbox();
    const dir = join(sb.env.KEPLER_CODEX_HOME, "skills");
    const store = openStore({ dataDir: freshDataDir() });
    // Keep scheduled scans out of the manual rescan path.
    const host = createHost(store, { skills: { env: sb.env, scanDelayMs: 60_000 } });
    try {
      skill(dir, "release-check", "First revision.");
      const scan = (id: number) => host.handle({ id, method: "resyncSkills", params: {} });
      expect(await scan(1)).toMatchObject({ ok: true, result: { created: 1 } });
      skill(dir, "release-check", "Second revision.");
      expect(await scan(2)).toMatchObject({ ok: true, result: { textChanged: 1 } });
      expect(await scan(3)).toMatchObject({ ok: true, result: { textChanged: 0 } });

      const result = await host.handle({
        id: 4,
        method: "getSkill",
        params: { skill: "release-check", include_version_bodies: true },
      });
      expect(result).toMatchObject({
        ok: true,
        result: {
          versions: expect.arrayContaining([
            expect.objectContaining({
              current: false,
              body: expect.stringContaining("First revision."),
            }),
            expect.objectContaining({
              current: true,
              body: expect.stringContaining("Second revision."),
            }),
          ]),
        },
      });
      expect(result).toHaveProperty("result.versions.length", 2);
    } finally {
      host.close();
      store.close();
      rmSync(sb.root, { recursive: true, force: true });
    }
  });

  it("is off unless asked for", async () => {
    const sb = sandbox();
    skill(sb.skills, "quiet", "Q.");
    const store = openStore({ dataDir: freshDataDir() });
    const host = createHost(store);
    await wait(200);
    expect(getSkillByIdentity(store.db, "", "quiet")).toBeUndefined();
    host.close();
    store.close();
  });
});
