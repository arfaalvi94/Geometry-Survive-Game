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
  /** Desired move of the gap from the previous wall, radians clockwise.
   *  `null` = anywhere (random). */
  shift: number | null;
  /** 1 = one gap, 2 = two opposite gaps. */
  gapCount: 1 | 2;
}

export interface Pattern {
  name: string;
  /** Difficulty (0..1) at which this pattern starts appearing. */
  minDifficulty: number;
  weight: number;
  /** Every wall in the pattern shares one shape and rotation. */
  sameShape: boolean;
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
    // Gap swings back and forth between two positions.
    name: 'zigzag',
    minDifficulty: 0.1,
    weight: 2,
    sameShape: true,
    build: (rand) => {
      const a = 1.1 * sign(rand);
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
    // The gap walks steadily around the ring; follow it.
    name: 'spiral',
    minDifficulty: 0.25,
    weight: 2,
    sameShape: true,
    build: (rand) => {
      const step = 0.55 * sign(rand);
      return [0, 1, 2, 3, 4, 5].map((i) => ({
        spacing: 0.5,
        shift: i === 0 ? null : step,
        gapCount: 1 as const,
      }));
    },
  },
  {
    // Two opposite gaps that rotate: pick a side and commit.
    name: 'double',
    minDifficulty: 0.4,
    weight: 2,
    sameShape: true,
    build: (rand) => {
      const step = 0.5 * sign(rand);
      return [0, 1, 2].map((i) => ({ spacing: 0.9, shift: i === 0 ? null : step, gapCount: 2 as const }));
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
