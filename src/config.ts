// 0 = circle, otherwise the number of sides.
export type ShapeSides = 0 | 3 | 4 | 5 | 6;

// --- Modes -----------------------------------------------------------------
// One axis (speed); each keeps its own best time. Every run uses mixed shapes.
export type SpeedMode = 'normal' | 'hyper' | 'superhyper';

/** Order the Speed toggle cycles through (H key) and the menu shows. */
export const SPEED_ORDER: SpeedMode[] = ['normal', 'hyper', 'superhyper'];

export const SPEED_LABELS: Record<SpeedMode, string> = {
  normal: 'Normal',
  hyper: 'Hyper',
  superhyper: 'Super Hyper',
};

export interface Mode {
  speed: SpeedMode;
}

/** Shapes a wall can be: circle, triangle, square, pentagon, hexagon. */
export const SHAPE_POOL: ShapeSides[] = [0, 3, 4, 5, 6];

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
  /** Relative weights for how many openings a pattern's walls get: index 0 =
   *  1 opening, index 1 = 2, ... The array length is the most a wall can have
   *  (max 4). See `CONFIG` notes on openings. */
  gapCountWeights: number[];
}

/** Multipliers applied on top of the base tuning below. Normal = 1s. */
export const SPEED_MODES: Record<SpeedMode, SpeedTuning> = {
  normal: {
    shrinkMul: 1, spawnMul: 1, gapMul: 1, spinMul: 1, rampSeconds: 60, bpmBonus: 0,
    playerSpeedMul: 1, difficultyFloor: 0, spinFlipEvery: 0,
    gapCountWeights: [1, 1, 1], // 1-3 openings
  },
  hyper: {
    shrinkMul: 1.35, spawnMul: 0.8, gapMul: 0.9, spinMul: 1.5, rampSeconds: 40, bpmBonus: 12,
    playerSpeedMul: 1, difficultyFloor: 0, spinFlipEvery: 0,
    gapCountWeights: [1, 1], // 1-2 openings
  },
  superhyper: {
    shrinkMul: 1.575, spawnMul: 0.65, gapMul: 0.85, spinMul: 2.2, rampSeconds: 30, bpmBonus: 24,
    playerSpeedMul: 1.1, difficultyFloor: 0.3, spinFlipEvery: 6,
    gapCountWeights: [1, 1], // 1-2 openings
  },
};

/**
 * All gameplay tuning lives here. Everything that affects feel is a number in
 * this object, so balancing never means hunting through logic.
 */
export const CONFIG = {
  // --- Player -------------------------------------------------------------
  playerSpeed: 5.6, // radians per second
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
  reachMargin: 0.45,
  // Pause between patterns, as a multiple of the current spawn interval.
  patternRest: 1.25,
  // Openings only ever sit on the field's four diagonals (45/135/225/315 deg,
  // spinning with the field), on every shape. How many a pattern's walls get
  // is per speed mode: `gapCountWeights` in SPEED_MODES above. The layout is
  // fixed for a whole pattern so any opening can be followed.
  // reachMargin for forced-movement patterns (orbit, half-turn, pendulum).
  // Higher than reachMargin so walls come just as fast as the dot can follow:
  // at 0.7 each move needs ~70% of the time between walls at full dot speed,
  // so the player has to keep sliding. Lower = more breathing room.
  forcedReachMargin: 0.7,
  // Safety factor on the pause the spawner adds when the opening layout
  // changes (e.g. 4 -> 1), so a player in any opening can reach the next one.
  minWaitSlack: 1.1,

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
  tierShapes: 20, // palette shifts every this many shapes crossed in a run
  tierBlend: 1.2, // s, background crossfade between palettes

  // --- Continue (game-over popup) ------------------------------------------
  continuesPerRun: 3, // each one is unlocked by watching a rewarded ad
  continueInvuln: 1.0, // s of invulnerability after continuing
  adPlaceholderSeconds: 5, // length of the simulated ad (see src/ads.ts)
  interstitialEvery: 3, // an ad plays before the next run after this many finished runs

  // --- Audio (generated with Web Audio; no files) --------------------------
  bpmBase: 124, // soundtrack tempo at the start of a run
  bpmMax: 152, // at full difficulty (speed modes add bpmBonus on top)
  masterVolume: 0.55,

  hudLeftInset: 68, // px; left HUD text starts right of the mute button (12 + 44 + 12)

  colors: {
    bg: '#0d0f1e',
    hub: '#ffffff',
    player: '#ffd23f',
    text: '#e8ecff',
    death: '#ff3b6b',
  },

  // Palette tiers. A run starts on tier 0 and steps up every `tierShapes`
  // shapes crossed, looping after the last. Walls take colors from the current
  // tier's list; walls already on screen are recolored when the tier changes.
  //
  // Color-safety rules (keep them when editing):
  // - Every wall color has >= 4.5:1 luminance contrast against EVERY wedge
  //   color here (worst case today ~5:1), so shapes read on any background,
  //   mid-crossfade included, and for color-blind players (who rely on
  //   lightness, not hue).
  // - Walls never share a hue family with their own tier's background.
  // - No yellow, orange, red or white in walls: yellow is the dot, white is the
  //   hub, and orange/red look like the yellow dot to red-green color-blind
  //   players. Wall hues are cyan, pink, lavender and aqua only.
  tiers: [
    { name: 'navy', wedgeA: '#1a2558', wedgeB: '#0f1638', walls: ['#ff6fb8', '#5cffd6'] },
    { name: 'plum', wedgeA: '#3a1857', wedgeB: '#230e36', walls: ['#3fd0ff', '#5cffd6'] },
    { name: 'teal', wedgeA: '#0a3539', wedgeB: '#052124', walls: ['#ff6fb8', '#c3a6ff'] },
    { name: 'wine', wedgeA: '#4c1230', wedgeB: '#2e0a1c', walls: ['#3fd0ff', '#5cffd6', '#c3a6ff'] },
    { name: 'forest', wedgeA: '#123a20', wedgeB: '#0a2413', walls: ['#ff6fb8', '#c3a6ff', '#3fd0ff'] },
    { name: 'slate', wedgeA: '#2a303e', wedgeB: '#181c26', walls: ['#3fd0ff', '#ff6fb8', '#5cffd6', '#c3a6ff'] },
  ],
} as const;
