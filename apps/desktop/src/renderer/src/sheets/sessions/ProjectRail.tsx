import type { ConnectClient, ProjectRamp } from "@kepler/backend/protocol";
import { type CSSProperties, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { InfoIcon } from "../../components/icons";
import { PlanetSwatch } from "../PlanetSwatch";
import styles from "../SessionsSheet.module.css";
import { lastActive } from "../timeline";
import { AgentGlyph } from "./AgentGlyph";

export interface RailEntry {
  /** "" for every project, ABOUT_ME, or a project's id. */
  value: string;
  name: string;
  swatch: ProjectRamp | "sun" | "all";
  /** Sessions under the other filters (agent, search). */
  count: number;
  /** When the newest of them started, or null. */
  last: string | null;
  /** The agents that ran them, newest first, up to four. */
  agents: ConnectClient[];
  /** The heading drawn above this entry, if one starts here. */
  heading?: string;
}

/**
 * The projects rail, sunken beside the list: every project as a small lit planet with when it was
 * last active, the agents used and a count. One radio group (one Tab stop, the arrows move); the
 * selection is a raised thumb that slides to the chosen row.
 */
export function ProjectRail({
  entries,
  value,
  onChange,
  now,
}: {
  entries: RailEntry[];
  value: string;
  onChange(v: string): void;
  now: Date;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);
  const [glide, setGlide] = useState(false);
  const at = Math.max(
    0,
    entries.findIndex((e) => e.value === value),
  );

  // The thumb follows the chosen row, and is measured again when the rail changes size (fonts
  // arriving, the narrow layout). It cuts into place the first time and slides after that.
  useLayoutEffect(() => {
    const measure = () => {
      const el = buttons.current[at];
      if (el) setThumb({ top: el.offsetTop, height: el.offsetHeight });
    };
    measure();
    const box = list.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [at]);
  useLayoutEffect(() => {
    if (thumb && !glide) {
      const frame = requestAnimationFrame(() => setGlide(true));
      return () => cancelAnimationFrame(frame);
    }
  }, [thumb, glide]);

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = {
      ArrowDown: i + 1,
      ArrowRight: i + 1,
      ArrowUp: i - 1,
      ArrowLeft: i - 1,
      Home: 0,
      End: entries.length - 1,
    }[event.key];
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const next = (to + entries.length) % entries.length;
    onChange(entries[next]?.value ?? "");
    buttons.current[next]?.focus();
  };

  return (
    <nav className={styles.rail} aria-label="Projects">
      <div ref={list} className={styles.railList} role="radiogroup" aria-label="Project">
        {thumb && (
          <span
            className={styles.railThumb}
            data-glide={glide || undefined}
            style={{ "--y": `${thumb.top}px`, height: thumb.height } as CSSProperties}
            aria-hidden="true"
          />
        )}
        {entries.map((e, i) => {
          const on = i === at;
          const label = `${e.name}, ${e.count.toLocaleString()} ${e.count === 1 ? "session" : "sessions"}`;
          return [
            e.heading && (
              <p key={`h-${e.value}`} className={styles.railHeading} aria-hidden="true">
                {e.heading}
              </p>
            ),
            // biome-ignore lint/a11y/useSemanticElements: rows that pick one, drawn as buttons with roving focus
            <button
              key={e.value || "all"}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={label}
              title={label}
              tabIndex={on ? 0 : -1}
              className={styles.project}
              onClick={() => onChange(e.value)}
              onKeyDown={(ev) => onKey(ev, i)}
            >
              <Swatch kind={e.swatch} />
              <span className={styles.projectText}>
                <span className={styles.projectName}>{e.name}</span>
                <span className={styles.projectSub}>
                  {e.last ? lastActive(e.last, now) : "No sessions"}
                  {e.agents.length > 0 && (
                    <span className={styles.projectAgents}>
                      {e.agents.map((a) => (
                        <AgentGlyph key={a} client={a} size={10} />
                      ))}
                    </span>
                  )}
                </span>
              </span>
              <span className={styles.projectCount}>{e.count.toLocaleString()}</span>
            </button>,
          ];
        })}
      </div>
      <p className={styles.railFoot}>
        <InfoIcon />A session lands in the project of the folder its agent ran in.
      </p>
    </nav>
  );
}

function Swatch({ kind }: { kind: RailEntry["swatch"] }) {
  if (kind === "all") return <span className={styles.allSwatch} aria-hidden="true" />;
  return (
    <span className={styles.swatch} aria-hidden="true">
      <PlanetSwatch ramp={kind} size={14} />
    </span>
  );
}
