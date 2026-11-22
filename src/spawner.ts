import { CONFIG, SHAPE_POOLS, SPEED_MODES } from './config';
import type { Mode, ShapeSides } from './config';
import { TAU, lerp, distToGaps, normalizeAngle } from './geometry';
import type { Gap } from './geometry';
import { pickPattern } from './patterns';
import type { WallStep } from './patterns';

/** Everything the spawner needs to know about the run, passed in each step. */
export interface SpawnContext {
  elapsed: number;
  difficulty: number; // 0..1
  mode: Mode;
  orbit: number; // player ring radius, px
  spawnR: number; // radius walls start at, px
  palette: readonly string[]; // wall colors for the current tier
}

export interface WallSpec {
  sides: ShapeSides;
  rotation: number;
  gaps: Gap[];
  shrink: number;
  color: string;
}

interface Queued {
  step: WallStep;
  sides: ShapeSides;
  rotation: number;
}

/** Half-thickness of the band in which a wall touches the player. */
const HALF_BAND = CONFIG.wallThickness / 2 + CONFIG.playerDotRadius;

export function spawnInterval(c: Pick<SpawnContext, 'difficulty' | 'mode'>): number {
  return lerp(CONFIG.spawnIntervalBase, CONFIG.spawnIntervalMin, c.difficulty) * SPEED_MODES[c.mode.speed].spawnMul;
}

/**
 * Worst-case slide (radians) a player needs to get from anywhere inside the
 * previous wall's gaps into one of the next wall's gaps, with the dot fully
 * inside (`inset` radians from either edge).
 */
export function maxTravel(prev: readonly Gap[], next: readonly Gap[], inset: number): number {
  const target = next.map((g) =>
    g.span > 2 * inset ? { start: g.start + inset, span: g.span - 2 * inset } : { start: g.start + g.span / 2, span: 1e-6 },
  );
  const samples = 16;
  let worst = 0;
  for (const g of prev) {
    for (let i = 0; i <= samples; i++) {
      const p = g.start + (g.span * i) / samples;
      worst = Math.max(worst, distToGaps(p, target));
    }
  }
  return worst;
}

const rotateGaps = (gaps: readonly Gap[], delta: number): Gap[] =>
  gaps.map((g) => ({ start: normalizeAngle(g.start + delta), span: g.span }));

/**
 * Turns pattern intent into concrete walls and guarantees each wall's gap is
 * reachable from the previous one given the player's speed.
 */
export class Spawner {
  private queue: Queued[] = [];
  private timer = 0;
  private anchor = 0; // center of the previous wall's first gap
  private last: { gaps: Gap[]; clearTime: number } = { gaps: [], clearTime: 0 };
  private colorIx = 0;
  /** Running counts for balance checks: how often fairness had to move a gap. */
  readonly stats = { walls: 0, adjusted: 0, unreachable: 0 };

  constructor(private rand: () => number = Math.random) {}

  /** Start of a run: the "previous gap" is just the player's start angle. */
  reset(playerAngle: number): void {
    this.queue.length = 0;
    this.timer = 0;
    this.colorIx = 0;
    this.anchor = playerAngle;
    this.last = { gaps: [{ start: normalizeAngle(playerAngle), span: 0 }], clearTime: 0 };
  }

  /**
   * Continue after a death: the field has been cleared, so drop any queued
   * pattern and treat the player's current angle as the "previous gap".
   */
  resume(playerAngle: number, elapsed: number): void {
    this.queue.length = 0;
    this.timer = 0;
    this.anchor = playerAngle;
    this.last = { gaps: [{ start: normalizeAngle(playerAngle), span: 0 }], clearTime: elapsed };
  }

  update(dt: number, c: SpawnContext): WallSpec[] {
    const out: WallSpec[] = [];
    this.timer -= dt;
    while (this.timer <= 0) {
      if (!this.queue.length) this.refill(c);
      out.push(this.makeWall(this.queue.shift()!, c));
      const interval = spawnInterval(c);
      const next = this.queue[0];
      this.timer += next ? next.step.spacing * interval : CONFIG.patternRest * interval;
    }
    return out;
  }

  private randomSides(c: SpawnContext): ShapeSides {
    const pool = SHAPE_POOLS[c.mode.shapes];
    return pool[(this.rand() * pool.length) | 0];
  }

  private refill(c: SpawnContext): void {
    const pattern = pickPattern(c.difficulty, this.rand);
    let sides = this.randomSides(c);
    let rotation = this.rand() * TAU;
    for (const step of pattern.build(this.rand)) {
      if (!pattern.sameShape) {
        sides = this.randomSides(c);
        rotation = this.rand() * TAU;
      }
      this.queue.push({ step, sides, rotation });
    }
  }

  private makeWall(q: Queued, c: SpawnContext): WallSpec {
    const speed = SPEED_MODES[c.mode.speed];
    const span = lerp(CONFIG.gapSpanBase, CONFIG.gapSpanMin, c.difficulty) * speed.gapMul;
    const shrink = lerp(CONFIG.shrinkBase, CONFIG.shrinkMax, c.difficulty) * speed.shrinkMul;

    // Desired gaps from the pattern.
    const center = q.step.shift === null ? this.rand() * TAU : this.anchor + q.step.shift;
    let gaps: Gap[] = [];
    for (let i = 0; i < q.step.gapCount; i++) {
      const ci = center + (i * TAU) / q.step.gapCount;
      gaps.push({ start: normalizeAngle(ci - span / 2), span });
    }

    // Conservative timing at the player's ring. A polygon's edge reaches the
    // ring first along its edge midpoints (R * cos(PI/n)), so it arrives
    // early by 1/cos(PI/n); it finishes passing last at its vertices.
    const k = q.sides >= 3 ? 1 / Math.cos(Math.PI / q.sides) : 1;
    const arrive = c.elapsed + (c.spawnR - (c.orbit + HALF_BAND) * k) / shrink;
    const clear = c.elapsed + (c.spawnR - (c.orbit - HALF_BAND)) / shrink;

    const window = Math.max(0, arrive - this.last.clearTime);
    const reach = window * CONFIG.playerSpeed * speed.playerSpeedMul * CONFIG.reachMargin;
    gaps = this.makeReachable(this.last.gaps, gaps, reach, c.orbit);

    this.anchor = gaps[0].start + gaps[0].span / 2;
    this.last = { gaps, clearTime: Math.max(clear, this.last.clearTime) };

    const color = c.palette[this.colorIx++ % c.palette.length];
    return { sides: q.sides, rotation: q.rotation, gaps, shrink, color };
  }

  /** Rotate `next` by the smallest amount that makes it reachable from `prev`. */
  private makeReachable(prev: Gap[], next: Gap[], reach: number, orbit: number): Gap[] {
    const inset = CONFIG.playerDotRadius / orbit;
    this.stats.walls++;
    let best = next;
    let bestCost = maxTravel(prev, next, inset);
    if (bestCost <= reach) return next;
    this.stats.adjusted++;
    const stepRad = Math.PI / 180;
    for (let i = 1; i <= 180; i++) {
      for (const s of [1, -1]) {
        const cand = rotateGaps(next, s * i * stepRad);
        const cost = maxTravel(prev, cand, inset);
        if (cost <= reach) return cand;
        if (cost < bestCost) {
          bestCost = cost;
          best = cand;
        }
      }
    }
    this.stats.unreachable++;
    return best; // nothing fully reachable (walls overlapping): closest option
  }
}
