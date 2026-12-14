// Plain reads and writes of the skill tables. No zod, no ops. Writes run inside the caller's
// transaction; each one is only called when something actually changes, so an unchanged scan
// leaves no trace (no change_log row, no FTS work).
import { randomUUID } from "node:crypto";
import type { Db } from "./connection.js";

export type CategorySource = "model" | "haiku" | "user";
export type MissingState = "candidate" | "missing";

export interface SkillRow {
  id: string;
  namespace: string;
  name: string;
  description: string;
  body: string;
  content_hash: string;
  body_hash: string;
  category: string | null;
  category_source: CategorySource | null;
  category_confidence: number | null;
  reviewed_hash: string | null;
  summary: string | null;
  first_seen_at: string;
  updated_at: string;
  removed_at: string | null;
  archived: 0 | 1;
}

export interface SkillVersionRow {
  skill_id: string;
  version: number;
  name: string;
  body: string;
  content_hash: string;
  seen_at: string;
}

export interface SkillInstallRow {
  id: number;
  skill_id: string;
  source: string;
  agent: string;
  scope: string;
  plugin_id: string | null;
  project_id: string | null;
  path: string;
  real_path: string;
  size: number;
  mtime: number;
  content_hash: string;
  last_seen_at: string;
  missing_state: MissingState | null;
  missing_since: string | null;
}

export interface SkillText {
  description: string;
  body: string;
  contentHash: string;
  bodyHash: string;
}

export function getSkill(db: Db, id: string): SkillRow | undefined {
  return db.prepare("select * from skill where id = ?").get(id) as SkillRow | undefined;
}

export function getSkillByIdentity(db: Db, namespace: string, name: string): SkillRow | undefined {
  return db.prepare("select * from skill where namespace = ? and name = ?").get(namespace, name) as
    | SkillRow
    | undefined;
}

export function insertSkill(
  db: Db,
  skill: { namespace: string; name: string } & SkillText,
  now: string,
): string {
  const id = randomUUID();
  db.prepare(
    `insert into skill (id, namespace, name, description, body, content_hash, body_hash,
       first_seen_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    skill.namespace,
    skill.name,
    skill.description,
    skill.body,
    skill.contentHash,
    skill.bodyHash,
    now,
    now,
  );
  return id;
}

export function setSkillText(db: Db, id: string, text: SkillText, now: string): void {
  db.prepare(
    `update skill set description = ?, body = ?, content_hash = ?, body_hash = ?, updated_at = ?
     where id = ?`,
  ).run(text.description, text.body, text.contentHash, text.bodyHash, now, id);
}

export function setSkillName(db: Db, id: string, name: string, now: string): void {
  db.prepare("update skill set name = ?, updated_at = ? where id = ?").run(name, now, id);
}

export function setSkillRemovedAt(db: Db, id: string, removedAt: string | null): void {
  db.prepare("update skill set removed_at = ? where id = ?").run(removedAt, id);
}

/** The body of the skill's version with this hash, if it has one. */
export function versionBody(db: Db, skillId: string, contentHash: string): string | undefined {
  const row = db
    .prepare(
      "select body from skill_version where skill_id = ? and content_hash = ? order by version limit 1",
    )
    .get(skillId, contentHash) as { body: string } | undefined;
  return row?.body;
}

/** Appends a version for a text the skill has never had. Returns its number, or null if it had it. */
export function addVersionIfNew(
  db: Db,
  skillId: string,
  version: { name: string; body: string; contentHash: string },
  now: string,
): number | null {
  if (versionBody(db, skillId, version.contentHash) !== undefined) return null;
  const next = (
    db
      .prepare("select coalesce(max(version), 0) + 1 as n from skill_version where skill_id = ?")
      .get(skillId) as { n: number }
  ).n;
  db.prepare(
    `insert into skill_version (skill_id, version, name, body, content_hash, seen_at)
     values (?, ?, ?, ?, ?, ?)`,
  ).run(skillId, next, version.name, version.body, version.contentHash, now);
  return next;
}

export function listSkillVersions(db: Db, skillId: string): SkillVersionRow[] {
  return db
    .prepare("select * from skill_version where skill_id = ? order by version")
    .all(skillId) as SkillVersionRow[];
}

export function installsForSource(db: Db, source: string): SkillInstallRow[] {
  return db
    .prepare("select * from skill_install where source = ? order by path")
    .all(source) as SkillInstallRow[];
}

export function installsForSkill(db: Db, skillId: string): SkillInstallRow[] {
  return db
    .prepare("select * from skill_install where skill_id = ? order by source, path")
    .all(skillId) as SkillInstallRow[];
}

/** Sources with installs whose id starts with `prefix`. */
export function installSourcesLike(db: Db, prefix: string): string[] {
  return (
    db
      .prepare("select distinct source from skill_install where substr(source, 1, ?) = ?")
      .all(prefix.length, prefix) as { source: string }[]
  ).map((r) => r.source);
}

export interface InstallFields {
  skillId: string;
  path: string;
  realPath: string;
  size: number;
  mtime: number;
  contentHash: string;
}

export function insertInstall(
  db: Db,
  install: InstallFields & {
    source: string;
    agent: string;
    scope: string;
    pluginId?: string | undefined;
    projectId?: string | undefined;
  },
  now: string,
): void {
  db.prepare(
    `insert into skill_install (skill_id, source, agent, scope, plugin_id, project_id, path,
       real_path, size, mtime, content_hash, last_seen_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    install.skillId,
    install.source,
    install.agent,
    install.scope,
    install.pluginId ?? null,
    install.projectId ?? null,
    install.path,
    install.realPath,
    install.size,
    install.mtime,
    install.contentHash,
    now,
  );
}

/** Rewrites what was found at an install (and clears its missing state): it was seen now. */
export function updateInstall(db: Db, id: number, install: InstallFields, now: string): void {
  db.prepare(
    `update skill_install set skill_id = ?, path = ?, real_path = ?, size = ?, mtime = ?,
       content_hash = ?, last_seen_at = ?, missing_state = null, missing_since = null
     where id = ?`,
  ).run(
    install.skillId,
    install.path,
    install.realPath,
    install.size,
    install.mtime,
    install.contentHash,
    now,
    id,
  );
}

export function setInstallMissing(
  db: Db,
  id: number,
  state: MissingState | null,
  since: string | null,
): void {
  db.prepare("update skill_install set missing_state = ?, missing_since = ? where id = ?").run(
    state,
    since,
    id,
  );
}

/** A returning install: seen again, so its missing state is cleared. */
export function markInstallSeen(db: Db, id: number, now: string): void {
  db.prepare(
    "update skill_install set missing_state = null, missing_since = null, last_seen_at = ? where id = ?",
  ).run(now, id);
}

export interface SkillListRow {
  id: string;
  namespace: string;
  name: string;
  description: string;
  category: string | null;
  removed_at: string | null;
  archived: 0 | 1;
  /** Agents with a live (not missing) install, comma-separated; null when none. */
  agents: string | null;
}

export function listSkillRows(db: Db): SkillListRow[] {
  return db
    .prepare(
      `select s.id, s.namespace, s.name, s.description, s.category, s.removed_at, s.archived,
         (select group_concat(agent, ',') from (
            select distinct i.agent from skill_install i
            where i.skill_id = s.id and (i.missing_state is null or i.missing_state = 'candidate')
            order by i.agent)) as agents
       from skill s
       order by s.namespace, s.name`,
    )
    .all() as SkillListRow[];
}

/** The ways a skill is named: its id, `namespace:name`, or a bare name. */
export type SkillLookup = { skill: SkillRow } | { missing: true } | { ambiguous: string[] };

/**
 * Finds a skill by id, by `namespace:name`, or by a bare name (a plain skill, or the only skill of
 * that name in any namespace). Several skills of one bare name are ambiguous: their full names come back.
 */
export function findSkill(db: Db, ref: string): SkillLookup {
  const byId = getSkill(db, ref);
  if (byId) return { skill: byId };
  const colon = ref.indexOf(":");
  if (colon > 0) {
    const row = getSkillByIdentity(db, ref.slice(0, colon), ref.slice(colon + 1));
    return row ? { skill: row } : { missing: true };
  }
  const plain = getSkillByIdentity(db, "", ref);
  if (plain) return { skill: plain };
  const named = db
    .prepare("select * from skill where name = ? order by namespace")
    .all(ref) as SkillRow[];
  if (named.length === 1) return { skill: named[0] as SkillRow };
  if (named.length > 1) return { ambiguous: named.map((s) => `${s.namespace}:${s.name}`) };
  return { missing: true };
}
