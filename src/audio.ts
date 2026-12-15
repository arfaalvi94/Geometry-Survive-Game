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
  /** Lead melody echo: input -> delay (dotted eighth, follows tempo) with
   *  darkening feedback -> music bus. */
  private echoIn!: GainNode;
  private echoDelay!: DelayNode;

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

      this.echoIn = ctx.createGain();
      this.echoDelay = ctx.createDelay(1);
      this.echoDelay.delayTime.value = AudioEngine.echoTime(this.bpm);
      const fbFilter = ctx.createBiquadFilter();
      fbFilter.type = 'lowpass';
      fbFilter.frequency.value = 2600;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.32;
      const wet = ctx.createGain();
      wet.gain.value = 0.35;
      this.echoIn.connect(this.echoDelay);
      this.echoDelay.connect(fbFilter).connect(feedback).connect(this.echoDelay);
      this.echoDelay.connect(wet).connect(this.musicBus);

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
    if (this.ctx) this.echoDelay.delayTime.setTargetAtTime(AudioEngine.echoTime(this.bpm), this.ctx.currentTime, 0.1);
  }

  /** Dotted-eighth echo (3/4 of a beat) in seconds. */
  private static echoTime(bpm: number): number {
    return 45 / bpm;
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
  // Uplifting A-minor loop: Am - F - C - G, one chord per bar (8 eighths).
  // Notes are MIDI numbers (69 = A4 = 440 Hz).
  private static readonly CHORDS = [
    { root: 33, arp: [57, 60, 64, 69] }, // Am
    { root: 29, arp: [53, 57, 60, 65] }, // F
    { root: 36, arp: [55, 60, 64, 67] }, // C
    { root: 31, arp: [55, 59, 62, 67] }, // G
  ];

  // 8-bar lead hook, one row per bar, one slot per eighth (null = rest).
  // Bars 1-4 ask, bars 5-8 answer and climb, the last bar resolves home.
  private static readonly MELODY: (number | null)[][] = [
    [76, null, 81, null, 79, 76, null, 74], // Am
    [72, null, null, 69, 72, null, 74, null], // F
    [76, null, 79, null, 76, 74, 72, null], // C
    [74, null, null, 71, 74, null, 79, null], // G
    [81, null, 79, 76, null, 79, 81, null], // Am
    [81, null, 77, null, 72, null, 77, 79], // F
    [79, null, 76, null, 72, null, 76, 79], // C
    [74, null, 71, null, 67, null, null, null], // G
  ];

  /** Bars of kick/bass/arp before the lead melody comes in. */
  private static readonly INTRO_BARS = 4;

  private static midi(n: number): number {
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  private scheduleEighth(i: number, t: number): void {
    const step = i % 8; // eighth within the bar
    const bar = Math.floor(i / 8);
    const chord = AudioEngine.CHORDS[bar % AudioEngine.CHORDS.length];
    const onBeat = step % 2 === 0;

    // Drums: four-on-the-floor kick, clap on 2 and 4, open-ish offbeat hats.
    if (onBeat) {
      this.kick(t);
      this.kickTimes.push(t);
    }
    if (step === 2 || step === 6) this.clap(t);
    this.hat(t, onBeat ? 0.03 : 0.075);

    // Pumping offbeat bass on the chord root, octave pop at the end of the bar.
    if (!onBeat) this.bass(t, AudioEngine.midi(chord.root + (step === 7 ? 12 : 0)));

    // Soft arpeggio climbing through the chord, every eighth.
    this.arp(t, AudioEngine.midi(chord.arp[step % chord.arp.length] + 12));

    // Lead hook after the intro.
    if (bar >= AudioEngine.INTRO_BARS) {
      const note = AudioEngine.MELODY[(bar - AudioEngine.INTRO_BARS) % AudioEngine.MELODY.length][step];
      if (note !== null) this.lead(t, AudioEngine.midi(note));
    }
  }

  private clap(t: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = this.noise;
    bp.type = 'bandpass';
    bp.frequency.value = 1500;
    bp.Q.value = 0.8;
    // Two quick hits then a short tail: reads as a hand clap.
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.04, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.016);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(bp).connect(g).connect(this.musicBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.18);
  }

  private arp(t: number, freq: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g).connect(this.musicBus);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  /** Bright pluck: two slightly detuned oscillators through a closing filter,
   *  sent to the echo for a melodic tail. */
  private lead(t: number, freq: number): void {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(5200, t);
    lp.frequency.exponentialRampToValueAtTime(1400, t + 0.25);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.085, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.03, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    lp.connect(g);
    g.connect(this.musicBus);
    g.connect(this.echoIn);
    for (const [type, cents] of [['square', -7], ['sawtooth', 7]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = cents;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + 0.34);
    }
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
