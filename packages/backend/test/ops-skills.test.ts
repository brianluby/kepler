import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Store } from "../src/db/open.js";
import { writeTx } from "../src/db/open.js";
import { setEmbedderForTests } from "../src/embed/model.js";
import { KeplerError } from "../src/errors.js";
import { drain } from "../src/jobs/worker.js";
import { createProject } from "../src/ops/projects.js";
import {
  getSkill,
  listSkills,
  searchSkills,
  setSkillCategory,
  skillStats,
} from "../src/ops/skills.js";
import { embedSkill } from "../src/skills/handlers.js";
import type { SkillSource } from "../src/skills/sources.js";
import { syncSkills } from "../src/skills/sync.js";
import { conceptEmbedder, freshStore } from "./helpers.js";

vi.mock("../src/hook/session-end.js", () => ({ startDetachedWorker: vi.fn() }));

afterEach(() => setEmbedderForTests(null));

const roots: string[] = [];
const tempRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "ops-skills-"));
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function writeSkill(root: string, name: string, description: string, body: string): void {
  const file = join(root, name, "SKILL.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`);
}

const source = (root: string, extra: Partial<SkillSource> = {}): SkillSource => ({
  id: "claude-code",
  agent: "claude-code",
  scope: "user",
  root,
  layout: "plain",
  namespace: "",
  ...extra,
});

/** Claude Code has two skills and Codex has one of them plus another; a plugin has a same-named one. */
async function seed(store: Store) {
  const code = tempRoot();
  const codex = tempRoot();
  const plugin = tempRoot();
  writeSkill(code, "espresso-brew", "Brew coffee well.", "Grind, tamp, pull.");
  writeSkill(code, "git-flow", "Branch and merge safely.", "Use git worktrees.");
  writeSkill(codex, "git-flow", "Branch and merge safely.", "Use git worktrees.");
  writeSkill(codex, "pdf-tool", "Read PDF files.", "Extract text from a pdf.");
  writeSkill(plugin, "git-flow", "The plugin's git flow.", "Different text.");
  const sources = [
    source(code),
    source(codex, { id: "codex", agent: "codex" }),
    source(plugin, {
      id: "plugin:design",
      agent: "claude-code",
      scope: "plugin",
      namespace: "design",
      pluginId: "design",
    }),
  ];
  await syncSkills(store, { sources });
  return { code, codex, plugin, sources };
}

const caller = "claude-code" as const;

describe("listSkills", () => {
  it("lists skills by name with agents and no text", async () => {
    const store = freshStore();
    await seed(store);
    const list = listSkills(store, caller, {});
    expect(list.total).toBe(4);
    expect(list.nextOffset).toBeNull();
    expect(list.skills.map((s) => s.ref)).toEqual([
      "espresso-brew",
      "git-flow",
      "design:git-flow",
      "pdf-tool",
    ]);
    const flow = list.skills.find((s) => s.ref === "git-flow");
    expect(flow).toMatchObject({
      namespace: "",
      description: "Branch and merge safely.",
      agents: ["claude-code", "codex"],
      removed: false,
      category: null,
      categoryLabel: "Unsorted",
    });
    expect(flow).not.toHaveProperty("body");
  });

  it("filters by agent, category and project, and pages", async () => {
    const store = freshStore();
    await seed(store);
    expect(listSkills(store, caller, { agent: "codex" }).skills.map((s) => s.ref)).toEqual([
      "git-flow",
      "pdf-tool",
    ]);
    expect(listSkills(store, caller, { category: "unsorted" }).total).toBe(4);
    expect(listSkills(store, caller, { category: "coding" }).total).toBe(0);
    const first = listSkills(store, caller, { limit: 3 });
    expect(first.skills).toHaveLength(3);
    expect(first.nextOffset).toBe(3);
    expect(listSkills(store, caller, { limit: 3, offset: 3 }).skills).toHaveLength(1);

    const project = createProject(store, "user", { name: "Orbit" });
    const folder = tempRoot();
    writeSkill(folder, "orbit-only", "Only in the project.", "Project text.");
    await syncSkills(store, {
      sources: [
        source(folder, {
          id: `project:${project.id}:claude-code`,
          scope: "project",
          projectId: project.id,
        }),
      ],
    });
    expect(listSkills(store, caller, { project: "Orbit" }).skills.map((s) => s.ref)).toEqual([
      "orbit-only",
    ]);
    expect(() => listSkills(store, caller, { project: "Nope" })).toThrow(KeplerError);
  });

  it("hides removed and archived skills unless asked", async () => {
    const store = freshStore();
    const { code, sources } = await seed(store);
    rmSync(join(code, "espresso-brew"), { recursive: true });
    await syncSkills(store, { sources, now: () => new Date(Date.now() - 60_000) }); // candidate
    await syncSkills(store, { sources }); // confirmed missing
    expect(listSkills(store, caller, {}).skills.map((s) => s.ref)).not.toContain("espresso-brew");
    const all = listSkills(store, caller, { include_removed: true });
    expect(all.skills.find((s) => s.ref === "espresso-brew")).toMatchObject({
      removed: true,
      agents: [],
    });
    store.db.prepare("update skill set archived = 1 where name = 'pdf-tool'").run();
    expect(listSkills(store, caller, {}).skills.map((s) => s.ref)).not.toContain("pdf-tool");
    expect(
      listSkills(store, caller, { include_archived: true }).skills.map((s) => s.ref),
    ).toContain("pdf-tool");
  });
});

describe("getSkill", () => {
  it("gives the text, installs and history, and finds a skill by id, namespace:name or name", async () => {
    const store = freshStore();
    const { code } = await seed(store);
    const flow = getSkill(store, caller, { skill: "git-flow" });
    expect(flow.body).toContain("Use git worktrees.");
    expect(flow.installs.map((i) => [i.agent, i.scope, i.missingState])).toEqual([
      ["claude-code", "user", null],
      ["codex", "user", null],
    ]);
    expect(flow.installs[0]?.path).toContain(code);
    expect(flow.installs.every((i) => i.sameText)).toBe(true);
    expect(flow.versions).toHaveLength(1);
    expect(flow.versions[0]).toMatchObject({ version: 1, current: true });
    expect(flow.versions[0]).not.toHaveProperty("body");

    expect(getSkill(store, caller, { skill: flow.id }).ref).toBe("git-flow");
    expect(getSkill(store, caller, { skill: "design:git-flow" }).body).toContain("Different text.");
    // A bare name that only a plugin has resolves to it; one that is plain wins over a plugin's.
    expect(getSkill(store, caller, { skill: "espresso-brew" }).namespace).toBe("");
  });

  it("includes older version text only when asked, and a text change adds a version", async () => {
    const store = freshStore();
    const { code, sources } = await seed(store);
    writeSkill(code, "git-flow", "Branch and merge safely.", "A new text.");
    await syncSkills(store, { sources });
    const detail = getSkill(store, caller, { skill: "git-flow", include_version_bodies: true });
    expect(detail.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(detail.versions.every((v) => typeof v.body === "string")).toBe(true);
    // Codex still has the old text.
    expect(detail.installs.map((i) => i.sameText)).toContain(false);
  });

  it("says which skills a bare name could mean, and when there is none", async () => {
    const store = freshStore();
    const root = tempRoot();
    writeSkill(root, "dup", "One.", "A.");
    const other = tempRoot();
    writeSkill(other, "dup", "Two.", "B.");
    await syncSkills(store, {
      sources: [
        source(root, { id: "plugin:a", scope: "plugin", namespace: "a", pluginId: "a" }),
        source(other, { id: "plugin:b", scope: "plugin", namespace: "b", pluginId: "b" }),
      ],
    });
    expect(() => getSkill(store, caller, { skill: "dup" })).toThrow(/a:dup, b:dup/);
    expect(getSkill(store, caller, { skill: "b:dup" }).description).toBe("Two.");
    expect(() => getSkill(store, caller, { skill: "nothing" })).toThrow(/No skill "nothing"/);
  });
});

describe("searchSkills", () => {
  it("finds skills by keywords with no model, name first, and respects filters", async () => {
    const store = freshStore();
    await seed(store);
    const hits = await searchSkills(store, caller, { query: "git worktrees" });
    expect(hits.map((h) => h.ref)).toContain("git-flow");
    expect(hits[0]).toMatchObject({ ref: expect.any(String), category: null });
    expect(hits[0]).not.toHaveProperty("body");
    expect(hits[0]?.score).toBeGreaterThan(0);
    expect((await searchSkills(store, caller, { query: "pdf" })).map((h) => h.ref)).toEqual([
      "pdf-tool",
    ]);
    expect(await searchSkills(store, caller, { query: "zzzz nothing" })).toEqual([]);
    expect(await searchSkills(store, caller, { query: "pdf", category: "coding" })).toEqual([]);
    expect(await searchSkills(store, caller, { query: "!!!" })).toEqual([]);
  });

  it("adds meaning-based hits once vectors exist", async () => {
    const store = freshStore();
    setEmbedderForTests(conceptEmbedder);
    await seed(store);
    // espresso-brew's text says coffee; the query says caffeine: no shared word, same concept.
    expect((await searchSkills(store, caller, { query: "caffeine" })).map((h) => h.ref)).toEqual(
      [],
    );
    await drain({ store, handlers: { embed_skill: embedSkill } });
    const hits = await searchSkills(store, caller, { query: "caffeine" });
    expect(hits.map((h) => h.ref)).toEqual(["espresso-brew"]);
    // The app's host asks "if loaded": a model that is not loaded yet leaves it keyword-only.
    setEmbedderForTests(conceptEmbedder, { loaded: false });
    expect(
      await searchSkills(store, caller, { query: "caffeine" }, { vectors: "if-loaded" }),
    ).toEqual([]);
  });

  it("leaves removed skills out unless asked", async () => {
    const store = freshStore();
    const { codex, sources } = await seed(store);
    rmSync(join(codex, "pdf-tool"), { recursive: true });
    await syncSkills(store, { sources, now: () => new Date(Date.now() - 60_000) });
    await syncSkills(store, { sources });
    expect(await searchSkills(store, caller, { query: "pdf" })).toEqual([]);
    expect(
      (await searchSkills(store, caller, { query: "pdf", include_removed: true })).map(
        (h) => h.ref,
      ),
    ).toEqual(["pdf-tool"]);
  });
});

describe("setSkillCategory", () => {
  it("sets the user's category and clears it again", async () => {
    const store = freshStore();
    await seed(store);
    const set = setSkillCategory(store, caller, { skill: "pdf-tool", category: "files-data" });
    expect(set).toMatchObject({
      category: "files-data",
      categoryLabel: "Files & data",
      categorySource: "user",
    });
    expect(listSkills(store, caller, { category: "files-data" }).total).toBe(1);

    const cleared = setSkillCategory(store, caller, { skill: "pdf-tool", clear: true });
    expect(cleared).toMatchObject({ category: null, categorySource: null });
    // The embed job was queued again, so the skill gets sorted by the model.
    const queued = store.db
      .prepare("select count(*) as n from job where kind = 'embed_skill' and status = 'queued'")
      .get() as { n: number };
    expect(queued.n).toBeGreaterThan(0);
  });

  it("refuses an unknown category, both options, neither, and an unknown skill", async () => {
    const store = freshStore();
    await seed(store);
    expect(() =>
      setSkillCategory(store, caller, { skill: "pdf-tool", category: "nonsense" as never }),
    ).toThrow();
    expect(() =>
      setSkillCategory(store, caller, { skill: "pdf-tool", category: "coding", clear: true }),
    ).toThrow(/either a category/);
    expect(() => setSkillCategory(store, caller, { skill: "pdf-tool" })).toThrow(
      /either a category/,
    );
    expect(() => setSkillCategory(store, caller, { skill: "nope", category: "coding" })).toThrow(
      /No skill/,
    );
  });
});

describe("skillStats", () => {
  it("counts by category and by agent, and installed, removed and archived skills", async () => {
    const store = freshStore();
    const { code, sources } = await seed(store);
    setSkillCategory(store, caller, { skill: "pdf-tool", category: "files-data" });
    setSkillCategory(store, caller, { skill: "design:git-flow", category: "coding" });
    const stats = skillStats(store, caller);
    expect(stats).toMatchObject({ installed: 4, removed: 0, archived: 0 });
    expect(stats.byCategory).toEqual(
      expect.arrayContaining([
        { category: null, label: "Unsorted", count: 2 },
        { category: "files-data", label: "Files & data", count: 1 },
        { category: "coding", label: "Coding", count: 1 },
      ]),
    );
    // claude-code: espresso-brew, git-flow, design:git-flow. codex: git-flow, pdf-tool.
    expect(stats.byAgent).toEqual([
      { agent: "claude-code", count: 3 },
      { agent: "codex", count: 2 },
    ]);

    rmSync(join(code, "espresso-brew"), { recursive: true });
    await syncSkills(store, { sources, now: () => new Date(Date.now() - 60_000) });
    await syncSkills(store, { sources });
    writeTx(store, () =>
      store.db.prepare("update skill set archived = 1 where name = 'pdf-tool'").run(),
    );
    expect(skillStats(store, caller)).toMatchObject({ installed: 2, removed: 1, archived: 1 });
  });
});
