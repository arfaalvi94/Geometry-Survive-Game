import { CONFIG, SPEED_MODES, SPEED_ORDER, SPEED_LABELS } from './config';
import type { Mode, SpeedMode } from './config';
import { TAU, clamp, mixHex } from './geometry';
import { Input } from './input';
import { Player } from './player';
import { Obstacle } from './obstacle';
import { Spawner } from './spawner';
import { AudioEngine } from './audio';
import { ads } from './ads';

/** 'ad' = a rewarded ad is showing for a continue; the run is paused. */
type State = 'menu' | 'playing' | 'dead' | 'ad';

// localStorage can throw (private mode, sandboxed iframes): never let it break play.
function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

// Keys keep the old ".mixed." segment so best times from before the Shapes
// option was removed still count.
const bestKey = (m: Mode) => `orbit.best.mixed.${m.speed}`;
const modeLabel = (m: Mode) => SPEED_LABELS[m.speed];

/**
 * After a mouse/touch click, drop focus from the button so Space/Enter go back
 * to the game (start/restart) instead of re-activating the button. Keyboard
 * activation (detail === 0) keeps focus for keyboard navigation.
 */
function releaseMouseFocus(e: Event, el: HTMLElement): void {
  if ((e as MouseEvent).detail > 0) el.blur();
}

/** Seconds after death before a tap/key can restart (stops accidental retries). */
const RESTART_LOCK = 0.45;

export class Game {
  private ctx: CanvasRenderingContext2D;
  private input = new Input();
  private player = new Player();
  private obstacles: Obstacle[] = [];
  private spawner = new Spawner();
  private audio = new AudioEngine();

  private state: State = 'menu';
  private mode: Mode = { speed: 'normal' };

  // Layout (CSS pixels; the canvas is scaled for device pixel ratio).
  private w = 0;
  private h = 0;
  private dpr = 1;
  private cx = 0;
  private cy = 0;
  private unit = 0;
  private hubR = 0;
  private spawnR = 0;

  // Run state.
  private elapsed = 0;
  /** Walls the dot has made it through this run (continues keep the count). */
  private shapesCrossed = 0;
  /** Palette tier (steps every `tierShapes` shapes), the one before it, and
   *  seconds left in the background crossfade between them. */
  private tierIx = 0;
  private prevTierIx = 0;
  private tierFade = 0;
  private best = 0;
  private fieldAngle = 0;
  private sinceDeath = 0;
  private beatClock = 0; // fallback beat phase when audio is unavailable
  private continuesLeft = 0;
  /** Finished runs since the last between-runs ad (persisted across reloads). */
  private runsSinceAd = Number(load('orbit.runsSinceAd') ?? 0) || 0;
  private invuln = 0; // s of invulnerability left after a continue
  private newBest = false; // the run that just ended beat the previous best
  // Field spin direction: target is +1/-1, vel eases toward it (spin reversals).
  private spinTarget = 1;
  private spinVel = 1;
  private nextSpinFlip = 0;

  // Juice timers (seconds remaining).
  private flash = 0;
  private shake = 0;
  private nearGlow = 0;

  // Fixed-timestep loop.
  private lastTs = 0;
  private acc = 0;
  private readonly step = 1 / 120;

  // Overlay DOM.
  private overlay: HTMLElement;
  private titleEl: HTMLElement;
  private msgEl: HTMLElement;
  private bestEl: HTMLElement;
  private muteBtn: HTMLElement;
  private modeButtons: HTMLButtonElement[];

  // Game-over popup DOM.
  private popup: HTMLElement;
  private popupCard: HTMLElement;
  private goTime: HTMLElement;
  private goShapes: HTMLElement;
  private goBest: HTMLElement;
  private goNote: HTMLElement;
  private btnContinue: HTMLButtonElement;
  private continueSub: HTMLElement;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser.');
    this.ctx = ctx;

    this.overlay = document.getElementById('overlay')!;
    this.titleEl = document.getElementById('title')!;
    this.msgEl = document.getElementById('message')!;
    this.bestEl = document.getElementById('best')!;
    this.muteBtn = document.getElementById('mute')!;
    this.modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#modes button'));
    this.popup = document.getElementById('gameover')!;
    this.popupCard = this.popup.querySelector('.card')!;
    this.goTime = document.getElementById('go-time')!;
    this.goShapes = document.getElementById('go-shapes')!;
    this.goBest = document.getElementById('go-best')!;
    this.goNote = document.getElementById('go-note')!;
    this.btnContinue = document.getElementById('btn-continue') as HTMLButtonElement;
    this.continueSub = document.getElementById('continue-sub')!;

    this.loadMode();

    this.input.onStart = () => this.onStartPressed();
    this.input.onContinue = () => void this.continueRun();
    this.input.onBack = () => this.goToMenu();
    // H cycles Normal -> Hyper -> Super Hyper -> Normal.
    this.input.onToggleSpeed = () =>
      this.setMode({ speed: SPEED_ORDER[(SPEED_ORDER.indexOf(this.mode.speed) + 1) % SPEED_ORDER.length] });
    this.input.onToggleMute = () => this.toggleMute();

    // Listen on window, not the canvas: the #overlay div sits on top of the
    // canvas on the menu screen and would swallow canvas clicks. Taps only
    // start from the menu; on game over the popup's buttons decide.
    window.addEventListener('pointerdown', () => {
      this.audio.unlock(); // any gesture may unlock audio
      if (this.state === 'menu') void this.start();
    });
    window.addEventListener('resize', () => this.resize());

    // UI buttons must not start the game or steer the dot.
    const stop = (e: Event) => e.stopPropagation();
    this.popup.addEventListener('pointerdown', stop);
    this.btnContinue.addEventListener('click', () => void this.continueRun());
    document.getElementById('btn-restart')!.addEventListener('click', () => this.restart());
    document.getElementById('btn-menu')!.addEventListener('click', () => this.goToMenu());
    document.getElementById('ad')!.addEventListener('pointerdown', stop);
    for (const b of this.modeButtons) {
      b.addEventListener('pointerdown', stop);
      b.addEventListener('click', (e) => {
        if (b.dataset.speed) this.setMode({ speed: b.dataset.speed as Mode['speed'] });
        releaseMouseFocus(e, b);
      });
    }
    this.muteBtn.addEventListener('pointerdown', stop);
    this.muteBtn.addEventListener('click', (e) => {
      this.toggleMute();
      releaseMouseFocus(e, this.muteBtn);
    });
    this.syncMuteButton();

    this.resize();
    this.showMenu();
  }

  // --- Modes & persistence ---------------------------------------------------
  private loadMode(): void {
    try {
      const saved = JSON.parse(load('orbit.mode') ?? 'null') as Partial<Mode> | null;
      if (saved?.speed && SPEED_ORDER.includes(saved.speed as SpeedMode)) this.mode.speed = saved.speed;
    } catch {
      /* corrupt value: keep defaults */
    }
    // One-time migration: the old single best time becomes Mixed + Normal.
    const legacy = load('orbit.best');
    const target = bestKey({ speed: 'normal' });
    if (legacy !== null && load(target) === null) save(target, legacy);
    this.best = this.bestFor(this.mode);
  }

  private bestFor(m: Mode): number {
    return Number(load(bestKey(m)) ?? 0) || 0;
  }

  private setMode(change: Partial<Mode>): void {
    if (this.state !== 'menu') return; // modes are chosen on the main menu only
    this.mode = { ...this.mode, ...change };
    save('orbit.mode', JSON.stringify(this.mode));
    this.best = this.bestFor(this.mode);
    this.syncOverlay();
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.syncMuteButton();
  }

  private syncMuteButton(): void {
    this.muteBtn.setAttribute('aria-pressed', String(this.audio.muted));
    this.muteBtn.setAttribute('aria-label', this.audio.muted ? 'Unmute sound (M)' : 'Mute sound (M)');
  }

  private syncOverlay(): void {
    for (const b of this.modeButtons) {
      const on = b.dataset.speed === this.mode.speed;
      b.setAttribute('aria-pressed', String(on));
    }
    this.bestEl.textContent = `Best ${this.best.toFixed(2)}s · ${modeLabel(this.mode)}`;
  }

  // --- Layout ---------------------------------------------------------------
  private resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.cx = this.w / 2;
    this.cy = this.h / 2;
    this.unit = Math.min(this.w, this.h);
    this.hubR = this.unit * CONFIG.hubFactor;
    this.player.orbit = this.hubR * CONFIG.playerOrbitFactor;
    // Spawn just off the far corner so shapes enter from beyond the screen.
    // The field is drawn scaled by `zoom`, so the corner is farther out in
    // field units when zoomed out.
    this.spawnR = Math.hypot(this.w, this.h) / 2 / CONFIG.zoom + CONFIG.wallThickness;
  }

  // --- State transitions ----------------------------------------------------
  /** Space / Enter: start from the menu, or Restart from the game-over popup. */
  private onStartPressed(): void {
    this.audio.unlock(); // any gesture may unlock audio
    if (this.state === 'menu') void this.start();
    else this.restart();
  }

  /** Popup actions are ignored for a moment after death so a mashed key or
   *  stray tap from the run can't pick one by accident. */
  private popupReady(): boolean {
    return this.state === 'dead' && this.sinceDeath >= RESTART_LOCK;
  }

  private restart(): void {
    if (!this.popupReady()) return;
    this.finishRun();
    void this.start();
  }

  private goToMenu(): void {
    if (!this.popupReady()) return;
    this.finishRun();
    // Clear the frozen field so the menu shows just the spinning hub.
    this.obstacles.length = 0;
    this.elapsed = 0;
    this.shapesCrossed = 0;
    this.tierIx = this.prevTierIx = 0;
    this.tierFade = 0;
    this.player.reset();
    this.showMenu();
  }

  /** Watch a rewarded ad; if it completes, resume the run where it ended. */
  private async continueRun(): Promise<void> {
    if (!this.popupReady() || this.continuesLeft <= 0) return;
    this.state = 'ad';
    this.popup.hidden = true;
    let result: Awaited<ReturnType<typeof ads.show>>;
    try {
      result = await ads.show();
    } catch {
      result = 'unavailable';
    }
    if (result === 'rewarded') {
      this.continuesLeft--;
      this.resume();
      return;
    }
    // No reward: back to the popup with a short explanation.
    this.state = 'dead';
    this.showPopup(result === 'skipped' ? 'Ad closed early, no continue.' : 'No ad available right now.');
  }

  private resume(): void {
    this.obstacles.length = 0; // clear the field so the restart point is fair
    this.spawner.resume(this.player.angle, this.elapsed);
    this.invuln = CONFIG.continueInvuln;
    this.flash = this.shake = 0;
    this.state = 'playing';
    this.popup.hidden = true;
    this.audio.unlock();
    this.audio.startMusic();
    this.audio.sfxStart();
  }

  private showMenu(): void {
    this.state = 'menu';
    this.popup.hidden = true;
    this.overlay.style.display = 'flex';
    this.titleEl.textContent = 'SPINOVA';
    this.msgEl.innerHTML =
      'Slide with ← / →, A / D, or hold a side of the screen.<br>' +
      'Line up with the gap. Space or tap to begin.';
    this.syncOverlay();
  }

  private showPopup(note = ''): void {
    this.overlay.style.display = 'none';
    this.goTime.innerHTML = `${this.elapsed.toFixed(2)}<small>s</small>`;
    this.goShapes.textContent = String(this.shapesCrossed);
    this.goBest.textContent =
      this.newBest ? `New best! · ${modeLabel(this.mode)}` : `Best ${this.best.toFixed(2)}s · ${modeLabel(this.mode)}`;
    this.goNote.textContent = note;
    const left = this.continuesLeft;
    this.btnContinue.disabled = left <= 0;
    this.continueSub.textContent = left > 0 ? `Watch an ad · ${left} left` : 'No continues left this run';
    this.popup.hidden = false;
    this.popupCard.focus({ preventScroll: true }); // Tab moves into the buttons
  }

  /** A run ended for good (Restart or Main menu from the popup). */
  private finishRun(): void {
    this.runsSinceAd++;
    save('orbit.runsSinceAd', String(this.runsSinceAd));
  }

  /**
   * Start the next run. After every `interstitialEvery` finished runs an ad
   * plays first; the run starts when it ends (or straight away if no ad is
   * available, so ads never block play).
   */
  private async start(): Promise<void> {
    if (this.runsSinceAd < CONFIG.interstitialEvery) {
      this.beginRun();
      return;
    }
    this.state = 'ad';
    this.popup.hidden = true;
    this.overlay.style.display = 'none';
    try {
      await ads.showInterstitial();
    } catch {
      /* treat as unavailable: just play */
    }
    this.runsSinceAd = 0;
    save('orbit.runsSinceAd', '0');
    this.beginRun();
  }

  private beginRun(): void {
    this.popup.hidden = true;
    this.continuesLeft = CONFIG.continuesPerRun;
    this.invuln = 0;
    this.obstacles.length = 0;
    this.elapsed = 0;
    this.shapesCrossed = 0;
    this.tierIx = this.prevTierIx = 0;
    this.tierFade = 0;
    this.fieldAngle = 0;
    this.flash = this.shake = this.nearGlow = 0;
    this.beatClock = 0;
    this.player.reset();
    this.spawner.reset(this.player.angle);
    this.state = 'playing';
    this.overlay.style.display = 'none';
    this.spinTarget = this.spinVel = 1;
    this.nextSpinFlip = SPEED_MODES[this.mode.speed].spinFlipEvery;
    this.audio.setTempo(this.difficulty(), SPEED_MODES[this.mode.speed].bpmBonus);
    this.audio.startMusic();
    this.audio.sfxStart();
  }

  private die(): void {
    this.flash = CONFIG.flashTime;
    this.shake = CONFIG.shakeTime;
    this.sinceDeath = 0;
    this.audio.sfxDeath();
    this.audio.stopMusic();
    // A run's time includes any continues; best time counts the whole run.
    this.newBest = this.elapsed > this.best;
    if (this.newBest) {
      this.best = this.elapsed;
      save(bestKey(this.mode), String(this.best));
    }
    this.state = 'dead';
    this.showPopup();
  }

  // --- Simulation -----------------------------------------------------------
  /** 0 at the start of a run, 1 at full difficulty. */
  private difficulty(): number {
    const s = SPEED_MODES[this.mode.speed];
    return s.difficultyFloor + (1 - s.difficultyFloor) * clamp(this.elapsed / s.rampSeconds, 0, 1);
  }

  /** Current palette tier and how far (0..1) the crossfade into it has gone. */
  private tier() {
    const tiers = CONFIG.tiers;
    const blend = 1 - clamp(this.tierFade / CONFIG.tierBlend, 0, 1);
    return { cur: tiers[this.tierIx % tiers.length], prev: tiers[this.prevTierIx % tiers.length], blend };
  }

  /** Step the palette every `tierShapes` shapes crossed. Walls already on
   *  screen take the new tier's colors so none match the new background. */
  private updateTier(): void {
    const ix = Math.floor(this.shapesCrossed / CONFIG.tierShapes);
    if (ix === this.tierIx) return;
    this.prevTierIx = this.tierIx;
    this.tierIx = ix;
    this.tierFade = CONFIG.tierBlend;
    const walls = this.tier().cur.walls;
    this.obstacles.forEach((o, i) => (o.color = walls[i % walls.length]));
  }

  private update(dt: number): void {
    if (this.flash > 0) this.flash -= dt;
    if (this.shake > 0) this.shake -= dt;
    if (this.nearGlow > 0) this.nearGlow -= dt;
    if (this.tierFade > 0) this.tierFade -= dt;
    if (this.invuln > 0 && this.state === 'playing') this.invuln -= dt;

    if (this.state !== 'playing') {
      this.sinceDeath += dt;
      this.fieldAngle += CONFIG.menuSpin * dt; // idle spin behind the menu
      return;
    }

    const speed = SPEED_MODES[this.mode.speed];
    const d = this.difficulty();
    this.elapsed += dt;
    // Spin reversals (Super Hyper): flip the target direction on a timer and
    // ease the actual spin toward it, so the field slows, stops, and turns back.
    if (speed.spinFlipEvery > 0 && this.elapsed >= this.nextSpinFlip) {
      this.spinTarget = -this.spinTarget;
      this.nextSpinFlip += speed.spinFlipEvery;
    }
    this.spinVel += (this.spinTarget - this.spinVel) * Math.min(1, CONFIG.spinFlipEase * dt);
    this.fieldAngle += CONFIG.fieldSpin * speed.spinMul * this.spinVel * dt;
    this.audio.setTempo(d, speed.bpmBonus);
    this.beatClock += (dt * this.audio.tempo) / 60;
    this.player.update(dt, this.input.direction(), speed.playerSpeedMul);

    const specs = this.spawner.update(dt, {
      elapsed: this.elapsed,
      difficulty: d,
      mode: this.mode,
      orbit: this.player.orbit,
      spawnR: this.spawnR,
      palette: this.tier().cur.walls,
    });
    for (const s of specs) {
      this.obstacles.push(new Obstacle(s.sides, s.rotation, s.gaps, s.shrink, s.color, this.spawnR));
    }

    for (const o of this.obstacles) o.update(dt);
    this.obstacles = this.obstacles.filter((o) => !o.dead);

    for (const o of this.obstacles) {
      const wasPassed = o.passed;
      const ev = o.step(this.player.angle, this.player.orbit);
      if (!wasPassed && o.passed) this.shapesCrossed++;
      if (ev === 'hit') {
        if (this.invuln > 0) continue; // just continued: walls pass through
        this.die();
        return;
      }
      if (ev === 'near' && this.invuln <= 0) {
        this.nearGlow = CONFIG.nearMissGlow;
        this.audio.sfxNearMiss();
      }
    }
    this.updateTier();
  }

  // --- Rendering ------------------------------------------------------------
  /** 1 on the beat, decaying toward 0. Uses the audio clock when it is live. */
  private beat(): number {
    if (this.state !== 'playing') return 0;
    if (this.audio.running) return this.audio.beatEnvelope();
    return Math.exp(-(this.beatClock % 1) * (60 / this.audio.tempo) * 9);
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = CONFIG.colors.bg;
    ctx.fillRect(0, 0, this.w, this.h);

    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      const amp = CONFIG.shakeAmp * (this.shake / CONFIG.shakeTime);
      sx = (Math.random() * 2 - 1) * amp;
      sy = (Math.random() * 2 - 1) * amp;
    }

    ctx.save();
    ctx.translate(this.cx + sx, this.cy + sy);
    const scale = CONFIG.zoom * (1 + this.beat() * CONFIG.pulseAmount);
    ctx.scale(scale, scale);
    ctx.rotate(this.fieldAngle);

    this.drawWedges(ctx);
    for (const o of this.obstacles) o.draw(ctx);
    this.drawHub(ctx);
    // Soft blink (about 4 Hz, never fully hidden) while invulnerable.
    const blink = this.invuln > 0 ? 0.55 + 0.45 * Math.cos(this.invuln * Math.PI * 8) : 1;
    this.player.draw(ctx, clamp(this.nearGlow / CONFIG.nearMissGlow, 0, 1), blink);
    ctx.restore();

    if (this.flash > 0) {
      const a = clamp(this.flash / CONFIG.flashTime, 0, 1) * CONFIG.flashMax;
      ctx.fillStyle = `rgba(255, 59, 107, ${a})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    if (this.state === 'playing') this.drawHud(ctx);
  }

  private drawWedges(ctx: CanvasRenderingContext2D): void {
    const { cur, prev, blend } = this.tier();
    const colA = mixHex(prev.wedgeA, cur.wedgeA, blend);
    const colB = mixHex(prev.wedgeB, cur.wedgeB, blend);
    const n = CONFIG.bgSectors;
    const r = this.spawnR + CONFIG.shakeAmp * 2;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      ctx.fillStyle = i % 2 ? colA : colB;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawHub(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = CONFIG.colors.hub;
    ctx.beginPath();
    ctx.arc(0, 0, this.hubR, 0, TAU);
    ctx.fill();
  }

  private drawHud(ctx: CanvasRenderingContext2D): void {
    const big = '600 34px "Chakra Petch", system-ui, sans-serif';
    const small = '500 14px "Chakra Petch", system-ui, sans-serif';
    const dim = 'rgba(232, 236, 255, 0.6)';
    const left = CONFIG.hudLeftInset; // clears the mute button in the top-left corner
    const right = this.w - 20;
    ctx.textBaseline = 'top';

    // Top-left: time survived and best time.
    ctx.textAlign = 'left';
    ctx.fillStyle = CONFIG.colors.text;
    ctx.font = big;
    ctx.fillText(this.elapsed.toFixed(2), left, 16);
    ctx.font = small;
    ctx.fillStyle = dim;
    ctx.fillText(`best ${this.best.toFixed(2)}`, left, 56);

    // Top-right: shapes crossed and the current mode.
    ctx.textAlign = 'right';
    ctx.fillStyle = CONFIG.colors.text;
    ctx.font = big;
    ctx.fillText(String(this.shapesCrossed), right, 16);
    ctx.font = small;
    ctx.fillStyle = dim;
    ctx.fillText('shapes', right, 56);
    ctx.fillText(modeLabel(this.mode), right, 76);
    ctx.textAlign = 'left';
  }

  // --- Main loop ------------------------------------------------------------
  private loop = (ts: number): void => {
    if (!this.lastTs) this.lastTs = ts;
    let dt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    dt = Math.min(dt, 0.1); // clamp big tab-switch gaps

    this.acc += dt;
    while (this.acc >= this.step) {
      this.update(this.step);
      this.acc -= this.step;
    }
    this.audio.tick(); // schedule upcoming beats on the audio clock
    this.render();
    requestAnimationFrame(this.loop);
  };

  run(): void {
    requestAnimationFrame(this.loop);
  }
}
