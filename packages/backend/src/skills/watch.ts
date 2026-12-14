// Watches the skill folders for changes made by the agents, shaped like docs/watch.ts: fs.watch
// (recursive), a debounce per source, never throws. A change says which source to scan; a change
// to a plugin list says "list the sources again". Nothing here reads a skill: the host scans.
//
// Events under .in_use, .staging and .trash are ignored (Claude Code touches .in_use when a
// session starts; that must not cost a scan), and so are node_modules and .git.
import { existsSync, type FSWatcher, realpathSync, watch } from "node:fs";
import { resolve } from "node:path";
import type { PluginWatchTarget, SkillSource } from "./sources.js";

export const SKILL_WATCH_DEBOUNCE_MS = 2_000;
export const SKILL_WATCH_RESTART_MS = 1_000;
const RESTART_MAX_MS = 60_000;

const IGNORED = new Set([".in_use", ".staging", ".trash", "node_modules", ".git"]);

/** True for an event path (relative to the watched folder) that is worth a scan. */
export function skillEventCounts(filename: string): boolean {
  return !filename.split(/[\\/]/).some((part) => IGNORED.has(part));
}

export interface SkillWatchOptions {
  /** The sources to watch now; asked again at start and on every `refresh()`. */
  sources: () => SkillSource[];
  /** The plugin lists to watch (a change means the plugins may have changed). */
  discovery?: () => PluginWatchTarget[];
  /** A source's folder changed. */
  onSource: (source: SkillSource) => void;
  /** A plugin list changed: list the sources again and sync. */
  onDiscover?: () => void;
  onError: (error: Error) => void;
  /** Events for one source within this long are reported once. Default 2 s. */
  debounceMs?: number;
  /** The first pause before a failed watch starts again; tests shorten it. */
  restartMs?: number;
}

/** Stops every watcher and timer; `refresh` re-reads the lists and watches what is new (and drops what is gone). */
export type StopSkillWatch = (() => void) & { refresh: () => void };

interface Watched {
  /** What is being watched, for telling a changed list from the same one. */
  key: string;
  dir: string;
  recursive: boolean;
  /** Which source(s) an event belongs to; for a discovery target, the file names that count. */
  report: (filename: string | null) => void;
  watcher?: FSWatcher;
  restart?: ReturnType<typeof setTimeout>;
  retryMs: number;
}

/**
 * Starts watching. Never throws: a watch that can't start, or fails later, goes to `onError` and
 * starts again after a pause that doubles up to a minute (the 5-minute rescan covers the gap; a
 * restart also scans the source, since changes made while nothing watched were missed).
 */
export function watchSkills(options: SkillWatchOptions): StopSkillWatch {
  const { onError } = options;
  const debounceMs = options.debounceMs ?? SKILL_WATCH_DEBOUNCE_MS;
  const firstRetry = options.restartMs ?? SKILL_WATCH_RESTART_MS;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const watched = new Map<string, Watched>();
  let stopped = false;

  const schedule = (key: string, run: () => void) => {
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        if (stopped) return;
        try {
          run();
        } catch (error) {
          onError(error as Error);
        }
      }, debounceMs),
    );
  };

  const open = (w: Watched): boolean => {
    if (stopped) return false;
    try {
      const fsw = watch(w.dir, { recursive: w.recursive, persistent: false }, (_e, filename) => {
        w.retryMs = firstRetry; // it works again: the next failure starts from a short pause
        w.report(filename === null ? null : String(filename));
      });
      fsw.on("error", (error) => {
        if (w.watcher === fsw) fail(w, error);
      });
      w.watcher = fsw;
      return true;
    } catch (error) {
      fail(w, error as Error);
      return false;
    }
  };

  const fail = (w: Watched, error: Error) => {
    onError(error);
    w.watcher?.close();
    w.watcher = undefined;
    if (stopped || w.restart) return;
    w.restart = setTimeout(() => {
      w.restart = undefined;
      if (stopped || watched.get(w.key) !== w) return;
      w.retryMs = Math.min(w.retryMs * 2, RESTART_MAX_MS);
      if (open(w)) w.report(null); // what changed meanwhile was missed
    }, w.retryMs);
    w.restart.unref?.();
  };

  const drop = (w: Watched) => {
    clearTimeout(w.restart);
    w.watcher?.close();
  };

  const add = (key: string, dir: string, recursive: boolean, report: Watched["report"]) => {
    if (watched.has(key)) return;
    const w: Watched = { key, dir, recursive, report, retryMs: firstRetry };
    watched.set(key, w);
    open(w);
  };

  /** The folders to watch for one source: the folder as found, and its real target when it is a link. */
  const foldersOf = (source: SkillSource): string[] => {
    const dirs = [resolve(source.root)];
    try {
      const real = realpathSync(source.root);
      if (resolve(real).toLowerCase() !== dirs[0]?.toLowerCase()) dirs.push(real);
    } catch {}
    return dirs;
  };

  const refresh = () => {
    if (stopped) return;
    const wanted = new Set<string>();
    try {
      for (const source of options.sources()) {
        if (!existsSync(source.root)) continue; // nothing to watch; the timer notices it appearing
        for (const dir of foldersOf(source)) {
          const key = `s\0${source.id}\0${dir}`;
          wanted.add(key);
          add(key, dir, true, (filename) => {
            if (filename !== null && !skillEventCounts(filename)) return;
            schedule(`s\0${source.id}`, () => options.onSource(source));
          });
        }
      }
      for (const target of options.discovery?.() ?? []) {
        if (!existsSync(target.dir)) continue;
        const key = `d\0${target.dir}`;
        wanted.add(key);
        const names = new Set(target.files.map((f) => f.toLowerCase()));
        add(key, target.dir, false, (filename) => {
          if (filename !== null && !names.has(filename.toLowerCase())) return;
          schedule("d", () => options.onDiscover?.());
        });
      }
    } catch (error) {
      onError(error as Error);
    }
    for (const [key, w] of watched) {
      if (wanted.has(key)) continue;
      drop(w);
      watched.delete(key);
    }
  };
  refresh();

  const stop = (() => {
    stopped = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    for (const w of watched.values()) drop(w);
    watched.clear();
  }) as StopSkillWatch;
  stop.refresh = refresh;
  return stop;
}
