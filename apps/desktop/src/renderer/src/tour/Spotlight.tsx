// The spotlight: the whole window dimmed but for one rounded cut-out, ringed in a thin line, over
// what is being explained. The tour uses it for each stop; first-run's welcome can use it too.
//
// The cut-out follows its target on every animation frame (the planets go round), with an
// exponential approach (about 85 ms), so moving to another target glides and can be interrupted.
// With reduced motion it snaps; only the veil's fade-in stays. When the target can't be found
// (no WebGL, an element not on screen) there is no cut-out: the dim covers everything, and
// `onFrame` gets null so a popover can centre itself.
//
// It draws nothing on its own layer: the parent places it (position: fixed, the full window) and
// gives it a z-index, so it can sit on the tour's layer or on setup's. It takes no pointer input.
import { useEffect, useRef } from "react";
import { useReducedMotion } from "../space/motion";
import { EXAMPLE, getBodyRect, SUN, systemReach } from "../space/screen-rects";
import styles from "./Spotlight.module.css";

/** What the spotlight shows. */
export type SpotTarget =
  /** The sun (About me), from the space's screen rects. */
  | { kind: "sun" }
  /** One planet with room for its moons, by project id. */
  | { kind: "planet"; id: string }
  /** The Example planet (ExamplePlanet.tsx), while it is mounted. */
  | { kind: "example" }
  /** Every planet: the bounding box of the whole system's planets. */
  | { kind: "planets" }
  /**
   * An element of the window: `el`, or the first of `selector` (a selector or a list tried in
   * order) that is on screen with a size. `radius`: the cut-out's corner radius (default 12).
   */
  | {
      kind: "element";
      el?: Element | null;
      selector?: string | readonly string[];
      radius?: number;
    };

/** The cut-out, in window CSS pixels. `rx` is clamped to half the smaller side when drawn. */
export interface SpotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
}

export interface SpotlightProps {
  /** What to cut out. null: the dim alone. */
  target: SpotTarget | null;
  /**
   * The space's bodies can be trusted (the space is drawn: the app state's `webgl`). When false,
   * sun, planet and planets targets count as not found. Default true.
   */
  bodies?: boolean;
  /**
   * Called on every frame with the cut-out as drawn this frame (null when there is none) and where
   * it is heading (the target's place now), e.g. to place a popover beside it. Read from a ref: a
   * new function each render is fine.
   */
  onFrame?: (rect: SpotRect | null, goal: SpotRect | null) => void;
  /** For the parent's placement (z-index). */
  className?: string;
}

/** The exponential approach's time constant, in seconds. */
const FOLLOW_S = 0.085;
/** Room around a body or an element, in pixels. */
const SUN_PAD = 12;
const ELEMENT_PAD = 6;

/**
 * Room round a planet's disc for its outer ring of moons (seen on the tilted plane, wider than
 * tall) and its name, which sits under it: enough for a planet with a dozen moons.
 */
const MOON_SIDE = 34;
const MOON_ABOVE = 28;
const MOON_BELOW = 40;

/** A planet's cut-out: its disc, its outer ring of moons and its label. */
function planetSpot(b: { x: number; y: number; r: number }): SpotRect {
  const w = 2 * (b.r + MOON_SIDE);
  const h = 2 * b.r + MOON_ABOVE + MOON_BELOW;
  return { x: b.x - b.r - MOON_SIDE, y: b.y - b.r - MOON_ABOVE, w, h, rx: Math.min(w, h) / 2 };
}

function elementSpot(target: Extract<SpotTarget, { kind: "element" }>): SpotRect | null {
  const selectors =
    target.selector === undefined
      ? []
      : typeof target.selector === "string"
        ? [target.selector]
        : target.selector;
  const candidates: (Element | null | undefined)[] = [
    target.el,
    ...selectors.map((s) => {
      try {
        return document.querySelector(s);
      } catch {
        return null; // a selector this engine can't read
      }
    }),
  ];
  for (const el of candidates) {
    if (!el?.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    return {
      x: r.left - ELEMENT_PAD,
      y: r.top - ELEMENT_PAD,
      w: r.width + 2 * ELEMENT_PAD,
      h: r.height + 2 * ELEMENT_PAD,
      rx: target.radius ?? 12,
    };
  }
  return null;
}

/** Where the target is now, or null when it can't be found. */
export function spotFor(target: SpotTarget | null, bodies = true): SpotRect | null {
  if (!target) return null;
  switch (target.kind) {
    case "sun": {
      const s = bodies ? getBodyRect(SUN) : null;
      if (!s) return null;
      const r = s.r + SUN_PAD;
      return { x: s.x - r, y: s.y - r, w: 2 * r, h: 2 * r, rx: r };
    }
    case "planet": {
      const p = bodies ? getBodyRect(target.id) : null;
      return p ? planetSpot(p) : null;
    }
    case "example": {
      const p = getBodyRect(EXAMPLE);
      return p ? planetSpot(p) : null;
    }
    case "planets": {
      // The whole system round the sun, as wide as the farthest orbit reaches and as tall as the
      // tilted plane shows it. The reach is the farthest each planet has been seen (screen-rects),
      // so the cut-out holds still while the planets go round instead of breathing with them.
      const sun = bodies ? getBodyRect(SUN) : null;
      const reach = bodies ? systemReach() : null;
      if (!sun || reach === null) return null;
      const halfW = reach + 28;
      const halfH = Math.max(reach * 0.42 + 40, sun.r + 28);
      return { x: sun.x - halfW, y: sun.y - halfH, w: 2 * halfW, h: 2 * halfH, rx: halfH };
    }
    case "element":
      return elementSpot(target);
  }
}

/** The outer rectangle and the rounded hole, as one even-odd path. */
function veilPath(width: number, height: number, s: SpotRect | null): string {
  const outer = `M0 0H${width}V${height}H0Z`;
  if (!s) return outer;
  const r = Math.max(0, Math.min(s.rx, s.w / 2, s.h / 2));
  const { x, y, w, h } = s;
  return (
    `${outer}M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}` +
    `V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}` +
    `A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  );
}

const frame = (cb: (t: number) => void): number =>
  typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame(cb)
    : (setTimeout(() => cb(performance.now()), 16) as unknown as number);
const cancelFrame = (id: number) =>
  typeof window.cancelAnimationFrame === "function"
    ? window.cancelAnimationFrame(id)
    : clearTimeout(id);

/** The dim over the window with its cut-out. See the file's comment for what it does. */
export function Spotlight({ target, bodies = true, onFrame, className }: SpotlightProps) {
  const reduced = useReducedMotion();
  const dim = useRef<SVGPathElement>(null);
  const ring = useRef<SVGRectElement>(null);
  // Read in the frame loop, so the loop isn't restarted on every render.
  const live = useRef({ target, bodies, onFrame, reduced });
  live.current = { target, bodies, onFrame, reduced };

  useEffect(() => {
    let id = 0;
    let cur: SpotRect | null = null;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const { target: t, bodies: b, onFrame: report, reduced: snap } = live.current;
      const goal = spotFor(t, b);
      if (!goal) cur = null;
      else if (!cur || snap) cur = { ...goal };
      else {
        const k = 1 - Math.exp(-dt / FOLLOW_S);
        cur.x += (goal.x - cur.x) * k;
        cur.y += (goal.y - cur.y) * k;
        cur.w += (goal.w - cur.w) * k;
        cur.h += (goal.h - cur.h) * k;
        cur.rx += (goal.rx - cur.rx) * k;
      }
      const width = window.innerWidth;
      const height = window.innerHeight;
      dim.current?.setAttribute("d", veilPath(width, height, cur));
      const r = ring.current;
      if (r) {
        if (cur) {
          r.setAttribute("x", String(cur.x));
          r.setAttribute("y", String(cur.y));
          r.setAttribute("width", String(cur.w));
          r.setAttribute("height", String(cur.h));
          const rx = String(Math.max(0, Math.min(cur.rx, cur.w / 2, cur.h / 2)));
          r.setAttribute("rx", rx);
          r.setAttribute("ry", rx);
          r.removeAttribute("visibility");
        } else r.setAttribute("visibility", "hidden");
      }
      report?.(cur, goal);
      id = frame(step);
    };
    id = frame(step);
    return () => cancelFrame(id);
  }, []);

  return (
    <svg
      className={`${styles.veil} ${className ?? ""}`}
      aria-hidden="true"
      focusable="false"
      data-spotlight=""
    >
      <path ref={dim} className={styles.dim} fillRule="evenodd" d="M0 0Z" />
      <rect ref={ring} className={styles.ring} visibility="hidden" />
    </svg>
  );
}
