import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeDataDirs } from "../src/claude-paths.js";
import { getSkillByIdentity, installsForSkill } from "../src/db/skill-rows.js";
import { scanSource } from "../src/skills/scan.js";
import { discoverPlugins, listSkillSources } from "../src/skills/sources.js";
import { syncSkills } from "../src/skills/sync.js";
import { freshStore } from "./helpers.js";

const tempRoot = (): string => mkdtempSync(join(tmpdir(), "skill-plugins-"));
const json = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
};
const skillFile = (dir: string, name: string, body = "Body."): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\n${body}\n`);
};
const clock = () => {
  let t = Date.parse("2026-12-14T10:00:00.000Z");
  return { now: () => new Date(t), advance: (ms: number) => (t += ms) };
};

/** A fake Claude-Data folder, a fake ~/.claude, and the env pointing at both. */
function fakeClaude() {
  const root = tempRoot();
  const data = join(root, "Claude-Data");
  const desktop = join(data, "claude_abc");
  const home = join(root, "claude-home");
  mkdirSync(home, { recursive: true });
  const env = { KEPLER_CLAUDE_DATA_DIR: data, KEPLER_CLAUDE_HOME: home };
  const rpm = join(desktop, "rpm", "acct1234", "org12345");
  const list = join(desktop, "plugin-list", "acct-full", "org-full", "plugins.json");
  const entries: unknown[] = [];
  return {
    root,
    env,
    home,
    desktop,
    listFile: list,
    rpm,
    /** A normal plugin: <rpm>/plugin_x/.claude-plugin/plugin.json + skills/<name>/SKILL.md. */
    addPlugin(id: string, pluginName: string, skills: string[], enabled = true) {
      const installPath = join(rpm, `plugin_${pluginName}`);
      json(join(installPath, ".claude-plugin", "plugin.json"), { name: pluginName });
      for (const s of skills) skillFile(join(installPath, "skills", s), s);
      entries.push({ id, name: pluginName, enabled, installPath });
      json(list, { plugins: entries });
      return installPath;
    },
    writeList: () => json(list, { plugins: entries }),
    entries,
  };
}

describe("claude data folder", () => {
  it("honours the override, and a sandbox never reads the real folder", () => {
    const root = tempRoot();
    mkdirSync(join(root, "claude_x"), { recursive: true });
    mkdirSync(join(root, "other"), { recursive: true });
    expect(claudeDataDirs({ KEPLER_CLAUDE_DATA_DIR: root })).toEqual([join(root, "claude_x")]);
    const local = { LOCALAPPDATA: root };
    // The real layout is read only when no sandbox variable is set.
    expect(claudeDataDirs({ ...local, KEPLER_CLAUDE_HOME: "x" }, "win32")).toEqual([]);
    expect(claudeDataDirs({ ...local, KEPLER_DESKTOP_CONFIG: "x" }, "win32")).toEqual([]);
    mkdirSync(join(root, "Claude-Data", "claude_real"), { recursive: true });
    expect(claudeDataDirs(local, "win32")).toEqual([join(root, "Claude-Data", "claude_real")]);
    expect(claudeDataDirs(local, "linux")).toEqual([]);
  });
});

describe("desktop plugins (rule A)", () => {
  it("lists enabled plugins with an existing folder, namespaced by plugin.json, converted uploads bare", async () => {
    const c = fakeClaude();
    c.addPlugin("design@catalog", "design", ["critique", "handoff"]);
    c.addPlugin("off@catalog", "off", ["nope"], false);
    // Listed but its folder is gone.
    c.entries.push({
      id: "gone@catalog",
      name: "gone",
      enabled: true,
      installPath: join(c.rpm, "nowhere"),
    });
    // A converted upload: no namespace; the manifest says so.
    const upload = c.addPlugin("grill-me@My Uploads", "grill-me", ["grill-me"]);
    c.writeList();
    json(join(c.rpm, "manifest.json"), {
      plugins: [{ id: "plugin_grill-me", convertedSkill: true }],
    });
    expect(upload).toContain("plugin_grill-me");

    const found = discoverPlugins(c.env).sources;
    expect(found.map((s) => s.id)).toEqual([
      "plugin:desktop:design@catalog",
      "plugin:desktop:grill-me@My Uploads",
    ]);
    expect(found.map((s) => s.namespace)).toEqual(["design", ""]);

    const design = found[0];
    if (!design) throw new Error("no design");
    const scan = await scanSource(design);
    if (scan.status !== "ok") throw new Error("not ok");
    expect(scan.found.map((f) => f.folder).sort()).toEqual(["critique", "handoff"]);
  });

  it("a converted skill that sits directly under the install folder is found", async () => {
    const c = fakeClaude();
    const dir = join(c.rpm, "plugin_bare");
    skillFile(join(dir, "bare-skill"), "bare-skill");
    c.entries.push({
      id: "bare-skill@My Uploads",
      name: "bare-skill",
      enabled: true,
      installPath: dir,
    });
    c.writeList();
    const [source] = discoverPlugins(c.env).sources;
    if (!source) throw new Error("no source");
    expect(source.namespace).toBe(""); // My Uploads
    const scan = await scanSource(source);
    if (scan.status !== "ok") throw new Error("not ok");
    expect(scan.found.map((f) => f.folder)).toEqual(["bare-skill"]);
  });

  it("the same plugin id in two accounts is one source", () => {
    const c = fakeClaude();
    c.addPlugin("design@catalog", "design", ["a"]);
    json(join(c.desktop, "plugin-list", "acct2", "org2", "plugins.json"), { plugins: c.entries });
    expect(discoverPlugins(c.env).sources).toHaveLength(1);
  });
});

describe("anthropic-managed skills (rule B)", () => {
  it("only the skills the manifest enables, namespace anthropic-skills", async () => {
    const c = fakeClaude();
    const dir = join(c.desktop, "local-agent-mode-sessions", "skills-plugin", "org", "acct");
    skillFile(join(dir, "skills", "docs"), "docs");
    skillFile(join(dir, "skills", "pdf"), "pdf");
    json(join(dir, "manifest.json"), {
      skills: [
        { skillId: "docs", enabled: true },
        { skillId: "pdf", enabled: false },
      ],
    });
    const [source] = discoverPlugins(c.env).sources;
    expect(source).toMatchObject({ namespace: "anthropic-skills", include: ["docs"] });
    if (!source) throw new Error("no source");
    const scan = await scanSource(source);
    if (scan.status !== "ok") throw new Error("not ok");
    expect(scan.found.map((f) => f.folder)).toEqual(["docs"]);
  });
});

describe("Claude Code plugins (rule C)", () => {
  it("installed_plugins.json keys, minus enabledPlugins false", () => {
    const c = fakeClaude();
    const keep = join(c.home, "plugins", "cache", "keep");
    const off = join(c.home, "plugins", "cache", "off");
    const project = join(c.home, "plugins", "cache", "project");
    for (const d of [keep, off, project]) skillFile(join(d, "skills", "x"), "x");
    json(join(keep, ".claude-plugin", "plugin.json"), { name: "keeper" });
    json(join(c.home, "plugins", "installed_plugins.json"), {
      version: 2,
      plugins: {
        "keep@m": [{ scope: "user", installPath: keep }],
        "off@m": [{ scope: "user", installPath: off }],
        "proj@m": [{ scope: "project", installPath: project }],
      },
    });
    json(join(c.home, "settings.json"), { enabledPlugins: { "keep@m": true, "off@m": false } });
    const sources = discoverPlugins(c.env).sources;
    expect(sources.map((s) => [s.id, s.namespace, s.agent])).toEqual([
      ["plugin:cli:keep@m", "keeper", "claude-code"],
    ]);
  });
});

describe("plugin sync", () => {
  it("finds the skills, and a plugin that is uninstalled or disabled goes missing, then back", async () => {
    const store = freshStore();
    const c = fakeClaude();
    c.addPlugin("design@catalog", "design", ["critique"]);
    c.addPlugin("web@catalog", "web", ["critique"]);
    const t = clock();
    await syncSkills(store, { env: c.env, now: t.now });
    const design = getSkillByIdentity(store.db, "design", "critique");
    const web = getSkillByIdentity(store.db, "web", "critique");
    expect(design?.id).toBeTruthy(); // the same name under two plugins is two skills
    expect(web?.id).toBeTruthy();
    expect(installsForSkill(store.db, design?.id as string)[0]).toMatchObject({
      scope: "plugin",
      agent: "claude-desktop",
      plugin_id: "design@catalog",
    });

    // "design" is disabled: still listed in plugins.json, enabled false.
    (c.entries[0] as { enabled: boolean }).enabled = false;
    c.writeList();
    await syncSkills(store, { env: c.env, now: t.now }); // candidate
    t.advance(10_000);
    const r = await syncSkills(store, { env: c.env, now: t.now });
    expect(r.removed).toBe(1);
    expect(getSkillByIdentity(store.db, "design", "critique")?.removed_at).not.toBeNull();
    expect(getSkillByIdentity(store.db, "web", "critique")?.removed_at).toBeNull();

    // Enabled again: the same skill is back.
    (c.entries[0] as { enabled: boolean }).enabled = true;
    c.writeList();
    const back = await syncSkills(store, { env: c.env, now: t.now });
    expect(back.restored).toBe(1);
    expect(getSkillByIdentity(store.db, "design", "critique")?.removed_at).toBeNull();
  });

  it("a plugin whose folder was deleted goes missing; an unreadable list records nothing", async () => {
    const store = freshStore();
    const c = fakeClaude();
    const dir = c.addPlugin("design@catalog", "design", ["critique"]);
    const t = clock();
    await syncSkills(store, { env: c.env, now: t.now });

    // The list can't be read (mid-write): the plugin is not listed, but nothing is recorded.
    writeFileSync(c.listFile, "{ not json");
    await syncSkills(store, { env: c.env, now: t.now });
    t.advance(10_000);
    await syncSkills(store, { env: c.env, now: t.now });
    expect(getSkillByIdentity(store.db, "design", "critique")?.removed_at).toBeNull();

    // The list is fine again and the folder is gone.
    c.writeList();
    const { rmSync } = await import("node:fs");
    rmSync(dir, { recursive: true, force: true });
    await syncSkills(store, { env: c.env, now: t.now });
    t.advance(10_000);
    await syncSkills(store, { env: c.env, now: t.now });
    expect(getSkillByIdentity(store.db, "design", "critique")?.removed_at).not.toBeNull();
  });

  it("moving a plugin's folder keeps its skill", async () => {
    const store = freshStore();
    const c = fakeClaude();
    c.addPlugin("design@catalog", "design", ["critique"]);
    const t = clock();
    await syncSkills(store, { env: c.env, now: t.now });
    const moved = join(c.rpm, "plugin_design_g3");
    skillFile(join(moved, "skills", "critique"), "critique");
    (c.entries[0] as { installPath: string }).installPath = moved;
    c.writeList();
    await syncSkills(store, { env: c.env, now: t.now });
    t.advance(10_000);
    await syncSkills(store, { env: c.env, now: t.now });
    const row = getSkillByIdentity(store.db, "design", "critique");
    expect(row?.removed_at).toBeNull();
    const live = installsForSkill(store.db, row?.id as string).filter((i) => !i.missing_state);
    expect(live.map((i) => i.path)).toEqual([join(moved, "skills", "critique", "SKILL.md")]);
  });

  it("a sandbox without a Claude-Data override lists no desktop plugins", () => {
    const store = freshStore();
    const c = fakeClaude();
    c.addPlugin("design@catalog", "design", ["critique"]);
    const sources = listSkillSources(store.db, { KEPLER_CLAUDE_HOME: c.home });
    expect(sources.filter((s) => s.id.startsWith("plugin:"))).toEqual([]);
  });
});
