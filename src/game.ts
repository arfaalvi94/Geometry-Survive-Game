import { CONFIG, SPEED_MODES } from './config';
import type { Mode } from './config';
import { TAU, clamp, mixHex } from './geometry';
import { Input } from './input';
import { Player } from './player';
import { Obstacle } from './obstacle';
import { Spawner } from './spawner';
import { AudioEngine } from './audio';

type State = 'menu' | 'playing' | 'dead';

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

const bestKey = (m: Mode) => `orbit.best.${m.shapes}.${m.speed}`;
const modeLabel = (m: Mode) =>
  `${m.shapes === 'circles' ? 'Circles' : 'Mixed'} · ${m.speed === 'hyper' ? 'Hyper' : 'Normal'}`;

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
  private mode: Mode = { shapes: 'mixed', speed: 'normal' };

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
  private best = 0;
  private fieldAngle = 0;
  private sinceDeath = 0;
  private beatClock = 0; // fallback beat phase when audio is unavailable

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

    this.loadMode();

    this.input.onStart = () => this.onStartPressed();
    this.input.onToggleShapes = () =>
      this.setMode({ shapes: this.mode.shapes === 'circles' ? 'mixed' : 'circles' });
    this.input.onToggleSpeed = () => this.setMode({ speed: this.mode.speed === 'hyper' ? 'normal' : 'hyper' });
    this.input.onToggleMute = () => this.toggleMute();

    // Listen on window, not the canvas: the #overlay div sits on top of the
    // canvas on the menu/dead screens and would swallow canvas clicks.
    window.addEventListener('pointerdown', () => this.onStartPressed());
    window.addEventListener('resize', () => this.resize());

    // UI buttons must not start the game or steer the dot.
    const stop = (e: Event) => e.stopPropagation();
    for (const b of this.modeButtons) {
      b.addEventListener('pointerdown', stop);
      b.addEventListener('click', () => {
        if (b.dataset.shapes) this.setMode({ shapes: b.dataset.shapes as Mode['shapes'] });
        if (b.dataset.speed) this.setMode({ speed: b.dataset.speed as Mode['speed'] });
      });
    }
    this.muteBtn.addEventListener('pointerdown', stop);
    this.muteBtn.addEventListener('click', () => this.toggleMute());
    this.syncMuteButton();

    this.resize();
    this.showMenu();
  }

  // --- Modes & persistence ---------------------------------------------------
  private loadMode(): void {
    try {
      const saved = JSON.parse(load('orbit.mode') ?? 'null') as Partial<Mode> | null;
      if (saved?.shapes === 'circles' || saved?.shapes === 'mixed') this.mode.shapes = saved.shapes;
      if (saved?.speed === 'normal' || saved?.speed === 'hyper') this.mode.speed = saved.speed;
    } catch {
      /* corrupt value: keep defaults */
    }
    // One-time migration: the old single best time becomes Mixed + Normal.
    const legacy = load('orbit.best');
    const target = bestKey({ shapes: 'mixed', speed: 'normal' });
    if (legacy !== null && load(target) === null) save(target, legacy);
    this.best = this.bestFor(this.mode);
  }

  private bestFor(m: Mode): number {
    return Number(load(bestKey(m)) ?? 0) || 0;
  }

  private setMode(change: Partial<Mode>): void {
    if (this.state === 'playing') return;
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
      const on = b.dataset.shapes ? b.dataset.shapes === this.mode.shapes : b.dataset.speed === this.mode.speed;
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
    this.spawnR = Math.hypot(this.w, this.h) / 2 + CONFIG.wallThickness;
  }

  // --- State transitions ----------------------------------------------------
  private onStartPressed(): void {
    this.audio.unlock(); // any gesture may unlock audio
    if (this.state === 'menu' || (this.state === 'dead' && this.sinceDeath >= RESTART_LOCK)) this.start();
  }

  private showMenu(): void {
    this.state = 'menu';
    this.overlay.style.display = 'flex';
    this.titleEl.textContent = 'ORBIT';
    this.msgEl.innerHTML =
      'Slide with ← / →, A / D, or hold a side of the screen.<br>' +
      'Line up with the gap. Space or tap to begin.';
    this.syncOverlay();
  }

  private showDead(): void {
    this.state = 'dead';
    this.overlay.style.display = 'flex';
    this.titleEl.textContent = 'You drifted';
    this.msgEl.innerHTML = `Lasted ${this.elapsed.toFixed(2)}s.<br>Space or tap to try again.`;
    this.syncOverlay();
  }

  private start(): void {
    this.obstacles.length = 0;
    this.elapsed = 0;
    this.fieldAngle = 0;
    this.flash = this.shake = this.nearGlow = 0;
    this.beatClock = 0;
    this.player.reset();
    this.spawner.reset(this.player.angle);
    this.state = 'playing';
    this.overlay.style.display = 'none';
    this.audio.setTempo(0, SPEED_MODES[this.mode.speed].bpmBonus);
    this.audio.startMusic();
    this.audio.sfxStart();
  }

  private die(): void {
    this.flash = CONFIG.flashTime;
    this.shake = CONFIG.shakeTime;
    this.sinceDeath = 0;
    this.audio.sfxDeath();
    this.audio.stopMusic();
    if (this.elapsed > this.best) {
      this.best = this.elapsed;
      save(bestKey(this.mode), String(this.best));
    }
    this.showDead();
  }

  // --- Simulation -----------------------------------------------------------
  /** 0 at the start of a run, 1 at full difficulty. */
  private difficulty(): number {
    return clamp(this.elapsed / SPEED_MODES[this.mode.speed].rampSeconds, 0, 1);
  }

  /** Current palette tier and how far (0..1) the crossfade into it has gone. */
  private tier() {
    const tiers = CONFIG.tiers;
    const ix = Math.floor(this.elapsed / CONFIG.tierSeconds);
    const blend = ix === 0 ? 1 : clamp((this.elapsed - ix * CONFIG.tierSeconds) / CONFIG.tierBlend, 0, 1);
    return { cur: tiers[ix % tiers.length], prev: tiers[(ix - 1 + tiers.length) % tiers.length], blend };
  }

  private update(dt: number): void {
    if (this.flash > 0) this.flash -= dt;
    if (this.shake > 0) this.shake -= dt;
    if (this.nearGlow > 0) this.nearGlow -= dt;

    if (this.state !== 'playing') {
      this.sinceDeath += dt;
      this.fieldAngle += CONFIG.menuSpin * dt; // idle spin behind the menu
      return;
    }

    const speed = SPEED_MODES[this.mode.speed];
    const d = this.difficulty();
    this.elapsed += dt;
    this.fieldAngle += CONFIG.fieldSpin * speed.spinMul * dt;
    this.audio.setTempo(d, speed.bpmBonus);
    this.beatClock += (dt * this.audio.tempo) / 60;
    this.player.update(dt, this.input.direction());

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
      const ev = o.step(this.player.angle, this.player.orbit);
      if (ev === 'hit') {
        this.die();
        return;
      }
      if (ev === 'near') {
        this.nearGlow = CONFIG.nearMissGlow;
        this.audio.sfxNearMiss();
      }
    }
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
    const pulse = 1 + this.beat() * CONFIG.pulseAmount;
    ctx.scale(pulse, pulse);
    ctx.rotate(this.fieldAngle);

    this.drawWedges(ctx);
    for (const o of this.obstacles) o.draw(ctx);
    this.drawHub(ctx);
    this.player.draw(ctx, clamp(this.nearGlow / CONFIG.nearMissGlow, 0, 1));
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
    ctx.textBaseline = 'top';
    ctx.textAlign = 'right';
    ctx.fillStyle = CONFIG.colors.text;
    ctx.font = '600 34px "Chakra Petch", system-ui, sans-serif';
    ctx.fillText(this.elapsed.toFixed(2), this.w - 20, 16);
    ctx.font = '500 14px "Chakra Petch", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(232, 236, 255, 0.6)';
    ctx.fillText(`best ${this.best.toFixed(2)}`, this.w - 20, 56);
    ctx.fillText(modeLabel(this.mode), this.w - 20, 76);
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
