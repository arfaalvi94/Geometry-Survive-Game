export const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Wrap an angle into the range [0, TAU). */
export function normalizeAngle(a: number): number {
  a %= TAU;
  if (a < 0) a += TAU;
  return a;
}

/**
 * True if `angle` lies inside the gap arc that starts at `gapStart`
 * and spans `gapSpan` radians (measured clockwise, matching canvas angles).
 */
export function angleInGap(angle: number, gapStart: number, gapSpan: number): boolean {
  return normalizeAngle(angle - gapStart) < gapSpan;
}

/** An opening in a wall: an arc starting at `start` spanning `span` radians clockwise. */
export interface Gap {
  start: number;
  span: number;
}

/** Shortest angular distance from `angle` to any point of the arc (0 if inside it). */
export function distToArc(angle: number, start: number, span: number): number {
  const d = normalizeAngle(angle - start);
  if (d < span) return 0;
  return Math.min(d - span, TAU - d);
}

/** Shortest angular distance from `angle` to any gap in the list (0 if inside one). */
export function distToGaps(angle: number, gaps: readonly Gap[]): number {
  let best = Infinity;
  for (const g of gaps) best = Math.min(best, distToArc(angle, g.start, g.span));
  return best;
}

/** Linear blend of two `#rrggbb` colors. */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => {
    const ca = (pa >> shift) & 255;
    const cb = (pb >> shift) & 255;
    return Math.round(ca + (cb - ca) * t);
  };
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/**
 * Distance from the center to the perimeter of a regular polygon, measured
 * along direction `theta`.
 *
 *  - `sides` < 3 is treated as a circle, so the radius is constant (`R`).
 *  - `R` is the circumradius (center-to-vertex distance).
 *  - `rotation` rotates the whole shape.
 *
 * This is the single source of truth shared by rendering and collision, so a
 * square really does collide like a square (corners reach further than edges).
 */
export function polygonEdgeRadius(sides: number, R: number, rotation: number, theta: number): number {
  if (sides < 3) return R;
  const sector = TAU / sides;
  const half = sector / 2;
  let a = (theta - rotation) % sector;
  if (a < 0) a += sector;
  // apothem / cos(offset-from-edge-normal)
  return (R * Math.cos(half)) / Math.cos(a - half);
}
