/** Procedural Web Audio: engine, tyre/wind, rain ambience and UI/delivery stings. No sample files. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private windGain: GainNode | null = null;
  private skidGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private paused = false;
  private started = false;
  private engineOn = false;

  constructor(muted = false) {
    this.muted = muted;
  }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(ctx.destination);

      // white noise buffer
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // ---- Engine ----
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.Q.value = 1.1;
      this.engineFilter.frequency.value = 420;
      this.engineGain.connect(this.engineFilter).connect(this.master);

      this.oscA = ctx.createOscillator();
      this.oscA.type = 'sawtooth';
      this.oscA.frequency.value = 55;
      const gA = ctx.createGain(); gA.gain.value = 0.5;
      this.oscA.connect(gA).connect(this.engineGain);

      this.oscB = ctx.createOscillator();
      this.oscB.type = 'square';
      this.oscB.frequency.value = 27.5;
      const gB = ctx.createGain(); gB.gain.value = 0.22;
      this.oscB.connect(gB).connect(this.engineGain);

      this.oscSub = ctx.createOscillator();
      this.oscSub.type = 'triangle';
      this.oscSub.frequency.value = 110;
      const gS = ctx.createGain(); gS.gain.value = 0.25;
      this.oscSub.connect(gS).connect(this.engineGain);

      this.oscA.start(); this.oscB.start(); this.oscSub.start();

      // ---- Wind / road noise ----
      const wind = ctx.createBufferSource();
      wind.buffer = buf; wind.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass'; windFilter.frequency.value = 520; windFilter.Q.value = 0.6;
      this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
      wind.connect(windFilter).connect(this.windGain).connect(this.master);
      wind.start();

      // ---- Tyre skid ----
      const skid = ctx.createBufferSource();
      skid.buffer = buf; skid.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass'; skidFilter.frequency.value = 1650; skidFilter.Q.value = 2.2;
      this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
      skid.connect(skidFilter).connect(this.skidGain).connect(this.master);
      skid.start();

      // ---- Weather ambience ----
      const rain = ctx.createBufferSource();
      rain.buffer = buf; rain.loop = true;
      const rainHP = ctx.createBiquadFilter();
      rainHP.type = 'highpass'; rainHP.frequency.value = 900;
      const rainLP = ctx.createBiquadFilter();
      rainLP.type = 'lowpass'; rainLP.frequency.value = 5200;
      this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
      rain.connect(rainHP).connect(rainLP).connect(this.rainGain).connect(this.master);
      rain.start();

      this.started = true;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      this.started = false;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.04);
    }
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (this.ctx && this.paused) {
      this.engineGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      this.skidGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  /** Start/refresh weather ambience for the current city. */
  setWeather(intensity: number) {
    if (!this.ctx || !this.rainGain) return;
    const target = Math.min(0.11, Math.max(0, intensity) * 0.055);
    this.rainGain.gain.setTargetAtTime(this.paused || this.muted ? 0 : target, this.ctx.currentTime, 0.6);
  }

  stopEngine() {
    this.engineOn = false;
    if (this.ctx && this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      this.windGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      this.skidGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  /** Called every frame while driving. */
  updateEngine(speedMs: number, throttle: number, braking: boolean, slip: number, offroad: boolean, active: boolean) {
    if (!this.ctx || !this.started) return;
    const t = this.ctx.currentTime;
    if (!active || this.paused) {
      this.engineGain?.gain.setTargetAtTime(0, t, 0.07);
      this.windGain?.gain.setTargetAtTime(0, t, 0.1);
      this.skidGain?.gain.setTargetAtTime(0, t, 0.05);
      this.engineOn = false;
      return;
    }
    this.engineOn = true;
    const kmh = Math.abs(speedMs) * 3.6;
    // 5-speed gearbox simulation for RPM flavour
    const gears = [0, 26, 52, 80, 110, 160];
    let gear = 0;
    while (gear < gears.length - 2 && kmh > gears[gear + 1]) gear++;
    const lo = gears[gear], hi = gears[gear + 1];
    let rpmNorm = (kmh - lo) / (hi - lo); // 0..1
    if (kmh < 2) rpmNorm = 0.08 + throttle * 0.42;
    rpmNorm = Math.max(0.06, Math.min(1.05, rpmNorm));
    const baseFreq = 46 + rpmNorm * 138 + throttle * 8;
    if (this.oscA) this.oscA.frequency.setTargetAtTime(baseFreq, t, 0.045);
    if (this.oscB) this.oscB.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.05);
    if (this.oscSub) this.oscSub.frequency.setTargetAtTime(baseFreq * 2.005, t, 0.045);
    if (this.engineFilter) this.engineFilter.frequency.setTargetAtTime(280 + rpmNorm * 720 + throttle * 480, t, 0.06);
    const gain = 0.038 + throttle * 0.032 + rpmNorm * 0.02 + (braking ? 0.008 : 0);
    this.engineGain?.gain.setTargetAtTime(gain, t, 0.06);
    const wind = Math.min(0.09, (kmh / 130) ** 1.6 * 0.1 + (offroad ? 0.05 : 0));
    this.windGain?.gain.setTargetAtTime(wind, t, 0.1);
    const skid = Math.min(0.085, Math.max(0, slip) * 0.016);
    this.skidGain?.gain.setTargetAtTime(skid, t, 0.04);
  }

  private now(): number | null {
    if (!this.ctx || !this.started) return null;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx.currentTime;
  }

  private tone(freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine', slideTo?: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(this.master);
    o.start(start);
    o.stop(start + dur + 0.03);
  }

  private noiseBurst(start: number, dur: number, gain: number, filterType: BiquadFilterType, freq: number, q = 0.8) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(start, Math.random());
    src.stop(start + dur + 0.03);
  }

  click() {
    const t = this.now(); if (t == null) return;
    this.tone(520, t, 0.05, 0.04, 'triangle', 700);
  }
  select() {
    const t = this.now(); if (t == null) return;
    this.tone(420, t, 0.08, 0.045, 'sine', 630);
  }
  beep(high = false) {
    const t = this.now(); if (t == null) return;
    this.tone(high ? 880 : 440, t, high ? 0.28 : 0.14, 0.075, 'triangle');
  }
  chime() {
    const t = this.now(); if (t == null) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f, t + i * 0.085, 0.45, 0.075, 'sine');
      this.tone(f * 2, t + i * 0.085, 0.25, 0.02, 'triangle');
    });
  }
  fanfare() {
    const t = this.now(); if (t == null) return;
    const seq: [number, number][] = [[523.25, 0], [659.25, 0.12], [783.99, 0.24], [1046.5, 0.36], [783.99, 0.54], [1046.5, 0.66], [1318.5, 0.8]];
    for (const [f, off] of seq) {
      this.tone(f, t + off, 0.55, 0.08, 'triangle');
      this.tone(f / 2, t + off, 0.4, 0.03, 'sine');
    }
  }
  /** Short doppler-ish whoosh for near misses. */
  whoosh() {
    const t = this.now(); if (t == null || !this.ctx || !this.master || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(220, t);
    f.frequency.exponentialRampToValueAtTime(1250, t + 0.16);
    f.frequency.exponentialRampToValueAtTime(280, t + 0.34);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.4);
  }

  crash(intensity = 1) {
    const t = this.now(); if (t == null) return;
    const k = Math.min(1, Math.max(0.25, intensity));
    this.noiseBurst(t, 0.22, 0.22 * k, 'lowpass', 380);
    this.tone(90, t, 0.18, 0.12 * k, 'sine', 45);
  }
  splash() {
    const t = this.now(); if (t == null) return;
    this.noiseBurst(t, 0.55, 0.16, 'lowpass', 950);
    this.noiseBurst(t + 0.05, 0.4, 0.08, 'highpass', 1400);
    this.tone(260, t, 0.25, 0.05, 'sine', 90);
  }
  stamp() {
    const t = this.now(); if (t == null) return;
    this.noiseBurst(t, 0.09, 0.18, 'lowpass', 260);
    this.tone(140, t, 0.16, 0.14, 'sine', 70);
  }
}
