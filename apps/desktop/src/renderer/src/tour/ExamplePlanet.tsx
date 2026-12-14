// The Example planet: while the space has no project yet, the tour (and first-run's welcome) shows
// what a project looks like with a planet that isn't real. It is flat DOM over the canvas, never
// saved and never sent anywhere: no call to the back end makes it, and it goes when its parent
// unmounts it. It sits on an orbit round the sun, placed from where the sun is drawn
// (screen-rects.ts), and writes its own disc there as "example", so a Spotlight can cut it out
// with `{ kind: "example" }`. It holds still: the motion rules give the scene's orbits to the
// scene. Without the sun on screen (no WebGL) it doesn't show.
//
// Use: render it under the Spotlight on the same layer, e.g.
//   <div className={layer}>{noPlanets && <ExamplePlanet />}<Spotlight target={{ kind: "example" }} /></div>
import { useEffect, useRef } from "react";
import {
  deleteBodyRect,
  EXAMPLE,
  getBodyRect,
  notify,
  SUN,
  setBodyRect,
} from "../space/screen-rects";
import styles from "./ExamplePlanet.module.css";
import { TOUR_COPY } from "./tour-copy";

/** The Example's radius on screen, in pixels. */
const RADIUS = 12;
/** The orbit's tilt: how much shorter it is than wide (the camera's 24 degrees above the plane). */
const TILT = 0.42;
/** Where on its orbit it sits: a little in front of the sun and to the right, in radians. */
const ANGLE = 0.55;
/** Keeps it clear of the window's edges and the title bar. */
const EDGE = 24;
const TOP = 64;

/** Its moons: a few dots on two rings, by angle (radians) and ring (0 inner, 1 outer). */
const MOONS = [
  { a: 0.3, ring: 0 },
  { a: 2.2, ring: 0 },
  { a: 4.1, ring: 0 },
  { a: 1.2, ring: 1 },
  { a: 3.3, ring: 1 },
  { a: 5.2, ring: 1 },
] as const;

/** Where the Example sits for a sun drawn at `sun`, in a window `width` by `height`. */
export function examplePlace(
  sun: { x: number; y: number; r: number },
  width: number,
  height: number,
): { x: number; y: number; orbit: number } {
  const orbit = Math.max(110, Math.min(sun.r * 4.5, Math.min(width, height) * 0.34));
  const x = sun.x + orbit * Math.cos(ANGLE);
  const y = sun.y + orbit * TILT * Math.sin(ANGLE);
  return {
    x: Math.max(EDGE + RADIUS, Math.min(width - EDGE - RADIUS, x)),
    y: Math.max(TOP + RADIUS, Math.min(height - EDGE - RADIUS * 3, y)),
    orbit,
  };
}

const frame = (cb: () => void): number =>
  typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame(cb)
    : (setTimeout(cb, 16) as unknown as number);
const cancelFrame = (id: number) =>
  typeof window.cancelAnimationFrame === "function"
    ? window.cancelAnimationFrame(id)
    : clearTimeout(id);

/** The Example planet, its orbit and its name. See the file's comment. */
export function ExamplePlanet({ className }: { className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const orbit = useRef<SVGEllipseElement>(null);

  useEffect(() => {
    let id = 0;
    const step = () => {
      const sun = getBodyRect(SUN);
      const el = root.current;
      if (el) {
        if (!sun) {
          el.dataset.hidden = "";
          deleteBodyRect(EXAMPLE);
        } else {
          const at = examplePlace(sun, window.innerWidth, window.innerHeight);
          delete el.dataset.hidden;
          body.current?.style.setProperty("transform", `translate(${at.x}px, ${at.y}px)`);
          const o = orbit.current;
          if (o) {
            o.setAttribute("cx", String(sun.x));
            o.setAttribute("cy", String(sun.y));
            o.setAttribute("rx", String(at.orbit));
            o.setAttribute("ry", String(at.orbit * TILT));
          }
          setBodyRect(EXAMPLE, at.x, at.y, RADIUS);
          notify();
        }
      }
      id = frame(step);
    };
    id = frame(step);
    return () => {
      cancelFrame(id);
      deleteBodyRect(EXAMPLE);
    };
  }, []);

  return (
    <div
      ref={root}
      className={`${styles.example} ${className ?? ""}`}
      data-hidden=""
      data-example-planet=""
      aria-hidden="true"
    >
      <svg className={styles.orbits} focusable="false" aria-hidden="true">
        <ellipse ref={orbit} className={styles.orbit} />
      </svg>
      <div ref={body} className={styles.body}>
        <span className={styles.planet} />
        {MOONS.map((m) => {
          const r = RADIUS + 7 + m.ring * 6;
          return (
            <span
              key={`${m.a}`}
              className={styles.moon}
              data-ring={m.ring}
              style={{
                left: `${Math.cos(m.a) * r}px`,
                top: `${Math.sin(m.a) * r * 0.45}px`,
              }}
            />
          );
        })}
        <span className={styles.name}>{TOUR_COPY.example}</span>
      </div>
    </div>
  );
}
