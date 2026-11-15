import { CONFIG } from './config';
import type { ShapeSides } from './config';
import { TAU, polygonEdgeRadius, angleInGap, normalizeAngle } from './geometry';
import type { Gap } from './geometry';

/** What happened between this wall and the player during one simulation step. */
export type WallEvent = 'hit' | 'near' | null;

/**
 * A single shape (circle / triangle / square / pentagon / hexagon) that spawns
 * at the edge and shrinks toward the center, with one or more angular gaps.
 */
export class Obstacle {
  radius: number;
  /** Radius one step ago; collision tests the whole swept band between the two. */
  prevRadius: number;
  /** Set once the wall has fully crossed the player's ring. */
  passed = false;

  constructor(
    public sides: ShapeSides,
    public rotation: number,
    public gaps: Gap[],
    public shrink: number, // px/s
    public color: string,
    spawnRadius: number,
  ) {
    this.radius = spawnRadius;
    this.prevRadius = spawnRadius;
  }

  get dead(): boolean {
    return this.radius <= 0;
  }

  update(dt: number): void {
    this.prevRadius = this.radius;
    this.radius -= this.shrink * dt;
  }

  inGap(angle: number): boolean {
    for (const g of this.gaps) if (angleInGap(angle, g.start, g.span)) return true;
    return false;
  }

  /** Angular distance from `angle` (inside a gap) to that gap's nearest edge. */
  private edgeMargin(angle: number): number {
    let best = Infinity;
    for (const g of this.gaps) {
      const d = normalizeAngle(angle - g.start);
      if (d < g.span) best = Math.min(best, d, g.span - d);
    }
    return best;
  }

  /**
   * Swept collision. The wall's edge at the player's angle moved from
   * `edgePrev` to `edgeNow` this step; the player is hit if that whole swept
   * interval overlaps the player's band at all (so fast walls cannot tunnel
   * through), unless the player sits inside a gap.
   *
   * Also reports a near miss the moment the wall finishes crossing the ring
   * while the dot was within `nearMissPx` of a gap edge.
   */
  step(playerAngle: number, playerOrbit: number): WallEvent {
    const edgeNow = polygonEdgeRadius(this.sides, this.radius, this.rotation, playerAngle);
    const edgePrev = polygonEdgeRadius(this.sides, this.prevRadius, this.rotation, playerAngle);
    const halfBand = CONFIG.wallThickness / 2 + CONFIG.playerDotRadius;

    const overlaps = edgeNow <= playerOrbit + halfBand && edgePrev >= playerOrbit - halfBand;
    const safe = this.inGap(playerAngle);
    if (overlaps && !safe) return 'hit';

    if (!this.passed && edgeNow < playerOrbit - halfBand) {
      this.passed = true;
      // Pixel clearance between the dot's edge and the gap edge (screen-size independent).
      const clearance = this.edgeMargin(playerAngle) * playerOrbit - CONFIG.playerDotRadius;
      if (safe && clearance < CONFIG.nearMissPx) return 'near';
    }
    return null;
  }

  /** Draw in field space. Points sit exactly on the true perimeter, so polygon
   *  edges render straight; gap arcs are simply skipped. */
  draw(ctx: CanvasRenderingContext2D): void {
    const segs = 180;
    ctx.lineWidth = CONFIG.wallThickness;
    ctx.strokeStyle = this.color;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    let drawing = false;
    for (let i = 0; i <= segs; i++) {
      const theta = (i / segs) * TAU;
      if (this.inGap(theta)) {
        drawing = false;
        continue;
      }
      const r = polygonEdgeRadius(this.sides, this.radius, this.rotation, theta);
      const x = Math.cos(theta) * r;
      const y = Math.sin(theta) * r;
      if (!drawing) {
        ctx.moveTo(x, y);
        drawing = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
}
