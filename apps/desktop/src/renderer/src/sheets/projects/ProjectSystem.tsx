import type { ProjectRamp } from "@kepler/backend/protocol";
import { memo, useId } from "react";
import { starTone } from "../../space/galaxy/stellar";
import { orbitStop, planetSize } from "./activity";
import styles from "./ProjectSystem.module.css";

// One compound path per grain size keeps the dust field cheap. Sharing the same
// deterministic geometry also keeps it still across refreshes and reordering.
function grains(count: number, inner: number, outer: number, spiral = false) {
  let seed = 137 + count;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let path = "";
  for (let i = 0; i < count; i++) {
    const r = inner + (outer - inner) * sample() ** (spiral ? 1.6 : 1);
    const a = spiral
      ? i * Math.PI + r * 0.135 + (sample() + sample() - 1) * 2.4
      : sample() * Math.PI * 2;
    path += `M${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}h.01`;
  }
  return path;
}
const belt = grains(174, 14, 28);
const flecks = grains(38, 16, 30);
const cloud = grains(660, 0, 29, true);
const knots = grains(94, 2, 27, true);
const cells = grains(158, 1, 9.4);

// Share one observer across the list. Pausing keeps the current orbital phase.
let visibility: IntersectionObserver | undefined;
function watchVisibility(element: SVGSVGElement | null) {
  if (!element || typeof IntersectionObserver === "undefined") return;
  visibility ??= new IntersectionObserver((entries) => {
    for (const entry of entries)
      entry.target.toggleAttribute("data-offscreen", !entry.isIntersecting);
  });
  visibility.observe(element);
  return () => visibility?.unobserve(element);
}

/** The colour picker and the orbiting worlds share the same lighting and ramp. */
export function OrbitPaint({ id, ramp }: { id: string; ramp: ProjectRamp }) {
  return (
    <radialGradient id={id} cx=".32" cy=".26" r=".76">
      <stop stopColor={`var(--ramp-${ramp}-light)`} />
      <stop offset=".56" stopColor={`var(--ramp-${ramp}-mid)`} />
      <stop offset="1" stopColor={`var(--ramp-${ramp}-dark)`} />
    </radialGradient>
  );
}

export const ProjectSystem = memo(function ProjectSystem({
  index,
  projectId,
  memories = 0,
  ramp,
}: {
  index: number;
  projectId?: string;
  memories?: number;
  ramp?: ProjectRamp;
}) {
  const id = useId();
  const tone = starTone(index);
  const hot = `var(--galaxy-star-${tone}-light)`;
  const rim = `var(--galaxy-star-${tone}-rim)`;
  const personal = tone === "cloud";
  const tilt = projectId ? orbitStop(projectId) - 47 : -24;
  const dust = ramp ? `var(--ramp-${ramp}-light)` : rim;
  const radius = planetSize(memories) / 4;
  return (
    <svg
      ref={watchVisibility}
      className={styles.system}
      viewBox="0 0 64 56"
      data-star={tone}
      data-orbit={ramp}
      aria-hidden="true"
      focusable="false"
      strokeLinecap="round"
    >
      <defs>
        <radialGradient id={`${id}-light`}>
          <stop stopColor={hot} stopOpacity={personal ? 0.95 : 0.58} />
          <stop offset=".36" stopColor={rim} stopOpacity={personal ? 0.46 : 0.42} />
          <stop
            offset=".61"
            stopColor={ramp ? `var(--ramp-${ramp}-mid)` : rim}
            stopOpacity={ramp ? 0.24 : 0.11}
          />
          <stop offset="1" stopColor={rim} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-core`}>
          <stop stopColor="var(--text)" />
          <stop offset=".48" stopColor={hot} />
          <stop offset=".72" stopColor={hot} />
          <stop offset="1" stopColor={rim} />
        </radialGradient>
        {ramp && <OrbitPaint id={`${id}-planet`} ramp={ramp} />}
      </defs>
      <g transform="translate(32 28)">
        <g transform={`rotate(${tilt})`}>
          <ellipse rx="31" ry={personal ? 16 : 23} fill={`url(#${id}-light)`} />
          <g transform="scale(1 .56)">
            <g className={styles.drift}>
              <path
                d={personal ? cloud : belt}
                stroke={dust}
                opacity={personal ? 0.69 : 0.58}
                strokeWidth=".85"
              />
              <path
                d={personal ? knots : flecks}
                stroke={personal ? hot : dust}
                opacity=".95"
                strokeWidth="1.35"
              />
            </g>
            {!personal && (
              <g fill={ramp ? `url(#${id}-planet)` : rim}>
                <g className={styles.outer} style={{ animationDelay: `-${(index * 7) % 23}s` }}>
                  <ellipse rx="2.8" ry="5" />
                </g>
                <g className={styles.inner} style={{ animationDelay: `-${(index * 3) % 13}s` }}>
                  <ellipse rx="2" ry="3.57" />
                  <ellipse cx="-4" cy="4" rx=".78" ry="1.39" />
                </g>
              </g>
            )}
          </g>
        </g>
        {!personal && (
          <g transform={`scale(${radius / 10})`}>
            <circle r="10" fill={`url(#${id}-core)`} />
            <path
              d={cells}
              stroke={rim}
              opacity=".56"
              strokeWidth="1.15"
              className={styles.surface}
            />
          </g>
        )}
      </g>
    </svg>
  );
});
