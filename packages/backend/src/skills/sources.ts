// Where skills are installed. Each source is one root folder scanned with one layout; its id is
// stable across runs (installs are keyed on it), so a project's ids carry the project and the
// linked folder's key.
//
// v1: ~/.claude/skills (Claude Code), ~/.agents/skills (shared by several agents), ~/.codex/skills
// (Codex), and each live project's linked folders' .claude/skills and .agents/skills.
// Paths come from claudeHome(), codexHome() and agentsHome(), so the KEPLER_CLAUDE_HOME,
// KEPLER_CODEX_HOME and KEPLER_AGENTS_HOME sandboxes apply. A root that is absent is simply not
// found (see scan.ts), which is how an agent that isn't on this PC is skipped.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { claudeDataDirs, claudeHome, codexHome } from "../claude-paths.js";
import { agentsHome } from "../connect/agents.js";
import type { Db } from "../db/connection.js";
import { installSourcesLike } from "../db/skill-rows.js";

type Env = Record<string, string | undefined>;

/** "shared" is ~/.agents, read by several agents. Others are added once checked against their docs. */
export type SkillAgent = "claude-code" | "claude-desktop" | "shared" | "codex";
export type SkillScope = "user" | "project" | "plugin";

export interface SkillSource {
  /** Stable key, stored in skill_install.source. */
  id: string;
  agent: SkillAgent;
  scope: SkillScope;
  /** The folder scanned. */
  root: string;
  /**
   * plain: `<root>/<name>/SKILL.md`, `<root>/synced/<bucket>/<name>/SKILL.md`, and one level into a
   * top-level folder that is not a skill itself (e.g. `.codex/skills/.system/<name>/SKILL.md`).
   * plugin: `<root>/skills/<name>/SKILL.md` (a plugin's own folder).
   */
  layout: "plain" | "plugin";
  /** '' for plain skills; the plugin id for a plugin's skills (identity is (namespace, name)). */
  namespace: string;
  projectId?: string;
  pluginId?: string;
  /** Only these skill folders count (a plugin source whose manifest enables some skills). */
  include?: readonly string[];
  /**
   * `<root>/synced/<bucket>/<name>` is a mirror of the desktop's skills-plugin: a skill there whose
   * folder is listed in that plugin's manifest has the plugin's namespace, so it merges with the
   * plugin's own install. Absent when no manifest was found: the mirrored skills stay bare.
   */
  mirror?: { namespace: string; names: ReadonlySet<string> };
}

/** The namespace of one install: the source's, or the mirror's for a synced skill the plugin lists. */
export function installNamespace(
  source: Pick<SkillSource, "namespace" | "mirror">,
  found: { synced?: boolean; folder: string },
): string {
  return found.synced && source.mirror?.names.has(found.folder)
    ? source.mirror.namespace
    : source.namespace;
}

/**
 * The order a skill's current text is taken in when its installs differ: Claude Code, shared, Codex,
 * then the others. Fixed, so two stable variants never swap back and forth.
 */
const AGENT_ORDER: readonly string[] = ["claude-code", "shared", "codex"];
const SCOPE_ORDER: readonly string[] = ["user", "project", "plugin"];

/** Lower comes first. */
export function sourceRank(agent: string, scope: string): number {
  const a = AGENT_ORDER.indexOf(agent);
  const s = SCOPE_ORDER.indexOf(scope);
  return (a < 0 ? AGENT_ORDER.length : a) * 10 + (s < 0 ? SCOPE_ORDER.length : s);
}

export function userSkillSources(env: Env = process.env): SkillSource[] {
  const mirror = skillsPluginMirror(env);
  const base = {
    scope: "user",
    layout: "plain",
    namespace: "",
    ...(mirror ? { mirror } : {}),
  } as const;
  return [
    { ...base, id: "claude-code", agent: "claude-code", root: join(claudeHome(env), "skills") },
    { ...base, id: "shared", agent: "shared", root: join(agentsHome(env), ".agents", "skills") },
    { ...base, id: "codex", agent: "codex", root: join(codexHome(env), "skills") },
  ];
}

/** Prefix of every project source id: `project:<project id>:<agent>:<linked folder key>`. */
export const PROJECT_SOURCE_PREFIX = "project:";

/** The linked folders of every project that isn't archived: their .claude/skills and .agents/skills. */
export function projectSkillSources(db: Db): SkillSource[] {
  const rows = db
    .prepare(
      `select pp.key, pp.path, pp.project_id from project_path pp
       join project p on p.id = pp.project_id
       where p.archived = 0
       order by pp.project_id, pp.key`,
    )
    .all() as { key: string; path: string; project_id: string }[];
  return rows.flatMap((r) => [
    {
      id: `${PROJECT_SOURCE_PREFIX}${r.project_id}:claude-code:${r.key}`,
      agent: "claude-code" as const,
      scope: "project" as const,
      root: join(r.path, ".claude", "skills"),
      layout: "plain" as const,
      namespace: "",
      projectId: r.project_id,
    },
    {
      id: `${PROJECT_SOURCE_PREFIX}${r.project_id}:shared:${r.key}`,
      agent: "shared" as const,
      scope: "project" as const,
      root: join(r.path, ".agents", "skills"),
      layout: "plain" as const,
      namespace: "",
      projectId: r.project_id,
    },
  ]);
}

// ---- Claude plugins ("Which plugins count" in docs/specs/2026-12-14-skill-library-design.md) ----
//
// 2. Desktop plugins: `<Claude-Data>\claude_*\plugin-list\<acct>\<org>\plugins.json`, entries with
//    enabled === true and an existing installPath. Skills: `<installPath>\skills\*\SKILL.md`, or
//    (no skills folder) `<installPath>\*\SKILL.md`. Namespace = the plugin.json name; the converted
//    "My Uploads" skills are un-namespaced, as the session lists them.
// 3. Anthropic-managed skills: `local-agent-mode-sessions\skills-plugin\<org>\<acct>\manifest.json`
//    skills[] with enabled === true, namespace `anthropic-skills`.
// 4. Claude Code's own plugins: `~/.claude/plugins/installed_plugins.json` keys (user scope), minus
//    `enabledPlugins[key] === false` in settings.json / settings.local.json.
// Never read: synced (a mirror of A; skipping it is deliberate, so a plugin is never counted twice
// and no generation rule is needed), marketplaces, .trash, cache copies nothing points at.
//
// One source per plugin, id `plugin:<kind>:<key>`. The key is the plugin's own id (`name@marketplace`),
// which survives a move of its folder, so a plugin that moves to a new folder keeps its installs.
// A plugin that is no longer listed (uninstalled or disabled) keeps its source id, which is then
// scanned as an empty plugin folder: its installs go missing. That rule is for plugin folders only;
// when the list itself can't be read (Desktop not installed, a file mid-write) nothing is recorded.

export const PLUGIN_SOURCES_ENABLED = true;

export const PLUGIN_SOURCE_PREFIX = "plugin:";
const DESKTOP_PREFIX = "plugin:desktop:";
const SKILLS_PLUGIN_PREFIX = "plugin:desktop-skills:";
const CLI_PREFIX = "plugin:cli:";
/** The marketplace of skills the user uploaded: their plugins hold one skill and have no namespace. */
const UPLOADS_MARKETPLACE = "My Uploads";
const ANTHROPIC_SKILLS = "anthropic-skills";

interface JsonCacheEntry {
  size: number;
  mtime: number;
  value: unknown;
}
/** Parsed JSON by path, kept while the file's size and modified time stay: the 5-minute listing reads nothing unchanged. */
const jsonCache = new Map<string, JsonCacheEntry>();

/** Parsed JSON, or undefined when the file is absent or isn't JSON. */
function readJson(path: string): unknown {
  try {
    const st = statSync(path);
    const hit = jsonCache.get(path);
    if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.value;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    jsonCache.set(path, { size: st.size, mtime: st.mtimeMs, value });
    return value;
  } catch {
    jsonCache.delete(path);
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function subdirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => !e.isFile())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/** `<base>\<a>\<b>` for every pair of sub-folders, sorted. */
function pairs(base: string): string[] {
  return subdirs(base).flatMap((a) => subdirs(join(base, a)).map((b) => join(base, a, b)));
}

function pluginJsonName(installPath: string): string | undefined {
  const json = readJson(join(installPath, ".claude-plugin", "plugin.json"));
  return isRecord(json) && typeof json.name === "string" && json.name.trim()
    ? json.name.trim()
    : undefined;
}

/** What discovery found, and which lists could be read (a list that couldn't be read vanishes nothing). */
export interface PluginDiscovery {
  sources: SkillSource[];
  readable: { desktop: boolean; skillsPlugin: boolean; cli: boolean };
}

/** Folders and files whose change can change the plugin list: a change there means "list again". */
export interface PluginWatchTarget {
  dir: string;
  /** Only these file names count. */
  files: string[];
}

function desktopPlugins(env: Env, out: PluginDiscovery): void {
  const seen = new Set<string>();
  for (const data of claudeDataDirs(env)) {
    for (const pair of pairs(join(data, "plugin-list"))) {
      const json = readJson(join(pair, "plugins.json"));
      if (!isRecord(json) || !Array.isArray(json.plugins)) continue;
      out.readable.desktop = true;
      // Which of this account's plugins are converted uploads: the rpm manifest says so.
      const converted = new Set<string>();
      for (const entry of json.plugins) {
        if (!isRecord(entry) || entry.enabled !== true) continue;
        const id = typeof entry.id === "string" ? entry.id : "";
        const installPath = typeof entry.installPath === "string" ? entry.installPath : "";
        if (!id || !installPath || seen.has(id) || !existsSync(installPath)) continue;
        seen.add(id);
        const rpm = readJson(join(dirname(installPath), "manifest.json"));
        if (converted.size === 0 && isRecord(rpm) && Array.isArray(rpm.plugins)) {
          for (const p of rpm.plugins) {
            if (isRecord(p) && p.convertedSkill === true && typeof p.id === "string")
              converted.add(p.id);
          }
        }
        const marketplace = id.includes("@") ? id.slice(id.lastIndexOf("@") + 1) : "";
        const isConverted =
          converted.has(basename(installPath)) || marketplace === UPLOADS_MARKETPLACE;
        const name =
          pluginJsonName(installPath) ??
          (typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : undefined) ??
          id.split("@")[0] ??
          id;
        out.sources.push({
          id: `${DESKTOP_PREFIX}${id}`,
          agent: "claude-desktop",
          scope: "plugin",
          root: installPath,
          layout: "plugin",
          namespace: isConverted ? "" : name,
          pluginId: id,
        });
      }
    }
  }
}

function skillsPluginSources(env: Env, out: PluginDiscovery): void {
  for (const data of claudeDataDirs(env)) {
    const base = join(data, "local-agent-mode-sessions", "skills-plugin");
    for (const pair of pairs(base)) {
      const json = readJson(join(pair, "manifest.json"));
      if (!isRecord(json) || !Array.isArray(json.skills)) continue;
      out.readable.skillsPlugin = true;
      const include = json.skills
        .filter((s): s is Record<string, unknown> => isRecord(s) && s.enabled === true)
        .map((s) => (typeof s.skillId === "string" ? s.skillId : ""))
        .filter(Boolean)
        .sort();
      if (include.length === 0) continue;
      const rel = `${basename(dirname(pair))}/${basename(pair)}`;
      out.sources.push({
        id: `${SKILLS_PLUGIN_PREFIX}${rel}`,
        agent: "claude-desktop",
        scope: "plugin",
        root: pair,
        layout: "plugin",
        namespace: pluginJsonName(pair) ?? ANTHROPIC_SKILLS,
        pluginId: `${ANTHROPIC_SKILLS}/${rel}`,
        include,
      });
    }
  }
}

/**
 * The skills the desktop's skills-plugin manifest lists (enabled or not), with its namespace; what
 * `synced/` mirrors. Undefined when no manifest can be read.
 */
function skillsPluginMirror(env: Env): SkillSource["mirror"] {
  const names = new Set<string>();
  let namespace: string | undefined;
  for (const data of claudeDataDirs(env)) {
    for (const pair of pairs(join(data, "local-agent-mode-sessions", "skills-plugin"))) {
      const json = readJson(join(pair, "manifest.json"));
      if (!isRecord(json) || !Array.isArray(json.skills)) continue;
      namespace ??= pluginJsonName(pair) ?? ANTHROPIC_SKILLS;
      for (const s of json.skills)
        if (isRecord(s) && typeof s.skillId === "string" && s.skillId) names.add(s.skillId);
    }
  }
  return namespace && names.size > 0 ? { namespace, names } : undefined;
}

function cliPlugins(env: Env, out: PluginDiscovery): void {
  const home = claudeHome(env);
  const json = readJson(join(home, "plugins", "installed_plugins.json"));
  if (!isRecord(json) || !isRecord(json.plugins)) return;
  out.readable.cli = true;
  // settings.local.json overrides settings.json.
  const enabled: Record<string, unknown> = {};
  for (const file of ["settings.json", "settings.local.json"]) {
    const settings = readJson(join(home, file));
    if (isRecord(settings) && isRecord(settings.enabledPlugins))
      Object.assign(enabled, settings.enabledPlugins);
  }
  for (const [key, entries] of Object.entries(json.plugins).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (enabled[key] === false || !Array.isArray(entries)) continue;
    // Project and local installs belong to a project: only the user-level one counts here.
    const entry = entries.find(
      (e) =>
        isRecord(e) &&
        (e.scope === undefined || e.scope === "user") &&
        typeof e.installPath === "string",
    ) as { installPath: string } | undefined;
    if (!entry || !existsSync(entry.installPath)) continue;
    out.sources.push({
      id: `${CLI_PREFIX}${key}`,
      agent: "claude-code",
      scope: "plugin",
      root: entry.installPath,
      layout: "plugin",
      namespace: pluginJsonName(entry.installPath) ?? key.split("@")[0] ?? key,
      pluginId: key,
    });
  }
}

/** The plugins installed and enabled now, one source each. */
export function discoverPlugins(env: Env = process.env): PluginDiscovery {
  const out: PluginDiscovery = {
    sources: [],
    readable: { desktop: false, skillsPlugin: false, cli: false },
  };
  if (!PLUGIN_SOURCES_ENABLED) return out;
  desktopPlugins(env, out);
  skillsPluginSources(env, out);
  cliPlugins(env, out);
  return out;
}

export function pluginSkillSources(env: Env = process.env): SkillSource[] {
  return discoverPlugins(env).sources;
}

/**
 * Plugins that had installs but are no longer listed (uninstalled, disabled, their folder gone):
 * each is listed once more, pointing at nothing, so the sync finds no skills there and its installs
 * go missing by the usual two-scan rule. Only for a list that could be read this time.
 */
function vanishedPluginSources(db: Db, found: PluginDiscovery, env: Env): SkillSource[] {
  const live = new Set(found.sources.map((s) => s.id));
  const nowhere = join(claudeHome(env), "plugins", ".kepler-vanished");
  const out: SkillSource[] = [];
  for (const id of installSourcesLike(db, PLUGIN_SOURCE_PREFIX).sort()) {
    if (live.has(id)) continue;
    const desktop = id.startsWith(DESKTOP_PREFIX);
    const skills = id.startsWith(SKILLS_PLUGIN_PREFIX);
    const cli = id.startsWith(CLI_PREFIX);
    const readable =
      (desktop && found.readable.desktop) ||
      (skills && found.readable.skillsPlugin) ||
      (cli && found.readable.cli);
    if (!readable) continue;
    out.push({
      id,
      agent: cli ? "claude-code" : "claude-desktop",
      scope: "plugin",
      root: join(nowhere, id.replace(/[^A-Za-z0-9._-]/g, "_")),
      layout: "plugin",
      namespace: "",
    });
  }
  return out;
}

/** What to watch to notice a plugin installed, enabled or removed (the lists, not the plugin folders). */
export function pluginWatchTargets(env: Env = process.env): PluginWatchTarget[] {
  const targets: PluginWatchTarget[] = [];
  for (const data of claudeDataDirs(env)) {
    for (const pair of pairs(join(data, "plugin-list")))
      targets.push({ dir: pair, files: ["plugins.json"] });
    for (const pair of pairs(join(data, "local-agent-mode-sessions", "skills-plugin")))
      targets.push({ dir: pair, files: ["manifest.json"] });
  }
  const home = claudeHome(env);
  targets.push({ dir: join(home, "plugins"), files: ["installed_plugins.json"] });
  targets.push({ dir: home, files: ["settings.json", "settings.local.json"] });
  return targets;
}

/**
 * Folder names grouped by plugin (the name without its `~gN` suffix; no suffix is generation 0),
 * each mapped to the folder of its highest generation.
 */
export function latestGenerations(folders: readonly string[]): Map<string, string> {
  const best = new Map<string, { folder: string; gen: number }>();
  for (const folder of folders) {
    const m = /^(.*)~g(\d+)$/.exec(folder);
    const base = m ? (m[1] as string) : folder;
    const gen = m ? Number(m[2]) : 0;
    const seen = best.get(base);
    if (!seen || gen > seen.gen) best.set(base, { folder, gen });
  }
  return new Map([...best].map(([base, v]) => [base, v.folder]));
}

/** Every source to scan now, in rank order. */
export function listSkillSources(db: Db, env: Env = process.env): SkillSource[] {
  const plugins = discoverPlugins(env);
  return [
    ...userSkillSources(env),
    ...projectSkillSources(db),
    ...plugins.sources,
    ...vanishedPluginSources(db, plugins, env),
  ];
}
