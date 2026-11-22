# Orbit — project guide for Claude Code

A minimalist twitch-survival game. A small dot slides around a central hub on a
fixed ring; shapes spawn at the edge and shrink inward, each with one gap. Line
the dot up with the gap before the shape reaches your ring, or you die. Survive
to grow your best time. This is an original take on the "dodge closing walls"
genre — do **not** reintroduce another game's name, art, or music.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typechecks then bundles to dist/
```

## How it works

Everything is drawn in code — no sprites, no image or audio assets. The whole
game is polar math: an **angle** (where around the hub) and a **radius** (how
far from center).

- The field is rendered translated to center, then rotated by `fieldAngle` and
  scaled by a small pulse, so player, obstacles, and background wedges all spin
  together. The HUD is drawn afterward in plain screen space so it stays upright.
- `polygonEdgeRadius()` in `geometry.ts` is the one function that defines every
  shape. It returns the distance from center to a shape's perimeter along any
  angle. `sides = 0` means a circle (constant radius); 3/4/5/6 are the polygons.
  **Rendering and collision both call it**, so a square collides exactly like it
  looks (corners reach further than edges).
- A wall has one or more gaps (`Gap = { start, span }`, an angular arc).
  Drawing skips them; collision treats the player as safe inside any of them.
- **Collision is swept**: `Obstacle.step` tests the whole band the wall's edge
  moved through this step (`prevRadius` → `radius`), so fast walls can't tunnel.
  It also reports a near miss when the wall finishes crossing the ring while the
  dot was within `nearMissPx` of a gap edge.
- **Fairness**: `Spawner` turns pattern intent into walls and rotates each new
  wall's gaps by the smallest amount that makes them reachable from anywhere in
  the previous wall's gaps (`maxTravel` ≤ slide distance available between the
  previous wall clearing and the next arriving, × `reachMargin`). Timing is
  conservative for polygons: edge midpoints arrive early (1/cos(π/n)), vertices
  clear last. `spawner.stats` counts adjusted/unreachable walls.
- **Modes**: two axes, Shapes (`circles`/`mixed`) × Speed (`normal`/`hyper`/`superhyper`),
  each with its own best-time key `orbit.best.<shapes>.<speed>`. The legacy
  `orbit.best` is migrated to mixed/normal once. Each speed is a `SpeedTuning`
  row in `SPEED_MODES`; Super Hyper adds a dot-speed boost (`playerSpeedMul`,
  also used by fairness), a difficulty head start (`difficultyFloor`) and
  eased field spin reversals (`spinFlipEvery`, `spinFlipEase`).
- **Game over** opens a popup: **Continue** (watch a rewarded ad; up to
  `continuesPerRun` = 3 per run; clears the field, resumes at the same time with
  `continueInvuln` s of invulnerability, dot blinks), **Restart** (Space), and
  **Main menu** (Esc). Popup actions wait `RESTART_LOCK` after death. Best time
  counts the whole run including continues. Modes change on the main menu only.
- **Audio** is synthesized live (Web Audio, no files). A lookahead scheduler
  plays kick/bass/hat on the audio clock; the field pulse reads
  `beatEnvelope()` so visuals hit on the kick. Tempo follows difficulty. Audio
  unlocks on the first gesture (browser autoplay policy).

## File map

| File | Responsibility |
|------|----------------|
| `src/main.ts` | Boot: grab canvas, create `Game`, start the loop. |
| `src/game.ts` | State machine (`menu`/`playing`/`dead`), fixed-timestep loop, rendering, juice (shake/flash/glow/palette tiers), HUD, modes UI, best-time persistence, restart lockout. |
| `src/spawner.ts` | Pattern playback, wall timing, and the **fairness** pass (`maxTravel`, `makeReachable`). |
| `src/patterns.ts` | Hand-authored wall patterns (single, zigzag, tunnel, spiral, double) and weighted pick by difficulty. |
| `src/obstacle.ts` | One shrinking shape: `update`, swept `step` (hit / near miss), `draw`. |
| `src/player.ts` | The sliding dot, its trail and near-miss glow. |
| `src/audio.ts` | Synth-pulse music + SFX (Web Audio), mute persistence, beat envelope. |
| `src/ads.ts` | Rewarded-ad interface (`RewardedAdProvider`) used by Continue. Ships a **placeholder** provider (countdown card); swap in a real network there. |
| `src/input.ts` | Keys (←/→, A/D, Space/Enter, S, H, M) and hold-left/right-half touch/mouse steering. |
| `src/geometry.ts` | Polar math: `polygonEdgeRadius`, `angleInGap`, `distToGaps`, `normalizeAngle`, `mixHex`, `clamp`, `lerp`. |
| `src/config.ts` | **All tuning** (speeds, sizes, ramp, fairness, juice, audio, palette tiers), shape pools and speed-mode multipliers. Balance here first. |

## Conventions

- TypeScript strict mode is on (incl. `noUnusedLocals`/`noUnusedParameters`).
  Keep `npm run build` clean.
- Gameplay uses a **fixed timestep** (`Game.step`, 1/120s) with an accumulator;
  put simulation in `update(dt)` and only drawing in `render()`. Never advance
  state inside `render`.
- New tunable numbers go in `config.ts`, not inline.
- Angles are canvas-convention radians (clockwise, 0 = +x). Wrap with
  `normalizeAngle`.

## Build roadmap (suggested vertical slices)

Done: render loop, sliding player, multi-shape shrinking obstacles with gaps,
difficulty ramp, timer, menu/dead overlays, field spin, DPR-correct resize,
**fairness pass, swept collision, hand-authored patterns, synth-pulse audio with
beat-synced pulse + SFX + mute, moderate juice (shake, single death flash,
near-miss glow, trail, palette tiers), touch controls, Shapes × Speed modes with
per-mode best times, restart lockout.**

Verified by a headless bot (seeded, real `Spawner`/`Obstacle`/`Player`, no
rendering): 480 runs × 150 s across all 4 modes at desktop and phone sizes,
~160k walls, zero deaths.

Next ideas:

1. **True vertex rendering** — the outline samples 180 points. For crisp
   corners, draw explicit polygon vertices and only sample densely across the
   gap boundary.
2. **More patterns** — e.g. a "squeeze" (gap narrows over a run of walls) or a
   reverse spiral that changes direction mid-pattern. Add to `patterns.ts`; the
   fairness pass keeps them reachable.
3. **Beat-locked spawning** — pattern timing is deliberately on its own clock
   so fairness math stays exact; snapping spawns to the beat would need the
   reach calculation to use the snapped times.
4. **Bot test in the repo** — the fairness bot lives outside the project; add a
   test runner (e.g. Vitest) and commit it as a regression test.

## Studio agents & skills

A lean subset of Claude Code Game Studios (MIT, `.claude/STUDIO-LICENSE`) lives
in `.claude/`. Only what this 2D web game needs was imported; no hooks or scripts.

**Workflow rule (overrides the agents' own "May I write?" protocol):** the user
approves a plan per change; once approved, agents implement without per-file
approval prompts. Agents still stop and ask when a real design question is open.

**Path mapping:** the agents mention `design/game-brief.md`, `design/gdd/`,
`design/registry/`, `production/...` and `project.yaml`. None exist here. Use
`CLAUDE.md` + `GAME_DEVELOPMENT_PLAN.md` for design intent, `src/config.ts` for
all data/tuning, and write any reports/specs under `docs/studio/`. Engine is
Web (TypeScript + Canvas); there are no engine-specialist agents.

| Roadmap change | Lead agent(s) | Support |
|---|---|---|
| Fairness, swept collision, patterns | `systems-designer`, `gameplay-programmer` | `game-designer`, `qa-tester` |
| Juice (shake, near-miss, trail, palettes) | `technical-artist` | `accessibility-specialist` (flash/shake safety), `performance-analyst` |
| Audio + beat sync (Web Audio, no files) | `audio-director`, `sound-designer` | `gameplay-programmer` |
| Modes + mobile touch | `ui-programmer`, `ux-designer` | `game-designer` |
| Review | `lead-programmer` | — |

Skills: `/quick-design` (small spec before a change), `/balance-check`
(review `config.ts` tuning), `/bug-report`, `/studio-code-review` (architecture
review; named so it doesn't clash with the built-in `/code-review`),
`/team-polish`, `/team-audio`.

## Gotchas

- `localStorage` is used for best time — fine in a real browser (dev/build), but
  it will not persist in a sandboxed preview iframe.
- Keep the HUD draw outside the `save()/rotate()` block or it will spin.
- If you add entities, remember they render in **field space** (already
  translated/rotated); don't re-offset by center.
