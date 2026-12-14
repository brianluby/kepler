import { type CSSProperties, useId } from "react";
import styles from "./Marks.module.css";

import { starTone } from "./stellar";

const planets = ["ocean", "sand", "clay", "slate", "ochre", "ash"];
export function StarMark({ index, large = false }: { index: number; large?: boolean }) {
  const tone = starTone(index);
  return (
    <i
      aria-hidden="true"
      className={index === 3 ? styles.cloud : styles.star}
      data-large={large ? "" : undefined}
      style={
        {
          "--hot": `var(--galaxy-star-${tone}-light)`,
          "--rim": `var(--galaxy-star-${tone}-rim)`,
        } as CSSProperties
      }
    />
  );
}
/** Miniatures use the same six surface families and slot order as the galaxy. */
export function WorldMark({ index, count = 0 }: { index: number | null; count?: number }) {
  const id = useId();
  if (index === null)
    return (
      <svg className={styles.world} viewBox="0 0 36 36" aria-hidden="true">
        <g transform="rotate(-26 18 18)" fill="none" strokeLinecap="round">
          <ellipse
            cx="18"
            cy="18"
            rx="15"
            ry="7"
            stroke="var(--galaxy-stone)"
            strokeDasharray="1 3"
            strokeWidth="1.8"
          />
          <ellipse
            cx="18"
            cy="18"
            rx="11"
            ry="4.5"
            stroke="var(--galaxy-pearl)"
            strokeDasharray=".4 2.8"
          />
        </g>
      </svg>
    );
  const kind = index % planets.length;
  const paint = `--galaxy-surface-${planets[kind]}`;
  return (
    <svg className={styles.world} viewBox="0 0 36 36" aria-hidden="true">
      <defs>
        <radialGradient id={id} cx=".28" cy=".24" r=".78">
          <stop stopColor={`var(${paint}-light)`} />
          <stop offset=".48" stopColor={`var(${paint}-mid)`} />
          <stop offset=".88" stopColor={`var(${paint}-dark)`} />
          <stop offset="1" stopColor="var(--galaxy-void)" />
        </radialGradient>
        <clipPath id={`${id}-disc`}>
          <circle cx="18" cy="18" r="11.5" />
        </clipPath>
      </defs>
      <circle
        cx="18"
        cy="18"
        r="11.5"
        fill={`url(#${id})`}
        stroke={`var(${paint}-light)`}
        strokeOpacity=".3"
        strokeWidth=".7"
      />
      <g
        clipPath={`url(#${id}-disc)`}
        transform={`rotate(${kind * 26 - 38} 18 18)`}
        fill={`var(${paint}-light)`}
      >
        {kind % 3 === 1 ? (
          <path
            opacity=".28"
            d="M4 10Q15 16 32 10V13Q17 19 4 13ZM4 16Q17 22 32 16V17Q20 24 4 18ZM4 20Q17 25 32 20V23Q20 28 4 23Z"
          />
        ) : kind % 3 === 0 ? (
          <path
            opacity=".36"
            d="M4 5H17L21 11L16 14L16 18L12 17L11 21L5 19ZM19 21L23 15L30 18L29 25L23 27L23 23Z"
          />
        ) : (
          <g opacity=".32" fill={`var(${paint}-dark)`}>
            <circle cx="12" cy="14" r="3" />
            <circle cx="19" cy="20" r="2" />
            <circle cx="12" cy="22" r="1.5" />
            <circle cx="21" cy="10" r="1.5" />
          </g>
        )}
      </g>
      <g transform={`rotate(${index * 137} 18 18)`} fill="var(--galaxy-pearl)">
        {count > 0 && <circle cx="18" cy="3" r="1.65" />}
        {count > 1 && <circle cx="30" cy="26" r="1.35" />}
        {count > 2 && <circle cx="4" cy="24" r="1.2" />}
      </g>
    </svg>
  );
}
