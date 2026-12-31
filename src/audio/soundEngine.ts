/**
 * Full procedural Web Audio API soundscape for Ridge 9 (zero external audio files).
 * Routed through a master DynamicsCompressorNode -> master GainNode so nothing clips.
 *
 * Includes:
 * - Dynamic gusting wind (muffled cozy low-pass indoors vs open crisp air on catwalk)
 * - Night forest bed (distant lake lapping + rhythmic crickets) that drops to DEAD SILENCE
 *   when stalking_figure draws close or 2+ anomalies are active
 * - Rain loop (crisp outdoor patter vs warm rain-on-tin-roof rumble indoors)
 * - Delayed rolling valley thunder after lightning flashes
 * - Eerie rising low drone when anomaly stack >= 2 & power surge electrical hum
 * - Tactile SFX: wooden footsteps (+ subtle creaks), binoculars click, searchlight clunk,
 *   thermal phosphor hum/beep, radio static + squelch, dispatch tone, breaker snap, dawn chord
 */
export interface AmbienceState {
  insideCabin: boolean;
  windStrength: number; // 0.2..1.8
  rainIntensity: number; // 0..1
  isNight: boolean;
  activeAnomalyCount: number;
  stalkerStage: number; // -1 if inactive
  thermalOn: boolean;
  powerOnline: boolean;
  surgeActive: boolean;
  elapsedTime: number;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  private masterVolume = 0.72;
  private muted = false;

  // Continuous ambience nodes
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainOutdoorGain: GainNode | null = null;
  private rainIndoorGain: GainNode | null = null;
  private lakeGain: GainNode | null = null;
  private cricketGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOscA: OscillatorNode | null = null;
  private droneOscB: OscillatorNode | null = null;
  private surgeHumGain: GainNode | null = null;
  private thermalHumGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private cricketTimer = 0;
  private pendingThunders: number[] = [];

  public isMuted(): boolean {
    return this.muted;
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.06);
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
    } catch {
      return;
    }

    // Master limiter / compressor + gain bus
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.008;
    comp.release.value = 0.18;

    const master = this.ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterVolume;

    comp.connect(master);
    master.connect(this.ctx.destination);
    this.compressor = comp;
    this.masterGain = master;

    this.createNoiseBuffers();
    this.startAmbienceLoops();
  }

  private createNoiseBuffers(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = sr * 4;

    // White noise buffer for rain patter, radio static & crisp hiss
    const white = this.ctx.createBuffer(1, len, sr);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wd[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = white;

    // Smooth brown/pink noise buffer for mountain wind, thunder & tin-roof rain
    const brown = this.ctx.createBuffer(1, len, sr);
    const bd = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.025 * w) / 1.025;
      bd[i] = last * 2.6;
    }
    this.brownBuffer = brown;
  }

  private startAmbienceLoops(): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer || !this.brownBuffer) return;

    // 1. Dynamic Wind Loop (low-pass muffled indoors vs open crisp outdoors)
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.brownBuffer;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.4;
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.06;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.compressor);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // 2. Rain Outdoor Crisp Patter
    const rainOutSrc = this.ctx.createBufferSource();
    rainOutSrc.buffer = this.noiseBuffer;
    rainOutSrc.loop = true;
    const rainOutFilt = this.ctx.createBiquadFilter();
    rainOutFilt.type = 'bandpass';
    rainOutFilt.frequency.value = 2400;
    rainOutFilt.Q.value = 0.55;
    const rainOutGain = this.ctx.createGain();
    rainOutGain.gain.value = 0;
    rainOutSrc.connect(rainOutFilt);
    rainOutFilt.connect(rainOutGain);
    rainOutGain.connect(this.compressor);
    rainOutSrc.start();
    this.rainOutdoorGain = rainOutGain;

    // 3. Rain Indoor Tin-Roof Muffled Rumble
    const rainInSrc = this.ctx.createBufferSource();
    rainInSrc.buffer = this.brownBuffer;
    rainInSrc.loop = true;
    const rainInFilt = this.ctx.createBiquadFilter();
    rainInFilt.type = 'lowpass';
    rainInFilt.frequency.value = 460;
    const rainInGain = this.ctx.createGain();
    rainInGain.gain.value = 0;
    rainInSrc.connect(rainInFilt);
    rainInFilt.connect(rainInGain);
    rainInGain.connect(this.compressor);
    rainInSrc.start();
    this.rainIndoorGain = rainInGain;

    // 4. Distant Lake Lapping Bed
    const lakeSrc = this.ctx.createBufferSource();
    lakeSrc.buffer = this.brownBuffer;
    lakeSrc.loop = true;
    const lakeFilt = this.ctx.createBiquadFilter();
    lakeFilt.type = 'bandpass';
    lakeFilt.frequency.value = 180;
    lakeFilt.Q.value = 0.9;
    const lakeGain = this.ctx.createGain();
    lakeGain.gain.value = 0.02;
    lakeSrc.connect(lakeFilt);
    lakeFilt.connect(lakeGain);
    lakeGain.connect(this.compressor);
    lakeSrc.start();
    this.lakeGain = lakeGain;

    // 5. Night Crickets Master Gain (individual chirps scheduled smoothly)
    const cGain = this.ctx.createGain();
    cGain.gain.value = 0.0;
    cGain.connect(this.compressor);
    this.cricketGain = cGain;

    // 6. Eerie Anomaly Tension Drone (fades in when 2+ anomalies or stalker active)
    const droneOscA = this.ctx.createOscillator();
    const droneOscB = this.ctx.createOscillator();
    droneOscA.type = 'sawtooth';
    droneOscB.type = 'triangle';
    droneOscA.frequency.value = 51.9; // low G#
    droneOscB.frequency.value = 55.0; // tense minor-second beat
    const droneFilt = this.ctx.createBiquadFilter();
    droneFilt.type = 'lowpass';
    droneFilt.frequency.value = 165;
    const droneGain = this.ctx.createGain();
    droneGain.gain.value = 0;
    droneOscA.connect(droneFilt);
    droneOscB.connect(droneFilt);
    droneFilt.connect(droneGain);
    droneGain.connect(this.compressor);
    droneOscA.start();
    droneOscB.start();
    this.droneOscA = droneOscA;
    this.droneOscB = droneOscB;
    this.droneGain = droneGain;

    // 7. Power Surge Electrical Buzz
    const surgeOsc = this.ctx.createOscillator();
    surgeOsc.type = 'sawtooth';
    surgeOsc.frequency.value = 60;
    const surgeFilt = this.ctx.createBiquadFilter();
    surgeFilt.type = 'bandpass';
    surgeFilt.frequency.value = 180;
    surgeFilt.Q.value = 2.0;
    const surgeGain = this.ctx.createGain();
    surgeGain.gain.value = 0;
    surgeOsc.connect(surgeFilt);
    surgeFilt.connect(surgeGain);
    surgeGain.connect(this.compressor);
    surgeOsc.start();
    this.surgeHumGain = surgeGain;

    // 8. Thermal / Night-Vision Phosphor Hum
    const thOsc = this.ctx.createOscillator();
    thOsc.type = 'sine';
    thOsc.frequency.value = 392;
    const thGain = this.ctx.createGain();
    thGain.gain.value = 0;
    thOsc.connect(thGain);
    thGain.connect(this.compressor);
    thOsc.start();
    this.thermalHumGain = thGain;
  }

  public updateAmbience(dt: number, state: AmbienceState): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Gusting wind swell modulated indoors vs outdoors
    const gust = 0.78 + 0.22 * Math.sin(state.elapsedTime * 0.42) + 0.14 * Math.sin(state.elapsedTime * 1.15);
    const windVol = (0.025 + state.windStrength * 0.068) * gust * (state.insideCabin ? 0.58 : 1.0);
    const windCutoff = state.insideCabin
      ? 240 + state.windStrength * 110
      : 520 + state.windStrength * 640;

    this.windGain?.gain.setTargetAtTime(windVol, now, 0.22);
    this.windFilter?.frequency.setTargetAtTime(windCutoff, now, 0.25);

    // Rain loop split between crisp outdoor patter & muffled tin-roof indoor rumble
    const outVol = state.rainIntensity * (state.insideCabin ? 0.015 : 0.115);
    const inVol = state.rainIntensity * (state.insideCabin ? 0.13 : 0.018);
    this.rainOutdoorGain?.gain.setTargetAtTime(outVol, now, 0.25);
    this.rainIndoorGain?.gain.setTargetAtTime(inVol, now, 0.25);

    // Uncanny forest DEAD SILENCE when stalking_figure closes in or 2+ anomalies active!
    const eerieSilence = state.activeAnomalyCount >= 2 || state.stalkerStage >= 1;
    const lapTarget = eerieSilence
      ? 0.0
      : (0.022 + 0.012 * Math.sin(state.elapsedTime * 0.55)) * (state.insideCabin ? 0.45 : 1.0);
    this.lakeGain?.gain.setTargetAtTime(lapTarget, now, 0.35);

    const cricketTarget =
      state.isNight && !eerieSilence && state.rainIntensity < 0.25
        ? (state.insideCabin ? 0.014 : 0.036)
        : 0.0;
    this.cricketGain?.gain.setTargetAtTime(cricketTarget, now, 0.4);

    if (cricketTarget > 0.004) {
      this.cricketTimer -= dt;
      if (this.cricketTimer <= 0) {
        this.cricketTimer = 0.65 + Math.random() * 0.55;
        this.triggerCricketChirp();
      }
    }

    // Eerie rising drone on anomaly stack >= 2 or active stalker
    const threatLevel = state.stalkerStage >= 1 ? 0.72 : state.activeAnomalyCount >= 2 ? 0.5 : 0;
    this.droneGain?.gain.setTargetAtTime(threatLevel * 0.10, now, 0.8);
    if (threatLevel > 0) {
      this.droneOscA?.frequency.setTargetAtTime(51.9 + threatLevel * 5.0, now, 1.0);
      this.droneOscB?.frequency.setTargetAtTime(55.0 + threatLevel * 6.5, now, 1.0);
    }

    // Power surge buzz & thermal hum
    this.surgeHumGain?.gain.setTargetAtTime(state.surgeActive || !state.powerOnline ? 0.022 : 0, now, 0.15);
    this.thermalHumGain?.gain.setTargetAtTime(state.thermalOn ? 0.007 : 0, now, 0.12);
  }

  private triggerCricketChirp(): void {
    if (!this.ctx || !this.cricketGain) return;
    const now = this.ctx.currentTime;
    const freq = 3950 + Math.random() * 480;
    for (let p = 0; p < 3; p++) {
      const start = now + p * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.28, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.042);
      osc.connect(g);
      g.connect(this.cricketGain);
      osc.start(start);
      osc.stop(start + 0.05);
    }
  }

  public scheduleThunder(delaySec: number, strength: number): void {
    if (!this.ctx || !this.compressor || !this.brownBuffer) return;
    const tId = window.setTimeout(() => {
      const idx = this.pendingThunders.indexOf(tId);
      if (idx >= 0) this.pendingThunders.splice(idx, 1);
      this.playThunderRoll(strength);
    }, Math.max(0, delaySec * 1000));
    this.pendingThunders.push(tId);
  }

  private playThunderRoll(strength: number): void {
    if (!this.ctx || !this.compressor || !this.brownBuffer) return;
    const now = this.ctx.currentTime;
    const dur = 3.2 + strength * 2.2;

    const src = this.ctx.createBufferSource();
    src.buffer = this.brownBuffer;
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(220 + strength * 140, now);
    filt.frequency.exponentialRampToValueAtTime(68, now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.36 * strength, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.14 * strength, now + 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.compressor);
    src.start(now);
    src.stop(now + dur + 0.1);
  }

  public playFootstep(insideCabin: boolean): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Warm hollow wooden plank thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = insideCabin ? 105 + Math.random() * 24 : 135 + Math.random() * 32;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.065);
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.08);

    // Subtle scuff noise
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const nFilt = this.ctx.createBiquadFilter();
    nFilt.type = 'bandpass';
    nFilt.frequency.value = insideCabin ? 680 : 1150;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.024, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    nSrc.connect(nFilt);
    nFilt.connect(nGain);
    nGain.connect(this.compressor);
    nSrc.start(now);
    nSrc.stop(now + 0.06);

    // Occasional subtle wooden cabin floorboard creak
    if (insideCabin && Math.random() < 0.18) {
      const creak = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      creak.type = 'sawtooth';
      const f = 220 + Math.random() * 140;
      creak.frequency.setValueAtTime(f, now + 0.03);
      creak.frequency.linearRampToValueAtTime(f * 0.78, now + 0.19);
      const cf = this.ctx.createBiquadFilter();
      cf.type = 'bandpass';
      cf.frequency.value = 520;
      cf.Q.value = 6.0;
      cg.gain.setValueAtTime(0.0001, now + 0.03);
      cg.gain.linearRampToValueAtTime(0.015, now + 0.06);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
      creak.connect(cf);
      cf.connect(cg);
      cg.connect(this.compressor);
      creak.start(now + 0.03);
      creak.stop(now + 0.22);
    }
  }

  public playToggleClick(on: boolean): void {
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 520 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 190 : 140, now + 0.045);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playBinocularsClick(zoomingIn: boolean): void {
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(zoomingIn ? 880 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(zoomingIn ? 420 : 280, now + 0.025);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playThermalToggle(on: boolean): void {
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(on ? 540 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 1180 : 290, now + 0.11);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playRadioOpen(): void {
    this.playRadioSquelch(0.08);
  }

  public playRadioTransmit(): void {
    this.playRadioSquelch(0.22);
  }

  private playRadioSquelch(duration: number): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 1850;
    filt.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.compressor);
    src.start(now);
    src.stop(now + duration + 0.02);

    // Crisp squelch chirp
    const beep = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    beep.type = 'sine';
    beep.frequency.setValueAtTime(1420, now);
    bg.gain.setValueAtTime(0.045, now);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    beep.connect(bg);
    bg.connect(this.compressor);
    beep.start(now);
    beep.stop(now + 0.05);
  }

  public playRadioReply(confirmed: boolean): void {
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    const freqs = confirmed ? [660, 880] : [330, 247];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.compressor) return;
      const t = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.075, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }

  public playBreakerSnap(online: boolean): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(online ? 160 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.12);

    const clunk = this.ctx.createBufferSource();
    clunk.buffer = this.noiseBuffer;
    const cf = this.ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 920;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.12, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    clunk.connect(cf);
    cf.connect(cg);
    cg.connect(this.compressor);
    clunk.start(now);
    clunk.stop(now + 0.05);
  }

  public playDawnChord(): void {
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    // Warm peaceful major-9th sunrise chord (F - A - C - E - G)
    const notes = [174.61, 220.0, 261.63, 329.63, 392.0];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.compressor) return;
      const t = now + i * 0.12;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      osc.connect(g);
      g.connect(this.compressor);
      osc.start(t);
      osc.stop(t + 3.5);
    });
  }

  public dispose(): void {
    for (const id of this.pendingThunders) {
      window.clearTimeout(id);
    }
    this.pendingThunders = [];
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.compressor = null;
    this.masterGain = null;
  }
}
