// What the Projects index works out from the memory rows it already has: memories added per day
// for the last 30 days (the card's activity strip), and when a project was last active in words.
import type { MemoryListRow } from "@kepler/backend/protocol";

const DAY_MS = 86_400_000;

/** The strip's length: today and the 29 days before it. */
export const STRIP_DAYS = 30;

const startOfDay = (time: number) => {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/**
 * Memories added per local day over the last `STRIP_DAYS` days, per project id (`null` is About
 * me). Oldest day first, so the last entry is today. Archived memories are left out, as the
 * projects' own counts leave them out.
 */
export function dailyAdded(
  rows: readonly Pick<MemoryListRow, "projectId" | "createdAt" | "archived">[],
  now: number = Date.now(),
): Map<string | null, number[]> {
  const today = startOfDay(now);
  const out = new Map<string | null, number[]>();
  for (const row of rows) {
    if (row.archived) continue;
    const back = Math.round((today - startOfDay(Date.parse(row.createdAt))) / DAY_MS);
    if (back < 0 || back >= STRIP_DAYS) continue;
    let days = out.get(row.projectId);
    if (!days) {
      days = new Array<number>(STRIP_DAYS).fill(0);
      out.set(row.projectId, days);
    }
    days[STRIP_DAYS - 1 - back] = (days[STRIP_DAYS - 1 - back] ?? 0) + 1;
  }
  return out;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** When it was last active, short: "today", "yesterday", "3d ago", then the date after a week. */
export function ago(iso: string, now: number = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(Date.parse(iso))) / DAY_MS);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return dayFormat.format(new Date(iso));
}

/** The planet's width in px: 24 for an empty project up to 40, growing with its memories. */
export function planetSize(memories: number): number {
  return Math.round(Math.min(40, 24 + Math.log2(memories + 1) * 4));
}

/** Where a planet sits along its orbit, 16 to 42 percent of the way across, steady per project. */
export function orbitStop(id: string): number {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return 16 + (hash % 27);
}
