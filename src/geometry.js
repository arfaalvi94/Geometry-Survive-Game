export const TAU = Math.PI * 2;
export function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}
export function lerp(a, b, t) {
    return a + (b - a) * t;
}
/** Wrap an angle into the range [0, TAU). */
export function normalizeAngle(a) {
    a %= TAU;
    if (a < 0)
        a += TAU;
    return a;
}
/**
 * True if `angle` lies inside the gap arc that starts at `gapStart`
 * and spans `gapSpan` radians (measured clockwise, matching canvas angles).
 */
export function angleInGap(angle, gapStart, gapSpan) {
    return normalizeAngle(angle - gapStart) < gapSpan;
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
export function polygonEdgeRadius(sides, R, rotation, theta) {
    if (sides < 3)
        return R;
    const sector = TAU / sides;
    const half = sector / 2;
    let a = (theta - rotation) % sector;
    if (a < 0)
        a += sector;
    // apothem / cos(offset-from-edge-normal)
    return (R * Math.cos(half)) / Math.cos(a - half);
}
