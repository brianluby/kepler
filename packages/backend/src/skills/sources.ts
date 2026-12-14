// Where skills are installed. Each source is one root folder scanned with one layout; its id is
// stable across runs (installs are keyed on it), so a project's ids carry the project and the
// linked folder's key.
//
// v1: ~/.claude/skills (Claude Code), ~/.agents/skills (shared by several agents), ~/.codex/skills
// (Codex), and each live project's linked folders' .claude/skills and .agents/skills.
// Paths come from claudeHome(), codexHome() and agentsHome(), so the KEPLER_CLAUDE_HOME,
// KEPLER_CODEX_HOME and KEPLER_AGENTS_HOME sandboxes apply. A root that is absent is simply not
// found (see scan.ts), which is how an agent that isn't on this PC is skipped.
import { join } from "node:path";
import { claudeHome, codexHome } from "../claude-paths.js";
import { agentsHome } from "../connect/agents.js";
import type { Db } from "../db/connection.js";

type Env = Record<string, string | undefined>;

/** "shared" is ~/.agents, read by several agents. Others are added once checked against their docs. */
export type SkillAgent = "claude-code" | "shared" | "codex";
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
  return [
    {
      id: "claude-code",
      agent: "claude-code",
      scope: "user",
      root: join(claudeHome(env), "skills"),
      layout: "plain",
      namespace: "",
    },
    {
      id: "shared",
      agent: "shared",
      scope: "user",
      root: join(agentsHome(env), ".agents", "skills"),
      layout: "plain",
      namespace: "",
    },
    {
      id: "codex",
      agent: "codex",
      scope: "user",
      root: join(codexHome(env), "skills"),
      layout: "plain",
      namespace: "",
    },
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

/**
 * Claude Code plugin skills: OFF until the spike settles which plugins count as installed.
 *
 * Fixed rules for when this is switched on: one source per plugin, id `plugin:<plugin id>`, scope
 * "plugin", layout "plugin", namespace = the plugin id (`server_plugin_id`), root = the folder of
 * the plugin's **highest** generation only (`design~g3` over `design`, see latestGenerations), so a
 * generation move changes the install's path, not the skill. `marketplaces` and `.trash` never count.
 */
export const PLUGIN_SOURCES_ENABLED = false;

export function pluginSkillSources(_env: Env = process.env): SkillSource[] {
  // The hook: once the spike settles, list ~/.claude/plugins/synced/<account>/<plugin>[~gN] here
  // (latestGenerations per plugin, keyed on its plugin id) when PLUGIN_SOURCES_ENABLED.
  return [];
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
  return [...userSkillSources(env), ...projectSkillSources(db), ...pluginSkillSources(env)];
}
