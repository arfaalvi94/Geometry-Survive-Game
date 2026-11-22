// 0 = circle, otherwise the number of sides.
export type ShapeSides = 0 | 3 | 4 | 5 | 6;

// --- Modes -----------------------------------------------------------------
// Two independent axes; every combination keeps its own best time.
export type ShapeSet = 'circles' | 'mixed';
export type SpeedMode = 'normal' | 'hyper' | 'superhyper';

/** Order the Speed toggle cycles through (H key) and the menu shows. */
export const SPEED_ORDER: SpeedMode[] = ['normal', 'hyper', 'superhyper'];

export const SPEED_LABELS: Record<SpeedMode, string> = {
  normal: 'Normal',
  hyper: 'Hyper',
  superhyper: 'Super Hyper',
};

export interface Mode {
  shapes: ShapeSet;
  speed: SpeedMode;
}

export const SHAPE_POOLS: Record<ShapeSet, ShapeSides[]> = {
  circles: [0],
  mixed: [0, 3, 4, 5, 6],
};

export interface SpeedTuning {
  shrinkMul: number; // wall inward speed
  spawnMul: number; // time between walls (lower = more walls)
  gapMul: number; // gap width
  spinMul: number; // field rotation speed
  rampSeconds: number; // time from the run's starting difficulty to full difficulty
  bpmBonus: number; // added to the soundtrack tempo
  playerSpeedMul: number; // dot slide speed (fairness uses it too)
  difficultyFloor: number; // 0..1 difficulty a run starts at
  spinFlipEvery: number; // s between field spin reversals (0 = never)
}

/** Multipliers applied on top of the base tuning below. Normal = 1s. */
export const SPEED_MODES: Record<SpeedMode, SpeedTuning> = {
  normal: {
    shrinkMul: 1, spawnMul: 1, gapMul: 1, spinMul: 1, rampSeconds: 60, bpmBonus: 0,
    playerSpeedMul: 1, difficultyFloor: 0, spinFlipEvery: 0,
  },
  hyper: {
    shrinkMul: 1.35, spawnMul: 0.8, gapMul: 0.9, spinMul: 1.5, rampSeconds: 40, bpmBonus: 12,
    playerSpeedMul: 1, difficultyFloor: 0, spinFlipEvery: 0,
  },
  superhyper: {
    shrinkMul: 1.575, spawnMul: 0.65, gapMul: 0.85, spinMul: 2.2, rampSeconds: 30, bpmBonus: 24,
    playerSpeedMul: 1.1, difficultyFloor: 0.3, spinFlipEvery: 6,
  },
};

/**
 * All gameplay tuning lives here. Everything that affects feel is a number in
 * this object, so balancing never means hunting through logic.
 */
export const CONFIG = {
  // --- Player -------------------------------------------------------------
  playerSpeed: 4.5, // radians per second
  playerDotRadius: 7, // px
  playerOrbitFactor: 1.8, // player ring radius = hubRadius * this

  // --- Hub / field sizing (fractions of the shorter viewport edge) --------
  hubFactor: 0.05,
  // Camera zoom for the whole field (< 1 = zoomed out). Walls still enter from
  // the screen corners, so zooming out gives them a longer visible approach
  // before they reach the dot. Collision and tuning are in unzoomed field px.
  zoom: 0.75,

  // --- Obstacles ----------------------------------------------------------
  wallThickness: 16, // px, stroke width of each shape
  gapSpanBase: 0.95, // radians, gap width at the start of a run
  gapSpanMin: 0.7, // radians, gap width at full difficulty
  shrinkBase: 200, // px/s inward speed at the start
  shrinkMax: 460, // px/s inward speed at full difficulty
  spawnIntervalBase: 1.15, // seconds between walls at the start
  spawnIntervalMin: 0.55, // seconds between walls at full difficulty

  // --- Fairness -----------------------------------------------------------
  // Fraction of the theoretical slide distance a gap may demand. Lower = more
  // forgiving (leaves room for human reaction time). Tuned with playerSpeed:
  // keep playerSpeed * reachMargin at about 2.5 so gap jumps stay the same
  // when the dot is sped up, and the extra speed is pure slack for the player.
  reachMargin: 0.56,
  // Pause between patterns, as a multiple of the current spawn interval.
  patternRest: 1.25,

  // --- Field --------------------------------------------------------------
  bgSectors: 6, // alternating background wedges
  fieldSpin: 0.35, // radians/s baseline rotation of the whole field
  menuSpin: 0.5, // radians/s idle rotation on the menu / game-over screens
  spinFlipEase: 2.5, // how quickly a spin reversal eases in (1/s); see spinFlipEvery
  pulseAmount: 0.022, // field scale kick on each beat

  // --- Juice (kept moderate: safe without a reduce-motion setting) ---------
  shakeAmp: 6, // px, peak screen shake on death
  shakeTime: 0.3, // s
  flashMax: 0.35, // peak alpha of the single red death flash (never strobes)
  flashTime: 0.35, // s
  nearMissPx: 8, // px between the dot's edge and a gap edge that counts as a near miss
  nearMissGlow: 0.3, // s, glow duration around the dot
  trailSamples: 18, // simulation steps (1/120 s each) kept in the dot's trail
  tierSeconds: 15, // palette shifts every this many seconds of a run
  tierBlend: 1.2, // s, crossfade between palettes

  // --- Continue (game-over popup) ------------------------------------------
  continuesPerRun: 3, // each one is unlocked by watching a rewarded ad
  continueInvuln: 1.0, // s of invulnerability after continuing
  adPlaceholderSeconds: 5, // length of the simulated ad (see src/ads.ts)

  // --- Audio (generated with Web Audio; no files) --------------------------
  bpmBase: 110,
  bpmMax: 150,
  masterVolume: 0.55,

  colors: {
    bg: '#0d0f1e',
    hub: '#ffffff',
    player: '#ffd23f',
    text: '#e8ecff',
    death: '#ff3b6b',
  },

  // Palette tiers. A run starts on tier 0 and steps up every `tierSeconds`,
  // looping after the last. Walls take colors from the current tier's list.
  // Keep the player's yellow out of wall palettes so the dot always reads.
  tiers: [
    { wedgeA: '#12152b', wedgeB: '#0a0c18', walls: ['#4cc9f0', '#7cff6b', '#b57bff'] },
    { wedgeA: '#1a1230', wedgeB: '#0d0918', walls: ['#f72585', '#b57bff', '#4cc9f0'] },
    { wedgeA: '#0f2224', wedgeB: '#081314', walls: ['#7cff6b', '#4cc9f0', '#e8ecff'] },
    { wedgeA: '#2a1418', wedgeB: '#150a0c', walls: ['#ff9f1c', '#f72585', '#4cc9f0'] },
  ],
} as const;
