// What the Sessions sheet's list shows, apart from drawing it: the sessions grouped by period
// (timeline.ts), short throwaway runs folded into one row, closed groups and folds left out.
// Every line has a fixed height by its type, so the list can be windowed (virtual.ts).
import type { SessionRowView, SessionView } from "@kepler/backend/protocol";
import { groupByPeriod } from "../timeline";

/** How tall each kind of line is drawn, in px. The CSS draws them at these heights. */
export const GROUP_HEIGHT = 40;
export const ROW_HEIGHT = 62;

/** A session under this long, never summarized, is a throwaway: a run of them with one title folds. */
const SHORT_MS = 5 * 60_000;

/** A line that can be shown in the reading pane: a session, or a fold of short ones. */
export type Row =
  | { type: "session"; key: string; session: SessionRowView; group: string; nested: boolean }
  | {
      type: "fold";
      key: string;
      title: string;
      sessions: SessionRowView[];
      group: string;
      open: boolean;
    };

export type Item =
  | { type: "group"; key: string; label: string; count: number; open: boolean }
  | Row;

export const isShortThrowaway = (s: SessionView) =>
  s.summaryState === "not_summarized" &&
  s.endedAt !== null &&
  Date.parse(s.endedAt) - Date.parse(s.startedAt) < SHORT_MS;

/** A group's sessions as rows: runs of short, unsummarized sessions with one title fold into one. */
function foldRuns(
  sessions: readonly SessionRowView[],
  group: string,
  openFolds: ReadonlySet<string>,
): Row[] {
  const out: Row[] = [];
  let run: SessionRowView[] = [];
  const flush = () => {
    const first = run[0];
    if (run.length === 1 && first) {
      out.push({ type: "session", key: first.id, session: first, group, nested: false });
    } else if (first) {
      const key = `fold-${first.id}`;
      const open = openFolds.has(key);
      out.push({ type: "fold", key, title: first.title, sessions: run, group, open });
      if (open) {
        for (const s of run)
          out.push({ type: "session", key: s.id, session: s, group, nested: true });
      }
    }
    run = [];
  };
  for (const s of sessions) {
    if (isShortThrowaway(s) && run[0]?.title === s.title) run.push(s);
    else {
      flush();
      if (isShortThrowaway(s)) run = [s];
      else out.push({ type: "session", key: s.id, session: s, group, nested: false });
    }
  }
  flush();
  return out;
}

export interface ListModel {
  /** The lines drawn, in order: a heading per group, then its rows unless the group is closed. */
  items: Item[];
  /** Every row by key, those in closed groups and closed folds too, for the reading pane. */
  rows: Map<string, Row>;
}

export function buildList(
  sessions: readonly SessionRowView[],
  now: Date,
  closedGroups: ReadonlySet<string>,
  openFolds: ReadonlySet<string>,
): ListModel {
  const items: Item[] = [];
  const rows = new Map<string, Row>();
  for (const g of groupByPeriod(sessions, now)) {
    const open = !closedGroups.has(g.key);
    items.push({
      type: "group",
      key: `group-${g.key}`,
      label: g.label,
      count: g.sessions.length,
      open,
    });
    const groupRows = foldRuns(g.sessions, g.key, openFolds);
    for (const row of groupRows) {
      rows.set(row.key, row);
      if (row.type === "fold") {
        for (const s of row.sessions) {
          if (!rows.has(s.id)) {
            rows.set(s.id, { type: "session", key: s.id, session: s, group: g.key, nested: true });
          }
        }
      }
    }
    if (open) items.push(...groupRows);
  }
  return { items, rows };
}

export const heightOf = (item: Item) => (item.type === "group" ? GROUP_HEIGHT : ROW_HEIGHT);

/** The group heading a row sits under, by index, or -1. */
export function groupIndexOf(items: readonly Item[], index: number): number {
  for (let i = index; i >= 0; i--) if (items[i]?.type === "group") return i;
  return -1;
}
