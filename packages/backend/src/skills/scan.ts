// Finds the SKILL.md files under one source's root. Read only: nothing in an agent folder is ever
// written. Async, and yields between folders, so a scan never blocks the event loop for long.
//
// A file whose size and modified time match the stored install (the stat cache) is not read or
// hashed. A root that is absent or can't be read gives "not_found": the caller then records nothing
// for that source, so one failed read never flips a whole agent to removed.
import type { Stats } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { bodyHash, parseSkillFile, sha256 } from "./frontmatter.js";
import type { SkillSource } from "./sources.js";

export const SKILL_FILE = "SKILL.md";
/** Larger files are not read: a skill this big is not a skill. */
export const MAX_SKILL_BYTES = 256 * 1024;
/** Never looked into: deleted, half-installed and in-use copies, and dependencies. */
const SKIPPED = new Set([".trash", ".staging", ".in_use", "node_modules"]);
/** The folder of synced buckets: `<root>/synced/<bucket>/<name>/SKILL.md`. */
const SYNCED = "synced";

export interface CachedInstall {
  size: number;
  mtime: number;
  realPath: string;
}

export interface ReadSkill {
  text: string;
  contentHash: string;
  bodyHash: string;
  /** Front matter name, else the folder's name. */
  name: string;
  description: string;
}

export interface FoundInstall {
  /** The SKILL.md as found (through any link). */
  path: string;
  /** Where it really is, behind links. */
  realPath: string;
  /** The skill folder's name. */
  folder: string;
  /** Found under `synced/<bucket>/`: a mirror of the desktop's skills-plugin. */
  synced?: boolean;
  size: number;
  mtime: number;
  /** Set when the file was read; absent when the stat cache matched. */
  read?: ReadSkill;
  /** Seen but not read (too large, or could not be read): its stored install is left as it is. */
  skipped?: "too_large" | "unreadable";
}

export type ScanResult =
  | { status: "ok"; found: FoundInstall[]; reads: number }
  | { status: "not_found" };

export interface ScanOptions {
  /** Stored installs of this source by path: the stat cache. */
  cache?: ReadonlyMap<string, CachedInstall>;
  /** Tests count reads with it. */
  readFile?: (path: string) => Promise<string>;
}

const readUtf8 = (path: string): Promise<string> => readFile(path, "utf8");

export async function scanSource(
  source: SkillSource,
  options: ScanOptions = {},
): Promise<ScanResult> {
  const cache = options.cache ?? new Map<string, CachedInstall>();
  const read = options.readFile ?? readUtf8;
  const found: FoundInstall[] = [];
  let reads = 0;

  /** Records `<dir>/SKILL.md` when it is a file. Returns whether it is one. */
  const tryFolder = async (dir: string, folder: string, synced = false): Promise<boolean> => {
    const file = join(dir, SKILL_FILE);
    let st: Stats;
    try {
      st = await stat(file);
    } catch {
      return false;
    }
    if (!st.isFile()) return false;
    const size = st.size;
    const mtime = st.mtimeMs;
    const cached = cache.get(file);
    if (size > MAX_SKILL_BYTES) {
      found.push({
        path: file,
        realPath: cached?.realPath ?? file,
        folder,
        ...(synced ? { synced } : {}),
        size,
        mtime,
        skipped: "too_large",
      });
      return true;
    }
    if (cached && cached.size === size && cached.mtime === mtime) {
      found.push({
        path: file,
        realPath: cached.realPath,
        folder,
        ...(synced ? { synced } : {}),
        size,
        mtime,
      });
      return true;
    }
    let text: string;
    let realPath = file;
    try {
      reads++;
      text = await read(file);
      realPath = await realpath(file).catch(() => file);
    } catch {
      found.push({
        path: file,
        realPath: cached?.realPath ?? file,
        folder,
        ...(synced ? { synced } : {}),
        size,
        mtime,
        skipped: "unreadable",
      });
      return true;
    }
    const parsed = parseSkillFile(text);
    found.push({
      path: file,
      realPath,
      folder,
      ...(synced ? { synced } : {}),
      size,
      mtime,
      read: {
        text,
        contentHash: sha256(text),
        bodyHash: bodyHash(parsed.body),
        name: parsed.name ?? folder,
        description: parsed.description ?? "",
      },
    });
    return true;
  };

  /** The sub-folders of `dir` worth looking into; null when it can't be listed. */
  const folders = async (dir: string): Promise<string[] | null> => {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      // A link (or junction) to a folder is not isDirectory(): keep everything but plain files.
      return entries
        .filter((e) => !e.isFile() && !SKIPPED.has(e.name))
        .map((e) => e.name)
        .sort();
    } catch {
      return null;
    }
  };

  if (source.layout === "plugin") {
    // A plugin's own folder: <plugin>/skills/<name>/SKILL.md, or, for a converted upload with no
    // skills folder, <plugin>/<name>/SKILL.md. A plugin folder that is gone means its skills are
    // gone (the "not found" rule is for top-level roots only). `include` limits it to some folders.
    const only = source.include ? new Set(source.include) : undefined;
    const wanted = (names: string[]) => (only ? names.filter((n) => only.has(n)) : names);
    const inSkills = wanted((await folders(join(source.root, "skills"))) ?? []);
    for (const name of inSkills) await tryFolder(join(source.root, "skills", name), name);
    if (inSkills.length === 0) {
      for (const name of wanted((await folders(source.root)) ?? []).filter(
        (n) => !n.startsWith("."),
      )) {
        await tryFolder(join(source.root, name), name);
      }
    }
    return { status: "ok", found, reads };
  }

  const top = await folders(source.root);
  if (top === null) return { status: "not_found" };
  for (const name of top) {
    const dir = join(source.root, name);
    if (await tryFolder(dir, name)) continue;
    // Not a skill itself: a folder of skills (`.system/<name>`), or of buckets (`synced/<b>/<name>`).
    for (const child of (await folders(dir)) ?? []) {
      const childDir = join(dir, child);
      if (name !== SYNCED) {
        await tryFolder(childDir, child);
        continue;
      }
      for (const skill of (await folders(childDir)) ?? []) {
        await tryFolder(join(childDir, skill), skill, true);
      }
    }
    await nextTurn();
  }
  return { status: "ok", found, reads };
}
