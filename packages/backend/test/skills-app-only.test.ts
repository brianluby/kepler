import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Store } from "../src/db/open.js";
import { writeTx } from "../src/db/open.js";
import { getSkillByIdentity } from "../src/db/skill-rows.js";
import { setEmbedderForTests } from "../src/embed/model.js";
import { KeplerError } from "../src/errors.js";
import { enqueue } from "../src/jobs/queue.js";
import { drain } from "../src/jobs/worker.js";
import { getSkill, listSkills, searchSkills, setSkillCategory } from "../src/ops/skills.js";
import { jobStatus } from "../src/ops-app-only/jobs.js";
import {
  archiveSkill,
  deleteSkillForever,
  recategorizeAllSkills,
  restoreSkill,
  resyncSkills,
} from "../src/ops-app-only/skills.js";
import { embedSkill } from "../src/skills/handlers.js";
import type { SkillSource } from "../src/skills/sources.js";
import { syncSkills } from "../src/skills/sync.js";
import { conceptEmbedder, freshStore } from "./helpers.js";

vi.mock("../src/hook/session-end.js", () => ({ startDetachedWorker: vi.fn() }));

afterEach(() => setEmbedderForTests(null));

const roots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "skills-app-"));
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function writeSkill(root: string, name: string, body: string): void {
  const file = join(root, name, "SKILL.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `---\nname: ${name}\ndescription: A ${name} skill.\n---\n${body}\n`);
}

const source = (root: string): SkillSource => ({
  id: "claude-code",
  agent: "claude-code",
  scope: "user",
  root,
  layout: "plain",
  namespace: "",
});

const count = (store: Store, table: string, where = "1 = 1") =>
  (store.db.prepare(`select count(*) as n from ${table} where ${where}`).get() as { n: number }).n;

/** `gone` was dropped by every agent; `kept` is still installed. */
async function seed(store: Store) {
  const root = tempRoot();
  writeSkill(root, "kept", "Coffee notes.");
  writeSkill(root, "gone", "Tea notes.");
  const sources = [source(root)];
  await syncSkills(store, { sources });
  rmSync(join(root, "gone"), { recursive: true });
  await syncSkills(store, { sources, now: () => new Date(Date.now() - 60_000) });
  await syncSkills(store, { sources });
  const id = (name: string) => (getSkillByIdentity(store.db, "", name) as { id: string }).id;
  return { root, sources, kept: id("kept"), gone: id("gone") };
}

describe("archive and restore a skill", () => {
  it("hides it from lists and search and brings it back, keeping its text", async () => {
    const store = freshStore();
    const { kept, sources } = await seed(store);
    expect(archiveSkill(store, { id: kept })).toEqual({ id: kept });
    expect(listSkills(store, "user", {}).skills).toEqual([]);
    expect(await searchSkills(store, "user", { query: "coffee" })).toEqual([]);
    expect(getSkill(store, "user", { skill: kept }).archived).toBe(true);
    // A rescan does not undo it.
    await syncSkills(store, { sources });
    expect(getSkill(store, "user", { skill: kept }).archived).toBe(true);
    restoreSkill(store, { id: "kept" });
    expect(listSkills(store, "user", {}).skills.map((s) => s.ref)).toEqual(["kept"]);
    expect(() => archiveSkill(store, { id: "nope" })).toThrow(KeplerError);
  });
});

describe("deleteSkillForever", () => {
  it("removes a skill no agent has: versions, installs, search entry, vector and queued jobs", async () => {
    const store = freshStore();
    setEmbedderForTests(conceptEmbedder);
    const { gone, kept } = await seed(store);
    await drain({ store, handlers: { embed_skill: embedSkill } });
    expect(count(store, "skill_vec")).toBe(2);
    writeTx(store, () => enqueue(store.db, "embed_skill", { skillId: gone }));
    expect(count(store, "skill_version", `skill_id = '${gone}'`)).toBe(1);
    expect(count(store, "skill_install", `skill_id = '${gone}'`)).toBe(1);

    expect(deleteSkillForever(store, { id: gone })).toEqual({ id: gone });
    expect(count(store, "skill", `id = '${gone}'`)).toBe(0);
    expect(count(store, "skill_version", `skill_id = '${gone}'`)).toBe(0);
    expect(count(store, "skill_install", `skill_id = '${gone}'`)).toBe(0);
    expect(count(store, "skill_vec")).toBe(1);
    expect(count(store, "job", `status = 'queued' and payload like '%${gone}%'`)).toBe(0);
    const fts = store.db
      .prepare("select count(*) as n from skill_fts where skill_fts match 'tea'")
      .get() as { n: number };
    expect(fts.n).toBe(0);
    expect(count(store, "skill", `id = '${kept}'`)).toBe(1);
  });

  it("refuses a skill an agent still has, and one that is only on its way out", async () => {
    const store = freshStore();
    const { kept, root, sources } = await seed(store);
    expect(() => deleteSkillForever(store, { id: kept })).toThrow(/still has this skill/);
    expect(count(store, "skill", `id = '${kept}'`)).toBe(1);

    // Not seen once (a candidate) is not removed yet.
    rmSync(join(root, "kept"), { recursive: true });
    await syncSkills(store, { sources });
    expect(() => deleteSkillForever(store, { id: kept })).toThrow(KeplerError);
    expect(count(store, "skill", `id = '${kept}'`)).toBe(1);
    expect(() => deleteSkillForever(store, { id: "nope" })).toThrow(/No skill/);
  });
});

describe("recategorizeAllSkills", () => {
  it("queues the sort for every installed skill once, and a user's choice stays", async () => {
    const store = freshStore();
    setEmbedderForTests(conceptEmbedder);
    await seed(store);
    await drain({ store, handlers: { embed_skill: embedSkill } });
    setSkillCategory(store, "user", { skill: "kept", category: "writing-docs" });
    expect(recategorizeAllSkills(store)).toEqual({ queued: 1 }); // `gone` is not installed
    expect(recategorizeAllSkills(store)).toEqual({ queued: 0 }); // already queued
    await drain({ store, handlers: { embed_skill: embedSkill } });
    expect(getSkill(store, "user", { skill: "kept" })).toMatchObject({
      category: "writing-docs",
      categorySource: "user",
    });
  });
});

describe("resyncSkills", () => {
  it("scans the folders now and reports what it found", async () => {
    const store = freshStore();
    const root = tempRoot();
    const env = {
      KEPLER_CLAUDE_HOME: root,
      KEPLER_CODEX_HOME: join(root, "codex"),
      KEPLER_AGENTS_HOME: join(root, "agents"),
      KEPLER_CLAUDE_DATA_DIR: join(root, "Claude-Data"),
    };
    writeSkill(join(root, "skills"), "fresh", "New.");
    const report = await resyncSkills(store, { env });
    expect(report).toMatchObject({ created: 1, jobsQueued: 1 });
    expect(report.found).toBeGreaterThan(0);
    expect(listSkills(store, "user", {}).skills.map((s) => s.ref)).toEqual(["fresh"]);
    expect(await resyncSkills(store, { env })).toMatchObject({ created: 0, jobsQueued: 0 });
  });
});

describe("jobStatus and skill jobs held back", () => {
  it("reports them apart from waiting work, and counts them as waiting once they can run", async () => {
    const store = freshStore();
    const env = {
      KEPLER_CLAUDE_HOME: tempRoot(),
      KEPLER_DESKTOP_CONFIG: join(tempRoot(), "d.json"),
    };
    await seed(store);
    // No search model: the two embed jobs wait by design.
    expect(jobStatus(store, { env })).toMatchObject({ waiting: 0, heldSkillJobs: 2, failed: 0 });
    writeTx(store, () => enqueue(store.db, "embed_memory", { memoryId: "m1" }));
    expect(jobStatus(store, { env })).toMatchObject({ waiting: 1, heldSkillJobs: 2 });

    setEmbedderForTests(conceptEmbedder);
    expect(jobStatus(store, { env })).toMatchObject({ waiting: 3, heldSkillJobs: 0 });
  });

  it("holds review jobs while reviews are off", async () => {
    const store = freshStore();
    const env = {
      KEPLER_CLAUDE_HOME: tempRoot(),
      KEPLER_DESKTOP_CONFIG: join(tempRoot(), "d.json"),
    };
    writeFileSync(
      join(store.dataDir, "config.json"),
      JSON.stringify({ skills: { haikuReview: false } }),
    );
    writeTx(store, () => enqueue(store.db, "review_skill", { skillId: "x", contentHash: "h" }));
    expect(jobStatus(store, { env })).toMatchObject({ waiting: 0, heldSkillJobs: 1 });
  });
});
