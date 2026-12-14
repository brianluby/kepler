// Brings the skill tables in line with what a scan found, one source at a time, each in one writeTx.
//
// - Identity is (namespace, name). A version is added only for a text the skill has never had, and
//   its current text comes from a fixed source order (sources.ts), so variants never flap.
// - Rename: an install that vanished in this scan and one new in this scan, same source, same
//   body_hash, matched one to one, is the same skill under a new name (its old name stays in history).
// - Removal is two-state: an install not seen becomes a `candidate`; one still not seen in a later
//   scan at least 10 s after becomes `missing`. The start-up sync only makes candidates. A skill with
//   no live install gets `removed_at`; it is cleared when one comes back. Nothing is ever deleted.
// - An unchanged scan writes nothing at all: no transaction is opened unless something differs.
import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { Db } from "../db/connection.js";
import { type Store, writeTx } from "../db/open.js";
import {
  addVersionIfNew,
  getSkill,
  getSkillByIdentity,
  insertInstall,
  insertSkill,
  installSourcesLike,
  installsForSkill,
  installsForSource,
  markInstallSeen,
  type SkillInstallRow,
  setInstallMissing,
  setSkillName,
  setSkillRemovedAt,
  setSkillText,
  updateInstall,
  versionBody,
} from "../db/skill-rows.js";
import { enqueue } from "../jobs/queue.js";
import { bodyHash, parseSkillFile } from "./frontmatter.js";
import { type CachedInstall, type FoundInstall, type ScanResult, scanSource } from "./scan.js";
import {
  installNamespace,
  listSkillSources,
  PROJECT_SOURCE_PREFIX,
  type SkillSource,
  sourceRank,
} from "./sources.js";

type Env = Record<string, string | undefined>;

/** How long an install must stay unseen, across two scans, before it counts as missing. */
export const MISSING_AFTER_MS = 10_000;

export interface SkillSyncOptions {
  env?: Env;
  /** The sync at host start: it makes candidates but confirms nothing as missing. */
  startup?: boolean;
  now?: () => Date;
  /** Defaults to listSkillSources. */
  sources?: SkillSource[];
  /** Tests count file reads with it. */
  readFile?: (path: string) => Promise<string>;
}

export interface SyncCounts {
  created: number;
  textChanged: number;
  renamed: number;
  candidates: number;
  missing: number;
  returned: number;
  removed: number;
  restored: number;
}

export interface SourceSyncReport extends SyncCounts {
  id: string;
  /** not_found: the root is absent or unreadable, so nothing was recorded. */
  status: "not_found" | "unchanged" | "changed";
  /** Files read and hashed (the rest matched the stat cache). */
  reads: number;
  /** Skills whose text is new or changed: each got an embed_skill job (unless one was waiting). */
  embedQueue: string[];
  /** Jobs this sync queued. The host kicks the worker only when this is above 0. */
  jobsQueued: number;
}

export interface SkillSyncReport extends SyncCounts {
  sources: SourceSyncReport[];
  embedQueue: string[];
  /** Jobs this sync queued, over every source. */
  jobsQueued: number;
}

const zeroCounts = (): SyncCounts => ({
  created: 0,
  textChanged: 0,
  renamed: 0,
  candidates: 0,
  missing: 0,
  returned: 0,
  removed: 0,
  restored: 0,
});

/** Scans every source and syncs each one that changed. */
export async function syncSkills(
  store: Store,
  options: SkillSyncOptions = {},
): Promise<SkillSyncReport> {
  const sources = options.sources ?? listSkillSources(store.db, options.env);
  const report: SkillSyncReport = { ...zeroCounts(), sources: [], embedQueue: [], jobsQueued: 0 };
  for (const source of sources) {
    const r = await syncSkillSource(store, source, options);
    report.sources.push(r);
  }
  // A project unlinked or archived: its sources are no longer listed, so its installs go missing.
  const listed = new Set(sources.map((s) => s.id));
  const gone = installSourcesLike(store.db, PROJECT_SOURCE_PREFIX).filter((id) => !listed.has(id));
  for (const id of gone) report.sources.push(syncDroppedSource(store, id, options));

  for (const r of report.sources) {
    for (const k of Object.keys(zeroCounts()) as (keyof SyncCounts)[]) report[k] += r[k];
    report.embedQueue.push(...r.embedQueue);
    report.jobsQueued += r.jobsQueued;
  }
  return report;
}

/** Whether a source has an install that was not seen once and is waiting to be confirmed. */
export function hasCandidate(db: Db, sourceId: string): boolean {
  return installsForSource(db, sourceId).some((r) => r.missing_state === "candidate");
}

const norm = (p: string): string => resolve(p).replaceAll("\\", "/").toLowerCase();

/**
 * The other sources with an install whose real file lies under `root` (a link into this folder):
 * a change here changes them too, and the file watcher can't see it from their side.
 */
export function sourcesLinkedInto(db: Db, root: string, exceptId: string): string[] {
  // Scans store canonical files. A watched root may itself have a linked
  // ancestor (for example /var on macOS) or disappear before the debounce ends.
  let target = root;
  try {
    target = realpathSync.native(root);
  } catch {
    // Keep matching the original path for a deleted or inaccessible folder.
  }
  const prefix = `${norm(target).replace(/\/+$/, "")}/`;
  const rows = db
    .prepare("select distinct source, real_path from skill_install where source != ?")
    .all(exceptId) as { source: string; real_path: string }[];
  return [
    ...new Set(rows.filter((r) => norm(r.real_path).startsWith(prefix)).map((r) => r.source)),
  ].sort();
}

// One scan in flight per source. A trigger during a scan sets `again`, and the scan runs once more
// when it ends (so a watch event and the timer never race, and a burst costs at most one extra scan).
interface Running {
  promise: Promise<SourceSyncReport>;
  again: boolean;
  /** For the rerun: a start-up sync only while every caller asked for one. */
  startup: boolean;
  options: SkillSyncOptions;
}
const running = new Map<string, Running>();

/** Scans one source and syncs it if anything changed. */
export function syncSkillSource(
  store: Store,
  source: SkillSource,
  options: SkillSyncOptions = {},
): Promise<SourceSyncReport> {
  const key = `${store.dataDir}\0${source.id}`;
  const current = running.get(key);
  if (current) {
    current.again = true;
    current.startup = current.startup && options.startup === true;
    current.options = options;
    return current.promise;
  }
  const entry = { again: false, startup: options.startup === true, options } as Running;
  entry.promise = (async () => {
    try {
      let report = await scanAndApply(store, source, options);
      while (entry.again) {
        entry.again = false;
        const next = await scanAndApply(store, source, {
          ...entry.options,
          startup: entry.startup,
        });
        // The caller decides on the kick from this report: keep the first pass's jobs in it.
        report = {
          ...next,
          embedQueue: [...new Set([...report.embedQueue, ...next.embedQueue])],
          jobsQueued: report.jobsQueued + next.jobsQueued,
        };
      }
      return report;
    } finally {
      running.delete(key);
    }
  })();
  running.set(key, entry);
  return entry.promise;
}

async function scanAndApply(
  store: Store,
  source: SkillSource,
  options: SkillSyncOptions,
): Promise<SourceSyncReport> {
  const rows = installsForSource(store.db, source.id);
  // A mirrored skill recorded under another namespace than the mirror rule gives now (the manifest
  // appeared or changed) is read again, so it moves to the right skill.
  const mirrorMoved = (r: SkillInstallRow): boolean => {
    if (!source.mirror || !r.path.startsWith(join(source.root, "synced") + sep)) return false;
    const want = installNamespace(source, { synced: true, folder: basename(dirname(r.path)) });
    return getSkill(store.db, r.skill_id)?.namespace !== want;
  };
  const cache = new Map<string, CachedInstall>(
    rows
      .filter((r) => !mirrorMoved(r))
      .map((r) => [r.path, { size: r.size, mtime: r.mtime, realPath: r.real_path }]),
  );
  const scan = await scanSource(source, {
    cache,
    ...(options.readFile ? { readFile: options.readFile } : {}),
  });
  const base = { ...zeroCounts(), id: source.id, embedQueue: [] as string[], jobsQueued: 0 };
  if (scan.status === "not_found") return { ...base, status: "not_found", reads: 0 };

  const now = (options.now ?? (() => new Date()))();
  const startup = options.startup === true;
  if (!needsWrite(rows, scan, startup, now))
    return { ...base, status: "unchanged", reads: scan.reads };
  const result = writeTx(store, () => applySource(store.db, source, scan, startup, now));
  return { ...base, ...result, status: "changed", reads: scan.reads };
}

function syncDroppedSource(
  store: Store,
  sourceId: string,
  options: SkillSyncOptions,
): SourceSyncReport {
  const base = {
    ...zeroCounts(),
    id: sourceId,
    embedQueue: [] as string[],
    jobsQueued: 0,
    reads: 0,
  };
  const now = (options.now ?? (() => new Date()))();
  const startup = options.startup === true;
  const rows = installsForSource(store.db, sourceId);
  if (!rows.some((r) => goneNeedsWrite(r, startup, now))) return { ...base, status: "unchanged" };
  const result = writeTx(store, () => {
    const ctx = new Applier(store.db, now);
    for (const row of installsForSource(store.db, sourceId)) ctx.markGone(row, startup);
    return ctx.finish();
  });
  return { ...base, ...result, status: "changed" };
}

function goneNeedsWrite(row: SkillInstallRow, startup: boolean, now: Date): boolean {
  if (row.missing_state === null) return true;
  return row.missing_state === "candidate" && !startup && confirmable(row, now);
}

function confirmable(row: SkillInstallRow, now: Date): boolean {
  const since = Date.parse(row.missing_since ?? "");
  return Number.isFinite(since) && now.getTime() - since >= MISSING_AFTER_MS;
}

/** Whether applying this scan would change anything. Read only; errs towards true. */
function needsWrite(
  rows: SkillInstallRow[],
  scan: Extract<ScanResult, { status: "ok" }>,
  startup: boolean,
  now: Date,
): boolean {
  const byPath = new Map(rows.map((r) => [r.path, r]));
  for (const f of scan.found) {
    const row = byPath.get(f.path);
    byPath.delete(f.path);
    if (!row) {
      if (f.read) return true;
      continue;
    }
    if (row.missing_state !== null || f.read) return true;
  }
  for (const row of byPath.values()) if (goneNeedsWrite(row, startup, now)) return true;
  return false;
}

type Found = FoundInstall & { read: NonNullable<FoundInstall["read"]> };

function applySource(
  db: Db,
  source: SkillSource,
  scan: Extract<ScanResult, { status: "ok" }>,
  startup: boolean,
  now: Date,
): Omit<SourceSyncReport, "id" | "status" | "reads"> {
  const ctx = new Applier(db, now);
  const rows = installsForSource(db, source.id);
  const byPath = new Map(rows.map((r) => [r.path, r]));
  const seen = new Set<string>();
  const fresh: Found[] = [];
  /** Installs that vanished in this scan (or whose file now names another skill). */
  const vanished: SkillInstallRow[] = [];

  for (const f of scan.found) {
    seen.add(f.path);
    const row = byPath.get(f.path);
    if (!f.read) {
      // Same file as recorded (stat cache), or seen but not readable: only a return needs a write.
      if (row && row.missing_state !== null) ctx.returned(row);
      continue;
    }
    const found = f as Found;
    if (!row) {
      fresh.push(found);
      continue;
    }
    const skill = getSkill(db, row.skill_id);
    if (
      skill &&
      skill.namespace === installNamespace(source, f) &&
      skill.name === found.read.name
    ) {
      ctx.refresh(row, found);
    } else {
      // The file now names another skill: the old one lost this install, a new one may be a rename.
      vanished.push(row);
      fresh.push(found);
    }
  }
  for (const row of rows) {
    if (!seen.has(row.path) && row.missing_state === null) vanished.push(row);
  }

  // Renames: same body_hash, exactly one on each side.
  const renamedRows = new Set<number>();
  const renamedPaths = new Set<string>();
  if (vanished.length > 0 && fresh.length > 0) {
    const goneHash = new Map<number, string | undefined>(
      vanished.map((r) => {
        const body = versionBody(db, r.skill_id, r.content_hash);
        return [r.id, body === undefined ? undefined : bodyHash(parseSkillFile(body).body)];
      }),
    );
    for (const f of fresh) {
      const olds = vanished.filter((r) => goneHash.get(r.id) === f.read.bodyHash);
      if (olds.length !== 1) continue;
      const old = olds[0] as SkillInstallRow;
      // The path must be free for the old install to move there (or be its own).
      const atPath = byPath.get(f.path);
      if (atPath && atPath.id !== old.id) continue;
      const news = fresh.filter((n) => n.read.bodyHash === f.read.bodyHash);
      if (news.length !== 1) continue;
      if (ctx.rename(source, old, f)) {
        renamedRows.add(old.id);
        renamedPaths.add(f.path);
      }
    }
  }

  for (const f of fresh) {
    if (renamedPaths.has(f.path)) continue;
    const existing = byPath.get(f.path);
    // An install that moved by rename is no longer at its old path.
    ctx.attach(source, f, existing && !renamedRows.has(existing.id) ? existing : undefined);
  }
  for (const row of vanished) {
    if (renamedRows.has(row.id)) continue;
    if (seen.has(row.path)) continue; // re-attached in place by attach()
    ctx.markGone(row, startup);
  }
  // Candidates from an earlier scan, still not seen.
  for (const row of rows) {
    if (!seen.has(row.path) && row.missing_state === "candidate") ctx.markGone(row, startup);
  }
  return ctx.finish();
}

/** The writes of one sync transaction, and what they changed. */
class Applier {
  readonly counts = zeroCounts();
  /** Skills whose installs changed: their current text and removed_at are checked at the end. */
  private readonly touched = new Set<string>();
  private readonly textChanged = new Set<string>();
  private readonly at: string;

  constructor(
    private readonly db: Db,
    private readonly now: Date,
  ) {
    this.at = now.toISOString();
  }

  returned(row: SkillInstallRow): void {
    markInstallSeen(this.db, row.id, this.at);
    this.counts.returned++;
    this.touched.add(row.skill_id);
  }

  /** The same skill's file at the same path was read again. */
  refresh(row: SkillInstallRow, f: Found): void {
    const same =
      row.content_hash === f.read.contentHash &&
      row.size === f.size &&
      row.mtime === f.mtime &&
      row.real_path === f.realPath &&
      row.missing_state === null;
    if (same) return;
    if (row.missing_state !== null) this.counts.returned++;
    updateInstall(this.db, row.id, this.fields(row.skill_id, f), this.at);
    const skill = getSkill(this.db, row.skill_id);
    addVersionIfNew(this.db, row.skill_id, this.version(skill?.name ?? f.read.name, f), this.at);
    this.touched.add(row.skill_id);
  }

  /**
   * An install that vanished and one that appeared with the same body. Same identity (a folder
   * renamed): the install moves. New identity: the skill takes the new name, unless that name is
   * already a skill or the old skill is still installed elsewhere; then it is not a rename and the
   * usual rules apply. Returns whether it was handled here.
   */
  rename(source: SkillSource, old: SkillInstallRow, f: Found): boolean {
    const skill = getSkill(this.db, old.skill_id);
    if (!skill) return false;
    const namespace = installNamespace(source, f);
    if (skill.namespace === namespace && skill.name === f.read.name) {
      updateInstall(this.db, old.id, this.fields(skill.id, f), this.at);
      addVersionIfNew(this.db, skill.id, this.version(skill.name, f), this.at);
      this.touched.add(skill.id);
      return true;
    }
    if (skill.namespace !== namespace) return false;
    if (getSkillByIdentity(this.db, namespace, f.read.name)) return false;
    const elsewhere = installsForSkill(this.db, skill.id).some(
      (i) => i.id !== old.id && i.missing_state !== "missing",
    );
    if (elsewhere) return false;
    setSkillName(this.db, skill.id, f.read.name, this.at);
    updateInstall(this.db, old.id, this.fields(skill.id, f), this.at);
    addVersionIfNew(this.db, skill.id, this.version(f.read.name, f), this.at);
    this.counts.renamed++;
    this.touched.add(skill.id);
    this.textChanged.add(skill.id); // the name is part of what is embedded
    return true;
  }

  /** A new install (or a file at a known path that now names another skill). */
  attach(source: SkillSource, f: Found, existing: SkillInstallRow | undefined): void {
    const namespace = installNamespace(source, f);
    let skill = getSkillByIdentity(this.db, namespace, f.read.name);
    if (!skill) {
      const id = insertSkill(
        this.db,
        {
          namespace,
          name: f.read.name,
          description: f.read.description,
          body: f.read.text,
          contentHash: f.read.contentHash,
          bodyHash: f.read.bodyHash,
        },
        this.at,
      );
      skill = getSkill(this.db, id);
      this.counts.created++;
      this.textChanged.add(id);
    }
    if (!skill) return;
    if (existing) {
      this.touched.add(existing.skill_id);
      updateInstall(this.db, existing.id, this.fields(skill.id, f), this.at);
    } else {
      insertInstall(
        this.db,
        {
          ...this.fields(skill.id, f),
          source: source.id,
          agent: source.agent,
          scope: source.scope,
          pluginId: source.pluginId,
          projectId: source.projectId,
        },
        this.at,
      );
    }
    addVersionIfNew(this.db, skill.id, this.version(skill.name, f), this.at);
    this.touched.add(skill.id);
  }

  /** Not seen: candidate first, then missing on a later scan at least 10 s on (never at start-up). */
  markGone(row: SkillInstallRow, startup: boolean): void {
    if (row.missing_state === null) {
      setInstallMissing(this.db, row.id, "candidate", this.at);
      this.counts.candidates++;
      this.touched.add(row.skill_id);
    } else if (row.missing_state === "candidate" && !startup && confirmable(row, this.now)) {
      setInstallMissing(this.db, row.id, "missing", row.missing_since);
      this.counts.missing++;
      this.touched.add(row.skill_id);
    }
  }

  finish(): SyncCounts & { embedQueue: string[]; jobsQueued: number } {
    for (const id of this.touched) this.settle(id);
    const embedQueue = [...this.textChanged];
    // In this same writeTx, so a skill's new text and its embedding job are committed together.
    let jobsQueued = 0;
    for (const skillId of embedQueue) {
      if (enqueue(this.db, "embed_skill", { skillId })) jobsQueued++;
    }
    this.counts.textChanged = embedQueue.length - this.counts.created;
    return { ...this.counts, embedQueue, jobsQueued };
  }

  /** The skill's current text (from its best live install) and its removed_at. */
  private settle(skillId: string): void {
    const skill = getSkill(this.db, skillId);
    if (!skill) return;
    const live = installsForSkill(this.db, skillId).filter((i) => i.missing_state !== "missing");
    if (live.length === 0) {
      if (skill.removed_at === null) {
        setSkillRemovedAt(this.db, skillId, this.at);
        this.counts.removed++;
      }
      return; // a removed skill keeps its last text
    }
    if (skill.removed_at !== null) {
      setSkillRemovedAt(this.db, skillId, null);
      this.counts.restored++;
    }
    live.sort(
      (a, b) =>
        sourceRank(a.agent, a.scope) - sourceRank(b.agent, b.scope) ||
        compare(a.source, b.source) ||
        compare(a.path, b.path),
    );
    const best = live[0] as SkillInstallRow;
    if (best.content_hash === skill.content_hash) return;
    const body = versionBody(this.db, skillId, best.content_hash);
    if (body === undefined) return;
    const parsed = parseSkillFile(body);
    setSkillText(
      this.db,
      skillId,
      {
        description: parsed.description ?? "",
        body,
        contentHash: best.content_hash,
        bodyHash: bodyHash(parsed.body),
      },
      this.at,
    );
    this.textChanged.add(skillId);
  }

  private fields(skillId: string, f: Found) {
    return {
      skillId,
      path: f.path,
      realPath: f.realPath,
      size: f.size,
      mtime: f.mtime,
      contentHash: f.read.contentHash,
    };
  }

  private version(name: string, f: Found) {
    return { name, body: f.read.text, contentHash: f.read.contentHash };
  }
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
