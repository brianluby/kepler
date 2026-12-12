// Where the space's bodies are on the screen, for what points at them from outside the canvas (the
// tour's spotlight, the Example planet). The labels' projector (LabelDriver.tsx) writes the sun's
// and each planet's drawn disc here on every frame it draws: centre and radius in window CSS
// pixels, the overview boost included. Nothing is allocated per frame: each body's record is
// reused. Frames stop when the space is still (reduced motion, a still camera), so a reader gets
// the last place drawn, which is where the body still is.
//
// Readers poll in their own animation frame (getBodyRect); `subscribe` hears each batch of writes,
// for a reader that only wants to know something moved.

/** A body's disc on the screen, in window CSS pixels. */
export interface BodyRect {
  x: number;
  y: number;
  r: number;
}

/** The sun's id here; a planet's is its project id. The Example planet writes "example". */
export const SUN = "sun";
export const EXAMPLE = "example";

const rects = new Map<string, BodyRect>();
/** The planets written in the last batch, in scene order. */
let planets: string[] = [];
/**
 * How far each planet (its disc's outer edge) has been seen from the sun's centre, in window
 * pixels: the farthest point of its orbit as drawn so far. Measured on each batch of writes, and
 * started again whenever the sun itself moves on the screen (a camera glide, a zoom, a resize), so
 * it only ever describes the view as it is now.
 */
const reaches = new Map<string, number>();
const reachSun = { x: 0, y: 0, r: 0 };
const listeners = new Set<() => void>();

/** Writes one body's disc (reusing its record). */
export function setBodyRect(id: string, x: number, y: number, r: number): void {
  const rect = rects.get(id);
  if (rect) {
    rect.x = x;
    rect.y = y;
    rect.r = r;
  } else rects.set(id, { x, y, r });
}

/** Forgets one body (a planet gone from the scene, the Example planet put away). */
export function deleteBodyRect(id: string): void {
  if (rects.delete(id)) notify();
}

/** The projector says which planets the scene has, in order. Others are forgotten. */
export function setPlanetIds(ids: readonly string[]): void {
  if (ids.length === planets.length && ids.every((id, i) => planets[i] === id)) return;
  for (const id of planets) {
    if (ids.includes(id)) continue;
    rects.delete(id);
    reaches.delete(id);
  }
  planets = [...ids];
}

/**
 * The whole system's reach from the sun's centre, in window pixels: the farthest any drawn planet
 * has been seen from it since the view last changed, so it holds steady while the planets go
 * round. Null when the sun or no planet has been drawn and measured.
 */
export function systemReach(): number | null {
  if (!rects.get("sun")) return null;
  let reach = 0;
  for (const id of planets) reach = Math.max(reach, reaches.get(id) ?? 0);
  return reach > 0 ? reach : null;
}

/** Each planet's farthest distance from the sun, from the batch just written (see `reaches`). */
function measureReaches(): void {
  const sun = rects.get("sun");
  if (!sun) return;
  if (
    Math.abs(sun.x - reachSun.x) > 1 ||
    Math.abs(sun.y - reachSun.y) > 1 ||
    Math.abs(sun.r - reachSun.r) > 1
  ) {
    reaches.clear();
    reachSun.x = sun.x;
    reachSun.y = sun.y;
    reachSun.r = sun.r;
  }
  for (const id of planets) {
    const p = rects.get(id);
    if (!p) continue;
    const now = Math.hypot(p.x - sun.x, p.y - sun.y) + p.r;
    if (now > (reaches.get(id) ?? 0)) reaches.set(id, now);
  }
}

/** The sun's or a planet's disc (or the Example's), or null when it hasn't been drawn. */
export function getBodyRect(id: string): BodyRect | null {
  return rects.get(id) ?? null;
}

/** The scene's planets that have been drawn, in scene order (not the Example). */
export function planetRects(): BodyRect[] {
  const out: BodyRect[] = [];
  for (const id of planets) {
    const rect = rects.get(id);
    if (rect) out.push(rect);
  }
  return out;
}

/**
 * The planet that reads most clearly right now: the drawn one whose disc sits farthest from the
 * sun's edge (the innermost often passes behind or in front of the sun). Null when none is drawn.
 */
export function clearestPlanetId(): string | null {
  const sun = rects.get("sun");
  let best: string | null = null;
  let bestGap = Number.NEGATIVE_INFINITY;
  for (const id of planets) {
    const p = rects.get(id);
    if (!p) continue;
    const gap = sun ? Math.hypot(p.x - sun.x, p.y - sun.y) - p.r - sun.r : 0;
    if (gap > bestGap) {
      bestGap = gap;
      best = id;
    }
  }
  return best;
}

/** The first planet in scene order, or null when the scene has none. */
export function firstPlanetId(): string | null {
  return planets[0] ?? null;
}

/** A batch of writes is done: tells the listeners. */
export function notify(): void {
  measureReaches();
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The space went away (its canvas unmounted): nothing it drew is on the screen any more. */
export function clearSpaceRects(): void {
  for (const id of [...rects.keys()]) if (id !== EXAMPLE) rects.delete(id);
  planets = [];
  reaches.clear();
  reachSun.r = 0;
  notify();
}
