// A fixed-row-height virtual list: the rows in view plus a little more are in the page, the
// rest is empty space of the right height. Hand-written (no library to pin or audit).
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

/** What a scroller of zero height (not laid out yet, or a test) is taken to show. */
const FALLBACK_VIEWPORT = 640;

export interface RowRange {
  /** The first row to draw. */
  start: number;
  /** One past the last row to draw. */
  end: number;
}

/** The rows to draw for a scroll position: those in view, plus `overscan` above and below. */
export function visibleRange(
  scrollTop: number,
  viewport: number,
  rowHeight: number,
  count: number,
  overscan: number,
): RowRange {
  // A browser keeps scrollTop inside the content; a stale value (the list just got shorter) is pulled back.
  const top = Math.min(Math.max(0, scrollTop), Math.max(0, count * rowHeight - viewport));
  const first = Math.floor(top / rowHeight);
  const last = Math.ceil((top + viewport) / rowHeight);
  return {
    start: Math.max(0, Math.min(first - overscan, count)),
    end: Math.max(0, Math.min(last + overscan, count)),
  };
}

export interface VirtualRows extends RowRange {
  /** Put on the scroll container. */
  onScroll(): void;
  /** Where the full list ends, for the spacer inside the container. */
  totalHeight: number;
  /** Scrolls the least that brings the row fully into view. */
  reveal(index: number): void;
  /** How many rows fit, for Page Up and Page Down. */
  pageSize: number;
}

/**
 * Windows `count` rows of `rowHeight` px inside `scroller`. The element is held in state by the
 * caller (a callback ref), because it comes and goes: the list is replaced by a message and
 * back. Each new element is measured when it attaches.
 */
export function useVirtualRows(
  scroller: HTMLElement | null,
  count: number,
  rowHeight: number,
  overscan = 6,
): VirtualRows {
  // Only the first visible row is kept, not the pixel: scrolling re-renders once per row, not per pixel.
  const [view, setView] = useState({ first: 0, viewport: FALLBACK_VIEWPORT });

  const measure = useCallback(() => {
    const el = scroller;
    if (!el) return;
    const next = {
      first: Math.floor(Math.max(0, el.scrollTop) / rowHeight),
      viewport: el.clientHeight || FALLBACK_VIEWPORT,
    };
    setView((old) => (old.first === next.first && old.viewport === next.viewport ? old : next));
  }, [scroller, rowHeight]);

  useLayoutEffect(() => {
    measure();
    const el = scroller;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, scroller]);

  const reveal = useCallback(
    (index: number) => {
      const el = scroller;
      if (!el) return;
      const viewport = el.clientHeight || FALLBACK_VIEWPORT;
      const top = index * rowHeight;
      let scrollTop = el.scrollTop;
      if (top < scrollTop) scrollTop = top;
      else if (top + rowHeight > scrollTop + viewport) scrollTop = top + rowHeight - viewport;
      if (scrollTop === el.scrollTop) return;
      el.scrollTop = scrollTop;
      // The scroll event follows later; the window must be right in this render already.
      setView({ first: Math.floor(scrollTop / rowHeight), viewport });
    },
    [scroller, rowHeight],
  );

  return {
    ...visibleRange(view.first * rowHeight, view.viewport, rowHeight, count, overscan),
    onScroll: measure,
    totalHeight: count * rowHeight,
    reveal,
    pageSize: Math.max(1, Math.floor(view.viewport / rowHeight) - 1),
  };
}

export interface VirtualList extends RowRange {
  onScroll(): void;
  totalHeight: number;
  /** Where each row starts, from the top of the list. */
  offsetOf(index: number): number;
  reveal(index: number): void;
  /** About how many rows fit, for Page Up and Page Down. */
  pageSize: number;
}

/** The last index whose row starts at or above `y`. */
function indexAt(offsets: readonly number[], y: number): number {
  let lo = 0;
  let hi = Math.max(0, offsets.length - 2);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((offsets[mid] ?? 0) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Like useVirtualRows, for rows of a few fixed heights (`sizes[i]` is row i's): headings can be
 * shorter than rows. Only the first visible row is kept, so scrolling re-renders once per row.
 */
export function useVirtualList(
  scroller: HTMLElement | null,
  sizes: readonly number[],
  overscan = 6,
): VirtualList {
  const offsets = useMemo(() => {
    const out = [0];
    for (const s of sizes) out.push((out[out.length - 1] ?? 0) + s);
    return out;
  }, [sizes]);
  const latest = useRef(offsets);
  latest.current = offsets;
  const [view, setView] = useState({ first: 0, viewport: FALLBACK_VIEWPORT });

  const measure = useCallback(() => {
    const el = scroller;
    if (!el) return;
    const next = {
      first: indexAt(latest.current, Math.max(0, el.scrollTop)),
      viewport: el.clientHeight || FALLBACK_VIEWPORT,
    };
    setView((old) => (old.first === next.first && old.viewport === next.viewport ? old : next));
  }, [scroller]);

  useLayoutEffect(() => {
    measure();
    const el = scroller;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, scroller]);

  // The rows changed (a group folded, a filter): the first visible row is found again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: offsets is what changed
  useLayoutEffect(() => measure(), [offsets, measure]);

  const reveal = useCallback(
    (index: number) => {
      const el = scroller;
      if (!el) return;
      const o = latest.current;
      const viewport = el.clientHeight || FALLBACK_VIEWPORT;
      const top = o[index] ?? 0;
      const bottom = o[index + 1] ?? top;
      let scrollTop = el.scrollTop;
      if (top < scrollTop) scrollTop = top;
      else if (bottom > scrollTop + viewport) scrollTop = bottom - viewport;
      if (scrollTop === el.scrollTop) return;
      el.scrollTop = scrollTop;
      setView({ first: indexAt(o, scrollTop), viewport });
    },
    [scroller],
  );

  const count = sizes.length;
  const total = offsets[count] ?? 0;
  const top = Math.min(offsets[view.first] ?? 0, Math.max(0, total - view.viewport));
  const first = indexAt(offsets, top);
  const last = indexAt(offsets, top + view.viewport);
  return {
    start: Math.max(0, Math.min(first - overscan, count)),
    end: Math.max(0, Math.min(last + 1 + overscan, count)),
    onScroll: measure,
    totalHeight: total,
    offsetOf: (index) => offsets[index] ?? 0,
    reveal,
    pageSize: Math.max(1, Math.floor(view.viewport / 60) - 1),
  };
}
