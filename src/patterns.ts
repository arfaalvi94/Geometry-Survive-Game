/**
 * Hand-authored wall patterns. A pattern is a short timed sequence of walls;
 * the spawner plays one, rests, then picks the next by difficulty.
 *
 * Patterns describe *intent* (where the gap should move). The spawner's
 * fairness pass may pull a gap closer if the intended move is not reachable
 * at the current speeds, so patterns can be expressive without being unfair.
 */
export interface WallStep {
  /** Delay before this wall, as a multiple of the current spawn interval
   *  (ignored for a pattern's first wall, which follows the rest pause). */
  spacing: number;
  /** Desired move of the openings from the previous wall, in quarter turns
   *  clockwise (openings only sit on the 4 diagonals, so 1 = the next
   *  diagonal). `null` = anywhere (random). */
  shift: number | null;
  /** 1 = let the spawner pick 1-4 evenly spaced gaps (`gapCountWeights`),
   *  2 = always two opposite gaps. */
  gapCount: 1 | 2;
}

export interface Pattern {
  name: string;
  /** Difficulty (0..1) at which this pattern starts appearing. */
  minDifficulty: number;
  weight: number;
  /** Every wall in the pattern shares one shape and rotation. */
  sameShape: boolean;
  /**
   * Forced movement: every wall has exactly one opening, each `shift` is
   * honored exactly (the fairness pass never turns it), and the spawner times
   * each wall to arrive just as the move becomes possible. The only way
   * through is to keep sliding the way the pattern goes.
   */
  forced?: boolean;
  build(rand: () => number): WallStep[];
}

const sign = (rand: () => number) => (rand() < 0.5 ? -1 : 1);

export const PATTERNS: Pattern[] = [
  {
    name: 'single',
    minDifficulty: 0,
    weight: 3,
    sameShape: false,
    build: () => [{ spacing: 1, shift: null, gapCount: 1 }],
  },
  {
    // Gap swings back and forth between two neighboring diagonals.
    name: 'zigzag',
    minDifficulty: 0.1,
    weight: 2,
    sameShape: true,
    build: (rand) => {
      const a = sign(rand);
      return [0, 1, 2, 3].map((i) => ({
        spacing: 0.85,
        shift: i === 0 ? null : i % 2 ? a : -a,
        gapCount: 1 as const,
      }));
    },
  },
  {
    // A tight corridor: the gap stays put while walls come fast.
    name: 'tunnel',
    minDifficulty: 0.2,
    weight: 1,
    sameShape: true,
    build: () =>
      [0, 1, 2, 3, 4].map((i) => ({ spacing: 0.4, shift: i === 0 ? null : 0, gapCount: 1 as const })),
  },
  {
    // The gap walks steadily round the diagonals; follow it.
    name: 'spiral',
    minDifficulty: 0.25,
    weight: 2,
    sameShape: true,
    build: (rand) => {
      const step = sign(rand);
      return [0, 1, 2, 3, 4, 5].map((i) => ({
        spacing: 0.8,
        shift: i === 0 ? null : step,
        gapCount: 1 as const,
      }));
    },
  },
  {
    // Two opposite gaps (one full diagonal) that turn: pick a side and commit.
    name: 'double',
    minDifficulty: 0.4,
    weight: 2,
    sameShape: true,
    build: (rand) => {
      const step = sign(rand);
      return [0, 1, 2].map((i) => ({ spacing: 0.9, shift: i === 0 ? null : step, gapCount: 2 as const }));
    },
  },

  // --- Forced movement (see `Pattern.forced`). Spacing is deliberately tiny:
  // the spawner stretches each gap to exactly the slide time, so the player
  // has to keep moving the whole way. Shapes mix within the pattern.
  {
    // One opening that steps a diagonal further every wall: two full laps
    // clockwise or anticlockwise without stopping.
    name: 'orbit',
    minDifficulty: 0.15,
    weight: 1,
    sameShape: false,
    forced: true,
    build: (rand) => {
      const dir = sign(rand);
      return Array.from({ length: 9 }, (_, i) => ({ spacing: 0.1, shift: i === 0 ? null : dir, gapCount: 1 as const }));
    },
  },
  {
    // The opening jumps to the opposite diagonal every wall: half a circle
    // each time (either way round).
    name: 'half-turn',
    minDifficulty: 0.3,
    weight: 0.75,
    sameShape: false,
    forced: true,
    build: () =>
      Array.from({ length: 5 }, (_, i) => ({ spacing: 0.1, shift: i === 0 ? null : 2, gapCount: 1 as const })),
  },
  {
    // The opening sweeps a half circle one way, then back, then again.
    name: 'pendulum',
    minDifficulty: 0.3,
    weight: 0.75,
    sameShape: false,
    forced: true,
    build: (rand) => {
      const d = sign(rand);
      const moves = [d, d, -d, -d, d, d];
      return [null, ...moves].map((shift) => ({ spacing: 0.1, shift, gapCount: 1 as const }));
    },
  },
];

/** Weighted random pick among patterns unlocked at difficulty `d`. */
export function pickPattern(d: number, rand: () => number): Pattern {
  const open = PATTERNS.filter((p) => d >= p.minDifficulty);
  const total = open.reduce((s, p) => s + p.weight, 0);
  let r = rand() * total;
  for (const p of open) {
    r -= p.weight;
    if (r <= 0) return p;
  }
  return open[open.length - 1];
}
