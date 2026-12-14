import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { latestChangeId } from "../src/db/change-log.js";
import type { Store } from "../src/db/open.js";
import {
  getSkillByIdentity,
  installsForSkill,
  listSkillRows,
  listSkillVersions,
  type SkillRow,
} from "../src/db/skill-rows.js";
import { parseSkillFile } from "../src/skills/frontmatter.js";
import { MAX_SKILL_BYTES, scanSource } from "../src/skills/scan.js";
import {
  latestGenerations,
  listSkillSources,
  type SkillAgent,
  type SkillSource,
} from "../src/skills/sources.js";
import { type SkillSyncOptions, syncSkillSource, syncSkills } from "../src/skills/sync.js";
import { freshStore } from "./helpers.js";

const tempRoot = (): string => mkdtempSync(join(tmpdir(), "skills-"));

function skillText(name: string | undefined, body: string, description = "What it does."): string {
  if (name === undefined) return `${body}\n`;
  return `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`;
}

/** Writes `<root>/<rel>/SKILL.md`. */
function writeSkill(root: string, rel: string, text: string): string {
  const file = join(root, rel, "SKILL.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

function plain(
  root: string,
  id: SkillAgent = "claude-code",
  extra: Partial<SkillSource> = {},
): SkillSource {
  return { id, agent: id, scope: "user", root, layout: "plain", namespace: "", ...extra };
}

/** A clock the test moves by hand. */
function clock(start = "2026-12-14T10:00:00.000Z") {
  let t = Date.parse(start);
  return {
    now: () => new Date(t),
    advance: (ms: number) => {
      t += ms;
    },
  };
}

function skill(store: Store, name: string, namespace = ""): SkillRow {
  const row = getSkillByIdentity(store.db, namespace, name);
  if (!row) throw new Error(`no skill ${namespace}:${name}`);
  return row;
}

const totalChanges = (store: Store): number =>
  (store.db.prepare("select total_changes() as n").get() as { n: number }).n;

/** Makes a folder link; null when this machine doesn't allow one. */
function link(target: string, path: string): string | null {
  try {
    symlinkSync(target, path, "junction");
    return path;
  } catch {
    return null;
  }
}

describe("front matter", () => {
  it("reads name and description, tolerating quotes, folded values and no front matter", () => {
    expect(parseSkillFile("---\nname: one\ndescription: Does a thing.\n---\nBody\n")).toEqual({
      name: "one",
      description: "Does a thing.",
      body: "Body\n",
    });
    expect(
      parseSkillFile(
        "﻿---\r\nname: 'two'\r\ndescription: >\r\n  Folded over\r\n  two lines\r\nmetadata:\r\n  name: nested\r\n---\r\nB",
      ),
    ).toEqual({ name: "two", description: "Folded over two lines", body: "B" });
    expect(parseSkillFile('---\nname: "q\\"x"\n---\n').name).toBe('q"x');
    expect(parseSkillFile("# Just markdown\n")).toEqual({ body: "# Just markdown\n" });
    expect(parseSkillFile("---\nname: unterminated\n")).toEqual({
      body: "---\nname: unterminated\n",
    });
  });
});

describe("scan", () => {
  it("finds plain, synced and dot-folder skills and skips trash, staging, in-use and node_modules", async () => {
    const root = tempRoot();
    writeSkill(root, "alpha", skillText("alpha", "A"));
    writeSkill(root, "synced/bucket-1/beta", skillText("beta", "B"));
    writeSkill(root, ".system/skill-creator", skillText("skill-creator", "C"));
    writeSkill(root, "no-front-matter", skillText(undefined, "D"));
    writeSkill(root, ".trash/old", skillText("old", "E"));
    writeSkill(root, ".staging/half", skillText("half", "F"));
    writeSkill(root, ".in_use/busy", skillText("busy", "G"));
    writeSkill(root, "node_modules/dep", skillText("dep", "H"));
    writeSkill(root, ".system/.trash/gone", skillText("gone", "I"));
    writeSkill(root, "deep/a/b", skillText("too-deep", "J"));
    writeFileSync(join(root, "README.md"), "not a skill");
    const big = writeSkill(root, "big", skillText("big", "x".repeat(MAX_SKILL_BYTES)));

    const r = await scanSource(plain(root));
    if (r.status !== "ok") throw new Error("expected ok");
    const names = r.found.map((f) => f.read?.name ?? f.folder).sort();
    expect(names).toEqual(["alpha", "beta", "big", "no-front-matter", "skill-creator"]);
    expect(r.found.find((f) => f.path === big)?.skipped).toBe("too_large");
    expect(r.reads).toBe(4);
  });

  it("follows a linked skill folder, keeping the path as found and the real path", async (ctx) => {
    const root = tempRoot();
    const elsewhere = tempRoot();
    writeSkill(elsewhere, "linked", skillText("linked", "L"));
    mkdirSync(root, { recursive: true });
    if (!link(join(elsewhere, "linked"), join(root, "linked"))) {
      ctx.skip(); // this machine refuses folder links: covered by the real-data dry run instead
      return;
    }
    const r = await scanSource(plain(root));
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.found).toHaveLength(1);
    const f = r.found[0];
    expect(f?.path).toBe(join(root, "linked", "SKILL.md"));
    expect(f?.realPath.toLowerCase()).toBe(
      realpathSync.native(join(elsewhere, "linked", "SKILL.md")).toLowerCase(),
    );
    expect(f?.read?.name).toBe("linked");
  });

  it("reports an absent or unreadable root as not found", async () => {
    const root = tempRoot();
    expect(await scanSource(plain(join(root, "nope")))).toEqual({ status: "not_found" });
    writeFileSync(join(root, "file"), "x");
    expect(await scanSource(plain(join(root, "file")))).toEqual({ status: "not_found" });
  });

  it("picks the highest plugin generation", () => {
    expect(latestGenerations(["design", "design~g3", "design~g2", "web"])).toEqual(
      new Map([
        ["design", "design~g3"],
        ["web", "web"],
      ]),
    );
  });
});

describe("sync", () => {
  it("one skill across agents, versions only for new texts, current text by source order", async () => {
    const store = freshStore();
    const shared = tempRoot();
    const codex = tempRoot();
    const t = clock();
    const sources = [plain(codex, "codex"), plain(shared, "shared")]; // order given doesn't matter
    writeSkill(shared, "impeccable", skillText("impeccable", "Short text"));
    writeSkill(codex, "impeccable", skillText("impeccable", "A much longer codex text"));
    const r1 = await syncSkills(store, { sources, now: t.now });
    expect(r1.created).toBe(1);

    const s = skill(store, "impeccable");
    expect(s.body).toContain("Short text"); // shared ranks before codex
    expect(installsForSkill(store.db, s.id).map((i) => i.agent)).toEqual(["codex", "shared"]);
    expect(listSkillVersions(store.db, s.id)).toHaveLength(2);

    // Codex changes its text: a new version, but the current text stays the shared one.
    writeSkill(codex, "impeccable", skillText("impeccable", "Codex text, edited once more"));
    await syncSkills(store, { sources, now: t.now });
    expect(listSkillVersions(store.db, s.id)).toHaveLength(3);
    expect(skill(store, "impeccable").body).toContain("Short text");

    // Codex goes back to an earlier text: no version is added again.
    writeSkill(codex, "impeccable", skillText("impeccable", "A much longer codex text"));
    await syncSkills(store, { sources, now: t.now });
    expect(listSkillVersions(store.db, s.id)).toHaveLength(3);
  });

  it("the same name under two namespaces is two skills", async () => {
    const store = freshStore();
    const a = tempRoot();
    const b = tempRoot();
    writeSkill(a, "design-system", skillText("design-system", "A"));
    writeSkill(b, "design-system", skillText("design-system", "B"));
    await syncSkills(store, {
      sources: [
        plain(a, "claude-code", { id: "ns-a", namespace: "design" }),
        plain(b, "claude-code", { id: "ns-b", namespace: "website-design" }),
      ],
    });
    expect(skill(store, "design-system", "design").body).toContain("A");
    expect(skill(store, "design-system", "website-design").body).toContain("B");
  });

  it("an unchanged rescan reads no file and writes nothing", async () => {
    const store = freshStore();
    const root = tempRoot();
    const sources = [plain(root)];
    for (const n of ["one", "two", "three"]) writeSkill(root, n, skillText(n, `Body of ${n}`));
    writeSkill(root, "synced/b/four", skillText("four", "Body of four"));
    let reads = 0;
    const counting = (p: string) => {
      reads++;
      return readFile(p, "utf8");
    };
    await syncSkills(store, { sources, readFile: counting });
    expect(reads).toBe(4);

    reads = 0;
    const changeId = latestChangeId(store.db);
    const changes = totalChanges(store);
    const r = await syncSkills(store, { sources, readFile: counting });
    expect(reads).toBe(0);
    expect(r.sources.map((s) => s.status)).toEqual(["unchanged"]);
    expect(totalChanges(store)).toBe(changes);
    expect(latestChangeId(store.db)).toBe(changeId);
  });

  it("a link in ~/.claude/skills counts as a Claude Code install, and removing it registers", async (ctx) => {
    const store = freshStore();
    const claude = tempRoot();
    const shared = tempRoot();
    const t = clock();
    const opts: SkillSyncOptions = {
      sources: [plain(claude), plain(shared, "shared")],
      now: t.now,
    };
    writeSkill(shared, "caveman", skillText("caveman", "Talk less"));
    if (!link(join(shared, "caveman"), join(claude, "caveman"))) {
      ctx.skip();
      return;
    }
    await syncSkills(store, opts);
    const id = skill(store, "caveman").id;
    const installs = installsForSkill(store.db, id);
    expect(installs.map((i) => i.agent)).toEqual(["claude-code", "shared"]);
    expect(installs[0]?.real_path.toLowerCase()).toBe(
      realpathSync.native(join(shared, "caveman", "SKILL.md")).toLowerCase(),
    );
    expect(listSkillVersions(store.db, id)).toHaveLength(1);

    let reads = 0;
    const counting = (p: string) => {
      reads++;
      return readFile(p, "utf8");
    };
    await syncSkills(store, { ...opts, readFile: counting });
    expect(reads).toBe(0);

    rmSync(join(claude, "caveman"), { recursive: true }); // removes the link, not its target
    await syncSkills(store, opts);
    t.advance(10_000);
    await syncSkills(store, opts);
    expect(installsForSkill(store.db, id).map((i) => [i.agent, i.missing_state])).toEqual([
      ["claude-code", "missing"],
      ["shared", null],
    ]);
    expect(skill(store, "caveman").removed_at).toBeNull();
  });

  it("removed from one agent: candidate, then missing on a later scan 10 s on; the skill stays", async () => {
    const store = freshStore();
    const claude = tempRoot();
    const shared = tempRoot();
    const t = clock();
    const opts: SkillSyncOptions = {
      sources: [plain(claude), plain(shared, "shared")],
      now: t.now,
    };
    writeSkill(claude, "tool", skillText("tool", "Same"));
    writeSkill(shared, "tool", skillText("tool", "Same"));
    await syncSkills(store, opts);

    rmSync(join(claude, "tool"), { recursive: true });
    const r1 = await syncSkills(store, opts);
    expect(r1.candidates).toBe(1);
    const state = () =>
      installsForSkill(store.db, skill(store, "tool").id).map((i) => [i.agent, i.missing_state]);
    expect(state()).toEqual([
      ["claude-code", "candidate"],
      ["shared", null],
    ]);

    t.advance(5_000);
    await syncSkills(store, opts);
    expect(state()[0]).toEqual(["claude-code", "candidate"]); // under 10 s

    t.advance(5_000);
    const r2 = await syncSkills(store, opts);
    expect(r2.missing).toBe(1);
    expect(state()[0]).toEqual(["claude-code", "missing"]);
    expect(skill(store, "tool").removed_at).toBeNull();
    expect(listSkillRows(store.db).find((r) => r.name === "tool")?.agents).toBe("shared");
  });

  it("removed from every agent: kept as no longer installed; back later as the same skill", async () => {
    const store = freshStore();
    const root = tempRoot();
    const t = clock();
    const opts: SkillSyncOptions = { sources: [plain(root)], now: t.now };
    writeSkill(root, "gone-soon", skillText("gone-soon", "Searchable zebra text"));
    await syncSkills(store, opts);
    const id = skill(store, "gone-soon").id;
    store.db
      .prepare("update skill set category = 'coding', category_source = 'user' where id = ?")
      .run(id);

    rmSync(join(root, "gone-soon"), { recursive: true });
    await syncSkills(store, opts);
    expect(skill(store, "gone-soon").removed_at).toBeNull(); // only a candidate so far
    t.advance(10_000);
    const r = await syncSkills(store, opts);
    expect(r.removed).toBe(1);
    const removed = skill(store, "gone-soon");
    expect(removed.removed_at).toBe(t.now().toISOString());
    expect(removed.body).toContain("Searchable zebra text");
    expect(
      store.db.prepare("select rowid from skill_fts where skill_fts match 'zebra'").all(),
    ).toHaveLength(1);
    expect(listSkillRows(store.db)[0]?.agents).toBeNull();

    // It comes back with the same text: same skill, no new version, the user's category kept.
    writeSkill(root, "gone-soon", skillText("gone-soon", "Searchable zebra text"));
    const back = await syncSkills(store, opts);
    expect(back.restored).toBe(1);
    const s = skill(store, "gone-soon");
    expect(s.id).toBe(id);
    expect(s.removed_at).toBeNull();
    expect(s.category).toBe("coding");
    expect(listSkillVersions(store.db, id)).toHaveLength(1);

    // Removed and back again with a new text: a version is added.
    rmSync(join(root, "gone-soon"), { recursive: true });
    await syncSkills(store, opts);
    t.advance(10_000);
    await syncSkills(store, opts);
    writeSkill(root, "gone-soon", skillText("gone-soon", "A new text this time"));
    await syncSkills(store, opts);
    expect(listSkillVersions(store.db, id)).toHaveLength(2);
    expect(skill(store, "gone-soon").body).toContain("A new text");
  });

  it("mid-update: a file gone and back before the second scan never goes missing", async () => {
    const store = freshStore();
    const root = tempRoot();
    const t = clock();
    const opts: SkillSyncOptions = { sources: [plain(root)], now: t.now };
    const file = writeSkill(root, "flicker", skillText("flicker", "Text"));
    await syncSkills(store, opts);
    const text = readFileSync(file, "utf8");
    rmSync(join(root, "flicker"), { recursive: true });
    await syncSkills(store, opts);
    writeSkill(root, "flicker", text);
    t.advance(30_000);
    const r = await syncSkills(store, opts);
    expect(r.returned).toBe(1);
    const s = skill(store, "flicker");
    expect(s.removed_at).toBeNull();
    expect(installsForSkill(store.db, s.id)[0]?.missing_state).toBeNull();
  });

  it("the start-up sync only makes candidates", async () => {
    const store = freshStore();
    const root = tempRoot();
    const t = clock();
    writeSkill(root, "keep", skillText("keep", "K"));
    await syncSkills(store, { sources: [plain(root)], now: t.now });
    rmSync(join(root, "keep"), { recursive: true });
    await syncSkills(store, { sources: [plain(root)], now: t.now, startup: true });
    t.advance(60_000);
    await syncSkills(store, { sources: [plain(root)], now: t.now, startup: true });
    const id = skill(store, "keep").id;
    expect(installsForSkill(store.db, id)[0]?.missing_state).toBe("candidate");
    await syncSkills(store, { sources: [plain(root)], now: t.now });
    expect(installsForSkill(store.db, id)[0]?.missing_state).toBe("missing");
  });

  it("a root that is gone or unreadable records nothing", async () => {
    const store = freshStore();
    const parent = tempRoot();
    const root = join(parent, "skills");
    const t = clock();
    const opts: SkillSyncOptions = { sources: [plain(root)], now: t.now };
    writeSkill(root, "a", skillText("a", "A"));
    writeSkill(root, "b", skillText("b", "B"));
    await syncSkills(store, opts);
    rmSync(root, { recursive: true });
    const changes = totalChanges(store);
    const r = await syncSkills(store, opts);
    t.advance(20_000);
    await syncSkills(store, opts);
    expect(r.sources[0]?.status).toBe("not_found");
    expect(totalChanges(store)).toBe(changes);
    expect(
      store.db.prepare("select count(*) as n from skill_install where missing_state is null").get(),
    ).toEqual({ n: 2 });
  });

  it("a rename with the same body keeps the skill and its old name in history", async () => {
    const store = freshStore();
    const root = tempRoot();
    const opts: SkillSyncOptions = { sources: [plain(root)] };
    writeSkill(root, "old-name", skillText("old-name", "The body that stays"));
    await syncSkills(store, opts);
    const id = skill(store, "old-name").id;
    const installId = installsForSkill(store.db, id)[0]?.id;

    renameSync(join(root, "old-name"), join(root, "new-name"));
    writeSkill(root, "new-name", skillText("new-name", "The body that stays"));
    const r = await syncSkills(store, opts);
    expect(r.renamed).toBe(1);
    expect(r.candidates).toBe(0);
    const s = skill(store, "new-name");
    expect(s.id).toBe(id);
    expect(getSkillByIdentity(store.db, "", "old-name")).toBeUndefined();
    expect(listSkillVersions(store.db, id).map((v) => v.name)).toEqual(["old-name", "new-name"]);
    const installs = installsForSkill(store.db, id);
    expect(installs.map((i) => [i.id, i.path])).toEqual([
      [installId, join(root, "new-name", "SKILL.md")],
    ]);

    // Only the folder renamed (the front matter name unchanged): the install moves.
    renameSync(join(root, "new-name"), join(root, "moved"));
    const r2 = await syncSkills(store, opts);
    expect(r2.candidates).toBe(0);
    expect(installsForSkill(store.db, id).map((i) => [i.id, i.path, i.missing_state])).toEqual([
      [installId, join(root, "moved", "SKILL.md"), null],
    ]);
  });

  it("not a rename when the new name is already a skill or the text changed too", async () => {
    const store = freshStore();
    const root = tempRoot();
    const opts: SkillSyncOptions = { sources: [plain(root)] };
    writeSkill(root, "x", skillText("x", "Body X"));
    writeSkill(root, "y", skillText("y", "Body Y"));
    writeSkill(root, "z", skillText("z", "Body Z"));
    await syncSkills(store, opts);

    // x's folder now says y (with x's body): y exists, so x just goes and y gains an install.
    rmSync(join(root, "x"), { recursive: true });
    writeSkill(root, "x2", skillText("y", "Body X"));
    // z renamed and edited: a removal plus a new skill.
    rmSync(join(root, "z"), { recursive: true });
    writeSkill(root, "w", skillText("w", "Body W, not Z"));
    const r = await syncSkills(store, opts);
    expect(r.renamed).toBe(0);
    expect(r.created).toBe(1);
    expect(r.candidates).toBe(2);
    expect(installsForSkill(store.db, skill(store, "y").id)).toHaveLength(2);
    expect(skill(store, "y").body).toContain("Body X"); // x2 sorts before y in the same source
    expect(skill(store, "w").body).toContain("Body W");
  });

  it("a project unlinked or archived: its installs go missing", async () => {
    const store = freshStore();
    const home = tempRoot();
    const repo = tempRoot();
    const env = {
      KEPLER_CLAUDE_HOME: join(home, ".claude"),
      KEPLER_CODEX_HOME: join(home, ".codex"),
      KEPLER_AGENTS_HOME: home,
    };
    const at = "2026-12-14T09:00:00.000Z";
    store.db
      .prepare(
        `insert into project (id, slug, name, color, created_by, created_at, updated_at)
         values ('p1', 'p1', 'P1', 'moss', 'user', ?, ?)`,
      )
      .run(at, at);
    store.db
      .prepare(
        "insert into project_path (key, path, project_id, created_at) values (?, ?, 'p1', ?)",
      )
      .run(repo.toLowerCase(), repo, at);
    writeSkill(join(repo, ".claude", "skills"), "repo-skill", skillText("repo-skill", "R"));
    writeSkill(join(repo, ".agents", "skills"), "shared-repo", skillText("shared-repo", "S"));
    writeSkill(join(home, ".claude", "skills"), "user-skill", skillText("user-skill", "U"));

    expect(listSkillSources(store.db, env).map((s) => s.id)).toEqual([
      "claude-code",
      "shared",
      "codex",
      `project:p1:claude-code:${repo.toLowerCase()}`,
      `project:p1:shared:${repo.toLowerCase()}`,
    ]);
    const t = clock();
    await syncSkills(store, { env, now: t.now });
    const repoSkill = skill(store, "repo-skill");
    expect(installsForSkill(store.db, repoSkill.id)[0]).toMatchObject({
      agent: "claude-code",
      scope: "project",
      project_id: "p1",
    });
    expect(installsForSkill(store.db, skill(store, "shared-repo").id)[0]?.agent).toBe("shared");

    // Archived: the project's sources are no longer listed.
    store.db.prepare("update project set archived = 1 where id = 'p1'").run();
    const r1 = await syncSkills(store, { env, now: t.now });
    expect(r1.candidates).toBe(2);
    t.advance(10_000);
    const r2 = await syncSkills(store, { env, now: t.now });
    expect(r2.missing).toBe(2);
    expect(r2.removed).toBe(2);
    expect(skill(store, "user-skill").removed_at).toBeNull();

    // Restored, then unlinked.
    store.db.prepare("update project set archived = 0 where id = 'p1'").run();
    const back = await syncSkills(store, { env, now: t.now });
    expect(back.restored).toBe(2);
    store.db.prepare("delete from project_path where project_id = 'p1'").run();
    await syncSkills(store, { env, now: t.now });
    t.advance(10_000);
    await syncSkills(store, { env, now: t.now });
    expect(skill(store, "repo-skill").removed_at).not.toBeNull();
  });

  it("runs one scan per source at a time; triggers during it cause one more scan", async () => {
    const store = freshStore();
    const root = tempRoot();
    const file = writeSkill(root, "busy", skillText("busy", "B"));
    let reads = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Every read appends to the file, so every scan reads it again: reads count scans.
    const slowRead = async (p: string) => {
      reads++;
      const text = await readFile(p, "utf8");
      if (reads === 1) await gate;
      writeFileSync(file, `${text}.`);
      return text;
    };
    const source = plain(root);
    const first = syncSkillSource(store, source, { readFile: slowRead });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = syncSkillSource(store, source, { readFile: slowRead });
    const third = syncSkillSource(store, source, { readFile: slowRead });
    release();
    const reports = await Promise.all([first, second, third]);
    expect(reads).toBe(2);
    expect(reports[1]).toBe(reports[0]);
    expect(reports[2]).toBe(reports[0]);
  });
});
