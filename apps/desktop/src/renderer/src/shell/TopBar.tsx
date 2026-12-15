import { useEffect, useRef, useState } from "react";
import { FailedIcon, SearchIcon } from "../components/icons";
import { Logo } from "../components/Logo";
import { useReviewCounts } from "../data/queries";
import { tourOpen, useAppState } from "../state/app-state";
import { ConflictReview } from "./ConflictReview";
import { JobStatusChip } from "./StatusChip";
import chips from "./StatusChip.module.css";
import styles from "./TopBar.module.css";

/**
 * The title bar (Agreed 2026-12-14): the window has no native one, so this bar is it. The name and
 * the status chip on the left, the way into the palette in the middle (Ctrl K does the same), and
 * room on the right for the caption buttons the system draws over it (on a Mac, the traffic
 * lights sit on the left instead: the env() insets in its CSS make room either way). Its empty
 * parts drag the window; a double-click maximises it.
 */
export function TopBar() {
  const [state, dispatch] = useAppState();
  const search = useRef<HTMLButtonElement>(null);
  const focused = useWindowFocused();
  const [reviewing, setReviewing] = useState(false);
  const counts = useReviewCounts().data;
  const alerts = counts?.alerts ?? 0;
  // After first-run setup ends, focus lands here (its Ctrl K hint says how to come back). An
  // effect, so it runs once the window under setup is no longer inert.
  useEffect(() => {
    if (state.focusSearch) search.current?.focus();
  }, [state.focusSearch]);
  // A drag region takes every click over it, even one meant for a layer above. While something
  // covers the bar (the palette, setup, the tour, the discard question), it stops dragging.
  const covered =
    state.paletteOpen || state.firstRun !== null || tourOpen(state) || state.confirmDiscard;
  return (
    <header
      className={styles.bar}
      data-drag={covered ? undefined : ""}
      data-inactive={focused ? undefined : ""}
      // The open palette takes the search field's place (it grows out of it and folds back into it).
      data-palette={state.paletteOpen ? "" : undefined}
    >
      <div className={styles.start}>
        <span className={styles.brand}>
          <Logo size={18} />
          <span className={styles.name}>Kepler</span>
        </span>
        <JobStatusChip />
        <span aria-live="polite" hidden={!counts?.enabled && !alerts}>
          {(counts?.enabled || alerts > 0) && (
            <button
              type="button"
              className={alerts ? `${chips.chip} ${styles.conflict}` : chips.chip}
              aria-haspopup="dialog"
              aria-label={alerts ? undefined : "Review memory conflicts"}
              title="Review memory conflicts"
              onClick={() => setReviewing(true)}
            >
              <FailedIcon />{" "}
              {alerts > 0 && `${alerts} ${alerts === 1 ? "conflict" : "conflicts"} to review`}
            </button>
          )}
        </span>
      </div>
      <button
        ref={search}
        type="button"
        className={styles.search}
        aria-keyshortcuts="Control+K"
        onClick={() => dispatch({ type: "openPalette" })}
      >
        <span className={styles.prompt}>
          <SearchIcon />
          Search everything
        </span>
        <kbd className={styles.key}>Ctrl K</kbd>
      </button>
      <div />
      {reviewing && <ConflictReview close={() => setReviewing(false)} />}
    </header>
  );
}

/** Whether the window has the focus: the bar's content dims while it doesn't, as Windows' does. */
function useWindowFocused(): boolean {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const on = () => setFocused(true);
    const off = () => setFocused(false);
    window.addEventListener("focus", on);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("focus", on);
      window.removeEventListener("blur", off);
    };
  }, []);
  return focused;
}
