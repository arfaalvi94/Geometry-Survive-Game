import { CONFIG } from './config';

/**
 * Synth-pulse soundtrack and SFX, generated live with Web Audio (no files).
 *
 * The beat is scheduled ahead on the audio clock (lookahead scheduler) and the
 * game reads `beatEnvelope()` to pulse the field exactly on the kick. Muting
 * only silences output; the beat clock keeps running so visuals stay in sync.
 *
 * Browsers only allow audio after a user gesture, so `unlock()` is called from
 * the first key press / tap.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noise!: AudioBuffer;

  muted = false;
  private playing = false;
  private bpm: number = CONFIG.bpmBase;
  private nextNoteTime = 0; // audio-clock time of the next eighth note
  private eighth = 0; // eighth-note counter
  private kickTimes: number[] = []; // scheduled kick times, for the visual pulse

  constructor() {
    try {
      this.muted = localStorage.getItem('orbit.muted') === '1';
    } catch {
      /* storage unavailable: default unmuted */
    }
  }

  /** True while the beat is being scheduled on a live audio clock. */
  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running' && this.playing;
  }

  get tempo(): number {
    return this.bpm;
  }

  /** Create/resume the context. Safe to call on every gesture. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : CONFIG.masterVolume;
      this.master.connect(ctx.destination);

      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 18000;
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.8;
      this.musicBus.connect(this.musicFilter).connect(this.master);

      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.master);

      const len = ctx.sampleRate; // 1 s of white noise, reused for hats/crash
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem('orbit.muted', this.muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : CONFIG.masterVolume, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  /** Tempo follows difficulty (0..1); Hyper adds a few BPM. */
  setTempo(difficulty: number, bpmBonus: number): void {
    this.bpm = CONFIG.bpmBase + (CONFIG.bpmMax - CONFIG.bpmBase) * difficulty + bpmBonus;
  }

  startMusic(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.playing = true;
    this.eighth = 0;
    this.kickTimes.length = 0;
    this.nextNoteTime = ctx.currentTime + 0.06;
    this.musicFilter.frequency.cancelScheduledValues(ctx.currentTime);
    this.musicFilter.frequency.setTargetAtTime(18000, ctx.currentTime, 0.05);
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(0.8, ctx.currentTime, 0.05);
  }

  /** On death: muffle and fade the music rather than cutting it. */
  stopMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    this.playing = false;
    this.musicFilter.frequency.setTargetAtTime(220, ctx.currentTime, 0.08);
    this.musicBus.gain.setTargetAtTime(0, ctx.currentTime + 0.25, 0.25);
  }

  /** Call once per frame: schedules notes falling inside the lookahead window. */
  tick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    const lookahead = 0.12;
    // If the tab stalled, skip ahead instead of firing a burst of old notes.
    if (this.nextNoteTime < ctx.currentTime - 0.2) this.nextNoteTime = ctx.currentTime + 0.02;
    while (this.nextNoteTime < ctx.currentTime + lookahead) {
      this.scheduleEighth(this.eighth, this.nextNoteTime);
      this.nextNoteTime += 30 / this.bpm; // eighth note
      this.eighth++;
    }
    const cutoff = ctx.currentTime - 2;
    while (this.kickTimes.length && this.kickTimes[0] < cutoff) this.kickTimes.shift();
  }

  /** 1 right on a kick, decaying toward 0 before the next. 0 when silent/not started. */
  beatEnvelope(): number {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return 0;
    const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    let last = -Infinity;
    for (const t of this.kickTimes) if (t <= now) last = t;
    if (last === -Infinity) return 0;
    return Math.exp(-(now - last) * 9);
  }

  // --- Music ----------------------------------------------------------------
  // A-minor bass line, one root note per bar: A, A, F, G.
  private static readonly BASS = [55, 55, 43.65, 49];

  private scheduleEighth(i: number, t: number): void {
    const onBeat = i % 2 === 0;
    if (onBeat) {
      this.kick(t);
      this.kickTimes.push(t);
    } else {
      const bar = Math.floor(i / 8) % AudioEngine.BASS.length;
      this.bass(t, AudioEngine.BASS[bar] * (i % 8 === 7 ? 2 : 1));
    }
    this.hat(t, onBeat ? 0.035 : 0.07);
  }

  private kick(t: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g).connect(this.musicBus);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  private bass(t: number, freq: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(200, t + 0.16);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(lp).connect(g).connect(this.musicBus);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  private hat(t: number, level: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    const hp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = this.noise;
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src.connect(hp).connect(g).connect(this.musicBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.05);
  }

  // --- SFX ------------------------------------------------------------------
  /** Rising sweep when a run begins. */
  sfxStart(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.22);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  /** Two quick bright notes for a near miss. */
  sfxNearMiss(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    [1318.5, 1760].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      const s = t + i * 0.05;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.12, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.12);
      osc.connect(g).connect(this.sfxBus);
      osc.start(s);
      osc.stop(s + 0.14);
    });
  }

  /** Noise crash with a falling tone. */
  sfxDeath(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = this.noise;
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.6);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    src.connect(lp).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.72);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.5);
    og.gain.setValueAtTime(0.18, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(og).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.57);
  }
}
