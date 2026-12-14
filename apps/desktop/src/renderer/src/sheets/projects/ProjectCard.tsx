import type { ProjectRamp } from "@kepler/backend/protocol";
import { useId } from "react";
import { PlanetSwatch } from "../PlanetSwatch";
import { memoriesLabel, sessionsLabel } from "../projects-model";
import { ago, orbitStop, planetSize, STRIP_DAYS } from "./activity";
import styles from "./ProjectCard.module.css";

/** What a card shows about one project (or About me). */
export interface CardData {
  name: string;
  description?: string;
  memories: number;
  sessions: number;
  /** An ISO time, or null for a project nobody has touched. */
  lastActivity: string | null;
  /** Memories added per day, oldest first, ending today. */
  series: readonly number[];
}

/** The planet's orbit, as the space draws it: a 1px arc across the top of the card. The planet's
 *  centre sits on the ellipse (centre 50,62; radii 60 and 40, in a box 100 wide and 64 high). */
const orbitY = (stop: number) => 62 - 40 * Math.sqrt(1 - ((stop - 50) / 60) ** 2);

/** Thirty tiny bars, one per day, today at the right. Neutral: a quiet tick for an empty day. */
function Strip({ series, tall }: { series: readonly number[]; tall?: boolean }) {
  const top = tall ? 28 : 20;
  const max = Math.max(1, ...series);
  return (
    <span
      className={styles.strip}
      data-tall={tall ? "" : undefined}
      aria-hidden="true"
      title="Memories added each day, the last 30 days"
    >
      {series.map((n, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the days never reorder
          key={i}
          className={styles.bar}
          data-on={n > 0 ? "" : undefined}
          style={{ height: n > 0 ? 6 + Math.round(((top - 6) * n) / max) : 3 }}
        />
      ))}
    </span>
  );
}

/** "16 memories · 1 session" and when it was last active, in words (the icon-only figures weren't clear). */
function Foot({ id, data }: { id: string; data: CardData }) {
  const added = data.series.reduce((a, b) => a + b, 0);
  return (
    <span className={styles.foot} id={id}>
      <span className={styles.figures}>
        <span>{memoriesLabel(data.memories)}</span>{" "}
        <span className={styles.dot} aria-hidden="true">
          ·
        </span>{" "}
        <span>{sessionsLabel(data.sessions)}</span>
      </span>{" "}
      <span className={styles.when} data-none={data.lastActivity ? undefined : ""}>
        {data.lastActivity ? (
          <>
            <span className={styles.srOnly}>Active </span>
            {ago(data.lastActivity)}
          </>
        ) : (
          "No activity"
        )}
      </span>{" "}
      {/* For a screen reader only: what the strip shows. */}
      <span className={styles.srOnly}>{`${added} added in the last ${STRIP_DAYS} days.`}</span>
    </span>
  );
}

/**
 * One project on the index: its planet on a thin orbit, the name and description, thirty days of
 * activity and the figures. The whole card is one button that opens the project's page; its name
 * is the project's, and the figures are its description.
 */
export function ProjectCard({
  id,
  ramp,
  data,
  onOpen,
}: {
  id: string;
  ramp: ProjectRamp;
  data: CardData;
  onOpen(): void;
}) {
  const base = useId();
  const stop = orbitStop(id);
  return (
    <li className={styles.item}>
      <button
        type="button"
        className={styles.card}
        aria-labelledby={`${base}-name`}
        aria-describedby={`${base}-foot`}
        onClick={onOpen}
      >
        <span className={styles.stage} aria-hidden="true">
          <svg
            className={styles.orbit}
            viewBox="0 0 100 64"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M-10 62A60 40 0 0 1 110 62" />
          </svg>
          <span className={styles.planet} style={{ left: `${stop}%`, top: orbitY(stop) }}>
            <PlanetSwatch ramp={ramp} size={planetSize(data.memories)} />
          </span>
        </span>
        <span className={styles.text}>
          <span className={styles.name} id={`${base}-name`}>
            {data.name}
          </span>
          {data.description ? <span className={styles.description}>{data.description}</span> : null}
        </span>
        <Strip series={data.series} />
        <Foot id={`${base}-foot`} data={data} />
      </button>
    </li>
  );
}

/**
 * About me, the sun: not a project, so it sits on its own, wide. Rings round the sun are the
 * orbits the projects keep. The same figures and strip as a project's card.
 */
export function SunCard({ data, onOpen }: { data: CardData; onOpen(): void }) {
  const base = useId();
  return (
    <button
      type="button"
      className={`${styles.card} ${styles.sun}`}
      aria-labelledby={`${base}-name`}
      aria-describedby={`${base}-foot`}
      onClick={onOpen}
    >
      <span className={styles.sunStage} aria-hidden="true">
        <svg className={styles.rings} viewBox="0 0 200 72" aria-hidden="true" focusable="false">
          <circle className={styles.ring} cx="72" cy="36" r="30" />
          <circle className={styles.ring} cx="72" cy="36" r="52" />
          <circle className={styles.ring} cx="72" cy="36" r="78" />
          <circle className={styles.moon} cx="117" cy="10" r="2" />
        </svg>
        <span className={styles.sunDisc}>
          <PlanetSwatch ramp="sun" size={36} />
        </span>
      </span>
      <span className={styles.sunText}>
        <span className={styles.name} id={`${base}-name`}>
          {data.name}
        </span>
        <Foot id={`${base}-foot`} data={data} />
      </span>
      <span className={styles.sunStrip}>
        <Strip series={data.series} tall />
      </span>
    </button>
  );
}
