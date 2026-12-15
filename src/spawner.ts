import { CONFIG, SHAPE_POOL, SPEED_MODES } from './config';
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
  /** Open diagonals relative to the wall's base slot (0..3). Shared by every
   *  wall of a pattern, so a player can follow any of the openings. */
  offsets: number[];
  /** First wall of a pattern (follows the rest pause, not `step.spacing`). */
  first: boolean;
  /** From a forced-movement pattern: exact shift, timed to the slide. */
  forced: boolean;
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

/**
 * Openings only ever sit on the four diagonals of the field (45, 135, 225,
 * 315 degrees, spinning with it). A "slot" is one of those: 0..3.
 */
const QUARTER = Math.PI / 2;
const DIAGONAL0 = Math.PI / 4;
const SLOTS = 4;
const mod4 = (n: number) => ((n % SLOTS) + SLOTS) % SLOTS;

/** Nearest diagonal slot to an angle. */
const slotNear = (angle: number) => mod4(Math.round((normalizeAngle(angle) - DIAGONAL0) / QUARTER));

/** Gaps of width `span` centered on slots `base + rel` for each `rel`. */
const slotGaps = (base: number, rel: readonly number[], span: number): Gap[] =>
  rel.map((r) => ({ start: normalizeAngle(DIAGONAL0 + mod4(base + r) * QUARTER - span / 2), span }));

/** Which diagonals open, relative to a base slot, for each opening count.
 *  Two openings are either one full diagonal (opposite) or two neighbors. */
const LAYOUTS: Record<number, number[][]> = {
  1: [[0]],
  2: [[0, 2], [0, 1]],
  3: [[0, 1, 2]],
  4: [[0, 1, 2, 3]],
};

/**
 * Turns pattern intent into concrete walls and guarantees each wall's gap is
 * reachable from the previous one given the player's speed.
 */
export class Spawner {
  private queue: Queued[] = [];
  private timer = 0;
  private anchor = 0; // base diagonal slot of the previous wall
  private last: { gaps: Gap[]; clearTime: number } = { gaps: [], clearTime: 0 };
  private colorIx = 0;
  /** Inward speed fixed at a pattern's first wall and kept for the rest, so
   *  the timing worked out between its walls holds as difficulty ramps. */
  private patternShrink = 0;
  /** Running counts for balance checks: how often fairness had to move a gap. */
  readonly stats = { walls: 0, adjusted: 0, unreachable: 0, forcedMissed: 0 };

  constructor(private rand: () => number = Math.random) {}

  /** Start of a run: the "previous gap" is just the player's start angle. */
  reset(playerAngle: number): void {
    this.queue.length = 0;
    this.timer = 0;
    this.colorIx = 0;
    this.anchor = slotNear(playerAngle);
    this.last = { gaps: [{ start: normalizeAngle(playerAngle), span: 0 }], clearTime: 0 };
  }

  /**
   * Continue after a death: the field has been cleared, so drop any queued
   * pattern and treat the player's current angle as the "previous gap".
   */
  resume(playerAngle: number, elapsed: number): void {
    this.queue.length = 0;
    this.timer = 0;
    this.anchor = slotNear(playerAngle);
    this.last = { gaps: [{ start: normalizeAngle(playerAngle), span: 0 }], clearTime: elapsed };
  }

  update(dt: number, c: SpawnContext): WallSpec[] {
    const out: WallSpec[] = [];
    this.timer -= dt;
    while (this.timer <= 0) {
      if (!this.queue.length) this.refill(c);
      out.push(this.makeWall(this.queue.shift()!, c));
      // Look one wall ahead so the pause before it can be stretched if needed.
      if (!this.queue.length) this.refill(c);
      const next = this.queue[0];
      const interval = spawnInterval(c);
      const wait = (next.first ? CONFIG.patternRest : next.step.spacing) * interval;
      this.timer += Math.max(wait, this.minWait(next, c));
    }
    return out;
  }

  private randomSides(): ShapeSides {
    return SHAPE_POOL[(this.rand() * SHAPE_POOL.length) | 0];
  }

  /** Random opening count from the speed mode's `gapCountWeights`. */
  private randomGapCount(c: SpawnContext): number {
    const w = SPEED_MODES[c.mode.speed].gapCountWeights;
    let r = this.rand() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) {
      r -= w[i];
      if (r < 0) return i + 1;
    }
    return 1;
  }

  /** Which diagonals open (relative slots) for a whole pattern: 1 up to the
   *  speed mode's maximum. Patterns that ask for two gaps always get one full
   *  diagonal. */
  private gapOffsets(patternGaps: 1 | 2, c: SpawnContext): number[] {
    if (patternGaps === 2) return LAYOUTS[2][0];
    const options = LAYOUTS[this.randomGapCount(c)];
    return options[(this.rand() * options.length) | 0];
  }

  private refill(c: SpawnContext): void {
    const pattern = pickPattern(c.difficulty, this.rand);
    const steps = pattern.build(this.rand);
    const forced = pattern.forced === true;
    const offsets = forced ? LAYOUTS[1][0] : this.gapOffsets(steps[0].gapCount, c);
    let sides = this.randomSides();
    let rotation = this.rand() * TAU;
    steps.forEach((step, i) => {
      if (!pattern.sameShape) {
        sides = this.randomSides();
        rotation = this.rand() * TAU;
      }
      this.queue.push({ step, sides, rotation, offsets, first: i === 0, forced });
    });
  }

  private gapSpan(c: SpawnContext): number {
    return lerp(CONFIG.gapSpanBase, CONFIG.gapSpanMin, c.difficulty) * SPEED_MODES[c.mode.speed].gapMul;
  }

  private shrinkSpeed(c: SpawnContext): number {
    return lerp(CONFIG.shrinkBase, CONFIG.shrinkMax, c.difficulty) * SPEED_MODES[c.mode.speed].shrinkMul;
  }

  /** Share of the dot's top speed a move may demand. Forced-movement walls
   *  (after a pattern's first) use the tighter `forcedReachMargin`. */
  private static margin(q: Queued): number {
    return q.forced && q.step.shift !== null ? CONFIG.forcedReachMargin : CONFIG.reachMargin;
  }

  /** Inner (edge-midpoint) radius factor: polygons reach the ring early by this. */
  private static earlyFactor(sides: ShapeSides): number {
    return sides >= 3 ? 1 / Math.cos(Math.PI / sides) : 1;
  }

  /**
   * Shortest pause before `next` that still lets the player reach one of its
   * gaps from anywhere in the last wall's gaps, wherever the fairness pass
   * then rotates it. Matters when the opening count changes (e.g. two
   * openings -> one): a player in the "other" opening needs time to cross
   * over. Zero when the normal pause is enough (same layout, or one gap).
   *
   * For a forced-movement wall only its exact intended diagonal counts, so
   * this is the pause that makes that one move just possible.
   */
  private minWait(next: Queued, c: SpawnContext): number {
    const speed = SPEED_MODES[c.mode.speed];
    const span = this.gapSpan(c);
    const inset = CONFIG.playerDotRadius / c.orbit;
    const exact = next.forced && next.step.shift !== null;
    const bases = exact ? [mod4(this.anchor + next.step.shift!)] : [0, 1, 2, 3];
    let need = Infinity;
    for (const base of bases) {
      need = Math.min(need, maxTravel(this.last.gaps, slotGaps(base, next.offsets, span), inset));
    }
    if (need <= 0) return 0;
    const slideTime = (need * CONFIG.minWaitSlack) / (CONFIG.playerSpeed * speed.playerSpeedMul * Spawner.margin(next));
    // Spawned after `wait`, the next wall arrives at
    // elapsed + wait + (spawnR - (orbit + band) * k) / shrink; that must be
    // at least `slideTime` after the last wall clears the ring.
    const shrink = next.first ? this.shrinkSpeed(c) : this.patternShrink;
    const travelIn = (c.spawnR - (c.orbit + HALF_BAND) * Spawner.earlyFactor(next.sides)) / shrink;
    return Math.max(0, this.last.clearTime + slideTime - c.elapsed - travelIn);
  }

  private makeWall(q: Queued, c: SpawnContext): WallSpec {
    const speed = SPEED_MODES[c.mode.speed];
    const span = this.gapSpan(c);
    if (q.first) this.patternShrink = this.shrinkSpeed(c);
    const shrink = this.patternShrink;

    // Desired base diagonal from the pattern (shift is in quarter turns).
    const intended = q.step.shift === null ? (this.rand() * SLOTS) | 0 : this.anchor + q.step.shift;

    // Conservative timing at the player's ring. A polygon's edge reaches the
    // ring first along its edge midpoints (R * cos(PI/n)), so it arrives
    // early by 1/cos(PI/n); it finishes passing last at its vertices.
    const k = Spawner.earlyFactor(q.sides);
    const arrive = c.elapsed + (c.spawnR - (c.orbit + HALF_BAND) * k) / shrink;
    const clear = c.elapsed + (c.spawnR - (c.orbit - HALF_BAND)) / shrink;

    const window = Math.max(0, arrive - this.last.clearTime);
    const reach = window * CONFIG.playerSpeed * speed.playerSpeedMul * Spawner.margin(q);
    const base = this.makeReachable(intended, q.offsets, span, reach, c.orbit);
    if (q.forced && q.step.shift !== null && base !== mod4(intended)) this.stats.forcedMissed++;
    const gaps = slotGaps(base, q.offsets, span);

    this.anchor = base;
    this.last = { gaps, clearTime: Math.max(clear, this.last.clearTime) };

    const color = c.palette[this.colorIx++ % c.palette.length];
    return { sides: q.sides, rotation: q.rotation, gaps, shrink, color };
  }

  /**
   * Turn the opening layout by the fewest quarter turns (0, then 1 either way,
   * then 2) that makes it reachable from the previous wall's gaps. Returns the
   * chosen base slot. Openings therefore always stay on the diagonals.
   */
  private makeReachable(intended: number, rel: readonly number[], span: number, reach: number, orbit: number): number {
    const inset = CONFIG.playerDotRadius / orbit;
    const prev = this.last.gaps;
    this.stats.walls++;
    const s = this.rand() < 0.5 ? 1 : -1;
    let best = mod4(intended);
    let bestCost = Infinity;
    for (const turn of [0, s, -s, 2]) {
      const base = mod4(intended + turn);
      const cost = maxTravel(prev, slotGaps(base, rel, span), inset);
      if (cost <= reach) {
        if (turn !== 0) this.stats.adjusted++;
        return base;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = base;
      }
    }
    this.stats.adjusted++;
    this.stats.unreachable++;
    return best; // nothing fully reachable: closest option
  }
}
