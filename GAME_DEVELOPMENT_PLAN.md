# Spinova — Game Development Plan

A phased, execution-ready plan for building Spinova from the current scaffold to a
shippable v1.0. It is written to be worked by **Claude Code**: every phase has
concrete tasks, measurable acceptance criteria, a verification step, and a
ready-to-paste prompt.

Read `CLAUDE.md` first — it holds the architecture, file map, and conventions.
This document is the *what and when*; `CLAUDE.md` is the *how*.

---

## 1. Vision

A pure-reflex survival game you understand in one second and fail at for an hour.
A dot slides around a hub; shapes close in with a single gap; thread the gap or
die. Runs are short, restarts are instant, the best time is the whole score.

**Design pillars** (every decision serves these):

1. **Instant to grasp** — no tutorial, no text needed to start playing.
2. **Fair but brutal** — every death is the player's fault, never the game's.
3. **Readable at speed** — the eye always finds the gap, even when the screen spins.
4. **All geometry** — no art or audio dependencies for the core loop; the look is
   the math.

**Non-goals for v1.0:** accounts, online leaderboards, level editor, 3D, story.

---

## 2. Scope & milestones

| Milestone | Contents | Definition |
|-----------|----------|------------|
| **M0 — Scaffold** | Phase 0 | *Done.* Playable core loop exists. |
| **M1 — Fun MVP** | Phases 1–2 | Fair, varied, genuinely replayable. Shareable link. |
| **M2 — Feel** | Phases 3–4 | Juice + audio; feels like a finished product. |
| **M3 — v1.0** | Phases 5–7 | Mobile, modes, polish, deployed. |

Work phases in order. Do not start a phase until the previous one meets its
acceptance criteria and `npm run build` is clean.

---

## 3. Baseline (Phase 0 — complete)

Already implemented in the scaffold: fixed-timestep loop, sliding player,
multi-shape shrinking obstacles with gaps, angle+radius collision, difficulty
ramp, timer, best-time persistence, menu/death overlays, field spin + pulse,
DPR-correct resize. Treat this as the foundation; extend, don't rewrite.

---

## 4. Working agreement with Claude Code

For every task in this plan:

1. Read `CLAUDE.md` and the files named in the task before editing.
2. Do **one** slice at a time; keep the game runnable after each.
3. Put tunable numbers in `src/config.ts`, never inline.
4. Simulation goes in `update(dt)`, drawing in `render()` — never mix.
5. Run `npm run build` (typecheck + bundle) before considering a task done; it
   must pass with zero errors under strict mode.
6. Add/extend unit tests for any pure logic touched (see Phase 1, test setup).
7. Make a focused git commit per task with a clear message.

**Verification vocabulary used below:**
- *Build:* `npm run build` passes clean.
- *Test:* relevant unit tests pass (`npm run test`).
- *Play:* the stated behavior is observable in `npm run dev`.

---

## 5. Phases

### Phase 1 — Playability & fairness
**Goal:** make the core loop provably fair and good to control.

Tasks:
- [ ] **Test harness.** Add Vitest. Write unit tests for `geometry.ts`
  (`polygonEdgeRadius` for circle + each polygon; `angleInGap` wrap-around;
  `normalizeAngle`). Add an `npm run test` script.
- [ ] **Reachable-gap guarantee.** Track the previous gap's center angle; clamp
  the next gap so the player can always reach it in time given `playerSpeed` and
  the incoming shape's `shrink` and spacing. Add the relevant limits to `config`.
- [ ] **Swept collision.** Replace the per-frame band test in `Obstacle.collides`
  with a crossing test: compare player radius vs the wall radius on the previous
  and current sub-step so a fast wall cannot tunnel.
- [ ] **Input feel.** Add a small acceleration/deadzone to rotation and tune
  `playerSpeed`; confirm it feels crisp, not floaty.

Acceptance criteria:
- No unwinnable spawn occurs in a 5-minute autoplay/manual session.
- A wall at `shrinkMax` cannot pass the ring without a collision check (proven by
  a unit test that steps a wall across the ring in large increments).
- Geometry unit tests cover circle + 3/4/5/6 sides and pass.

Verify: Build, Test, Play.

> **Prompt:** "Implement Phase 1 of GAME_DEVELOPMENT_PLAN.md. Start by adding
> Vitest and unit tests for geometry.ts, then the reachable-gap guarantee and
> swept collision. Keep the build green and add a test proving no tunneling."

---

### Phase 2 — Content & patterns
**Goal:** replace single random spawns with authored variety.

Tasks:
- [ ] **Pattern model.** Define a `Pattern` as a timed sequence of obstacle specs
  (shape, gap position/width, delay, shrink multiplier). Add `src/patterns.ts`.
- [ ] **Pattern library.** Author 8–12 patterns: single-gap sweeps, alternating
  sides, staircases, tightening spirals, double-gap shapes, same-shape volleys.
- [ ] **Director.** A spawn director that picks patterns weighted by difficulty
  and inserts short breathers, replacing the raw spawn timer.
- [ ] **Obstacle behaviors.** Optional per-obstacle spin and multi-gap support in
  `Obstacle` (both must flow through `polygonEdgeRadius`/`angleInGap` so collision
  stays truthful).

Acceptance criteria:
- Difficulty is defined by data (pattern weights + curve) editable without code.
- At least 10 distinct patterns exist and each is individually clearable.
- Multi-gap and spinning obstacles collide correctly (unit-tested).

Verify: Build, Test, Play.

> **Prompt:** "Implement Phase 2: a Pattern system in src/patterns.ts plus a
> difficulty-weighted director, per CLAUDE.md conventions. Add spinning and
> multi-gap obstacle support and tests for their collision."

---

### Phase 3 — Game feel / juice
**Goal:** make it feel alive and communicative.

Tasks:
- [ ] **Near-miss detection** and a subtle flash/scale when the player threads a
  gap by a hair.
- [ ] **Death feedback:** screen shake, freeze-frame, particle burst from the dot.
- [ ] **Gap readability:** faint trail behind the player and/or a highlight on the
  reachable gap.
- [ ] **True vertex rendering** for crisp polygon corners (sample vertices exactly;
  dense-sample only across the gap boundary).
- [ ] **Palette progression:** shift the palette per difficulty tier.
- [ ] Respect `prefers-reduced-motion` (dampen shake/spin/pulse).

Acceptance criteria:
- Sustained 60 fps with juice on (see performance budget).
- Reduced-motion mode removes shake and heavy rotation.
- Polygon corners render sharp at all sizes.

Verify: Build, Play (record a clip to review feel).

> **Prompt:** "Implement Phase 3 juice from the plan: near-miss flash, death
> shake + particles, gap trail, true vertex rendering, tiered palette. Gate all
> motion behind prefers-reduced-motion and keep 60fps."

---

### Phase 4 — Audio
**Goal:** sound that drives the feel. **IP:** use only your own or royalty-free
audio — no third-party game's tracks.

Tasks:
- [ ] **AudioManager** (`src/audio.ts`): load, play, loop, master volume, mute,
  respects a muted default until first user gesture (autoplay policy).
- [ ] **SFX:** start, near-miss, death, new-best.
- [ ] **Music** with a defined BPM; drive the field `pulse` and, optionally,
  pattern timing from the beat.
- [ ] Mute toggle persisted to `localStorage`; on-screen control.

Acceptance criteria:
- No console errors from blocked autoplay; audio starts on first input.
- Pulse visibly locks to the beat.
- Mute persists across reloads.

Verify: Build, Play.

> **Prompt:** "Implement Phase 4: an AudioManager with SFX + looping music,
> beat-synced pulse, and a persisted mute toggle. Handle browser autoplay
> policy. Placeholder royalty-free assets are fine; document where they go."

---

### Phase 5 — Platform & UX
**Goal:** great on phones, controllable settings.

Tasks:
- [ ] **Touch controls:** hold left/right screen halves to rotate; visual hint on
  first play.
- [ ] **Pause** (Esc / tab blur) with resume.
- [ ] **Settings panel:** volume, reduced motion, reset best time.
- [ ] **Responsive tuning:** verify sizing/spacing across phone, tablet, desktop.
- [ ] *(Optional)* PWA manifest + service worker for installable/offline play.

Acceptance criteria:
- Fully playable one-handed on a phone in portrait and landscape.
- Pausing halts simulation and audio; resume is seamless.
- Settings persist.

Verify: Build, Play on a real device or emulator.

> **Prompt:** "Implement Phase 5: touch controls (hold-halves), pause on
> blur/Esc, a settings panel (volume, reduced motion, reset best), and
> responsive checks. Optionally add a PWA manifest."

---

### Phase 6 — Modes & meta
**Goal:** depth and reasons to return.

Tasks:
- [ ] **Modes** built on pattern weights + speed: e.g. *Calm*, *Standard*,
  *Hyper*, and a shape-restricted mode. Per-mode best time keys.
- [ ] **Run stats:** attempts, total time, longest streak of near-misses.
- [ ] **Abstraction for future leaderboards** (a `submitScore` seam that is a
  no-op locally) — do not build a backend for v1.0.

Acceptance criteria:
- Each mode is selectable from the menu and tracks its own best.
- Stats persist and display on the menu/death screen.

Verify: Build, Play.

> **Prompt:** "Implement Phase 6: selectable modes with per-mode best times and
> basic persisted run stats, plus a no-op submitScore seam. No backend."

---

### Phase 7 — Polish & release
**Goal:** ship v1.0.

Tasks:
- [ ] **Performance pass:** meet the budget below; cap live obstacle count; avoid
  per-frame allocations in the hot path.
- [ ] **Accessibility:** keyboard focus for menu controls, sufficient contrast,
  reduced motion verified, colorblind-safe palette check.
- [ ] **Cross-browser:** Chrome, Firefox, Safari (incl. iOS Safari).
- [ ] **Branding:** final name (rename per README), favicon, social/OG image,
  page title/meta.
- [ ] **Build & deploy:** static host (itch.io, Netlify, Vercel, or GitHub
  Pages). Confirm `base` in `vite.config.ts` matches the host path.
- [ ] **Versioning + CHANGELOG**; tag v1.0.

Acceptance criteria:
- 60 fps on a mid-range laptop and a recent phone.
- No console errors; passes an automated Lighthouse pass on the deployed build.
- Public URL loads and plays end to end.

Verify: Build, deploy, Play the live URL.

> **Prompt:** "Do the Phase 7 release pass: performance + allocation audit,
> accessibility, cross-browser fixes, favicon/OG, and a Vite build configured
> for <host>. Produce a CHANGELOG and tag v1.0."

---

## 6. Testing strategy

- **Unit (Vitest):** all of `geometry.ts`, collision (`Obstacle.collides`),
  fairness clamps, and pattern generation. These are pure and must stay tested —
  they are where correctness bugs hide.
- **Property test:** for random shapes/gaps/angles, a player sitting inside the
  gap never collides and a player outside it always does at crossing.
- **Manual smoke checklist** (run before each milestone): start from menu, die,
  restart, best-time updates only on improvement, resize mid-run, tab-away/return,
  mute persists, touch works.
- Keep `npm run build` (typecheck) as the always-on gate.

## 7. Performance budget

- Target **60 fps**; frame time < 16 ms with juice + audio on.
- Live obstacles capped (e.g. ≤ 24); recycle rather than allocate in `update`.
- No GC spikes: no per-frame array/object creation in the hot loop.
- Bundle < ~150 KB gzipped for the core (excluding optional audio).

## 8. Difficulty curve (authoring guide)

- 0–20 s: single gaps, wide, slow — teach by playing.
- 20–60 s: introduce polygons + alternating sides; gaps narrow via `rampSeconds`.
- 60 s+: spirals, double gaps, spinning shapes, near-max shrink; breathers rarer.
- Every increase should be a *pattern/data* change, not a code change.

## 9. Risks & mitigations

| Risk | Mitigation |
|------|------------|
| Unfair random spawns | Reachable-gap guarantee (Phase 1) + per-pattern clearability tests. |
| Tunneling at high speed | Swept collision (Phase 1). |
| Motion sickness from spin/pulse | `prefers-reduced-motion` + a settings toggle. |
| Audio autoplay blocked | Start muted; begin audio on first user gesture. |
| Scope creep | Non-goals list in §1; modes/leaderboards deferred or stubbed. |
| IP resemblance | Original name/art/audio; mechanics-only inspiration (documented). |

## 10. Definition of Done (per feature)

Build passes strict typecheck · new logic is unit-tested · tunables live in
`config` · behavior verified in `dev` · reduced-motion respected where relevant ·
committed with a clear message.
