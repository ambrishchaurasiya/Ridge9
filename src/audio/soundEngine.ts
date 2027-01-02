/**
 * Full procedural Web Audio API soundscape + optional CC0 `.ogg` drop-in override loader.
 *
 * Audio routing:
 *   Ambience loops/crickets/drone/menu_theme -> ambienceGain -> compressor -> masterGain -> destination
 *   Tactile SFX/thunder/radio/breaker/dawn   -> sfxGain      -> compressor -> masterGain -> destination
 *
 * Optional real audio overrides:
 *   Drop `.ogg` files into `public/audio/` and list them in `public/audio/manifest.json`:
 *   {
 *     "wind_loop": "wind_loop.ogg",
 *     "rain_loop": "rain_loop.ogg",
 *     "crickets_loop": "crickets_loop.ogg",
 *     "thunder": "thunder.ogg",
 *     "footstep_wood": "footstep_wood.ogg",
 *     "breaker_switch": "breaker_switch.ogg",
 *     "radio_squelch": "radio_squelch.ogg",
 *     "menu_theme": "menu_theme.ogg",
 *     "dawn_theme": "dawn_theme.ogg"
 *   }
 *   Ships with `{}` so zero 404 console errors occur when files are absent.
 */
export type OptionalAudioKey =
  | 'wind_loop'
  | 'rain_loop'
  | 'crickets_loop'
  | 'thunder'
  | 'footstep_wood'
  | 'breaker_switch'
  | 'radio_squelch'
  | 'menu_theme'
  | 'dawn_theme';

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
  menuActive?: boolean;
  surfAmount?: number; // 0..1 proximity to outer coast/ocean
  elapsedTime: number;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private masterVolume = 0.72;
  private ambienceVolume = 0.85;
  private sfxVolume = 0.9;
  private muted = false;

  // Continuous ambience nodes
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainOutdoorGain: GainNode | null = null;
  private rainIndoorGain: GainNode | null = null;
  private lakeGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private cricketGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOscA: OscillatorNode | null = null;
  private droneOscB: OscillatorNode | null = null;
  private surgeHumGain: GainNode | null = null;
  private thermalHumGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private tireWashGain: GainNode | null = null;

  // Optional .ogg sample buffers & active override loops
  private manifestLoaded = false;
  private customBuffers = new Map<OptionalAudioKey, AudioBuffer>();
  private customWindGain: GainNode | null = null;
  private customWindFilter: BiquadFilterNode | null = null;
  private customRainGain: GainNode | null = null;
  private customCricketsGain: GainNode | null = null;
  private customMenuGain: GainNode | null = null;
  private activeDawnSource: AudioBufferSourceNode | null = null;
  private activeDawnGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private cricketTimer = 0;
  private paused = false;
  private pendingThunders: Array<{ delay: number; strength: number }> = [];

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted || this.paused ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.05,
      );
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.paused || this.muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
    if (paused && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    } else if (!paused && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx && !this.muted && !this.paused) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.06);
    }
  }

  public setAmbienceVolume(volume: number): void {
    this.ambienceVolume = Math.max(0, Math.min(1, volume));
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(this.ambienceVolume, this.ctx.currentTime, 0.06);
    }
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.06);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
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

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.008;
    comp.release.value = 0.18;

    const master = this.ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterVolume;

    const ambBus = this.ctx.createGain();
    ambBus.gain.value = this.ambienceVolume;

    const sfxBus = this.ctx.createGain();
    sfxBus.gain.value = this.sfxVolume;

    ambBus.connect(comp);
    sfxBus.connect(comp);
    comp.connect(master);
    master.connect(this.ctx.destination);

    this.masterGain = master;
    this.ambienceGain = ambBus;
    this.sfxGain = sfxBus;

    this.createNoiseBuffers();
    this.startAmbienceLoops();
    void this.loadOptionalAudioManifest();
  }

  private async loadOptionalAudioManifest(): Promise<void> {
    if (this.manifestLoaded || !this.ctx) return;
    this.manifestLoaded = true;
    try {
      const res = await fetch('./audio/manifest.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as Partial<Record<OptionalAudioKey, string>>;
      const entries = Object.entries(manifest) as Array<[OptionalAudioKey, string]>;
      for (const [key, filename] of entries) {
        if (!filename || typeof filename !== 'string' || !this.ctx) continue;
        try {
          const audioRes = await fetch(`./audio/${filename}`);
          if (!audioRes.ok) continue;
          const arr = await audioRes.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.customBuffers.set(key, decoded);
          this.activateOptionalLoop(key, decoded);
        } catch {
          // Silently fall back to procedural sound for this key
        }
      }
    } catch {
      // Missing manifest or offline — keep procedural soundscape cleanly
    }
  }

  private activateOptionalLoop(key: OptionalAudioKey, buffer: AudioBuffer): void {
    if (!this.ctx || !this.ambienceGain) return;
    if (key !== 'wind_loop' && key !== 'rain_loop' && key !== 'crickets_loop' && key !== 'menu_theme') {
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0;

    if (key === 'wind_loop') {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 14000;
      filt.Q.value = 0.5;
      src.connect(filt);
      filt.connect(g);
      this.customWindFilter = filt;
      this.customWindGain = g;
    } else {
      src.connect(g);
      if (key === 'rain_loop') this.customRainGain = g;
      else if (key === 'crickets_loop') this.customCricketsGain = g;
      else if (key === 'menu_theme') this.customMenuGain = g;
    }
    g.connect(this.ambienceGain);
    src.start();
  }

  private playCustomOneShot(key: OptionalAudioKey, volume = 0.8): boolean {
    const buf = this.customBuffers.get(key);
    if (!buf || !this.ctx || !this.sfxGain) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start();
    return true;
  }

  private createNoiseBuffers(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = sr * 4;

    const white = this.ctx.createBuffer(1, len, sr);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
    this.noiseBuffer = white;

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
    if (!this.ctx || !this.ambienceGain || !this.noiseBuffer || !this.brownBuffer) return;

    // 1. Dynamic Wind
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
    windGain.connect(this.ambienceGain);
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
    rainOutGain.connect(this.ambienceGain);
    rainOutSrc.start();
    this.rainOutdoorGain = rainOutGain;

    // 3. Rain Indoor Tin-Roof Rumble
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
    rainInGain.connect(this.ambienceGain);
    rainInSrc.start();
    this.rainIndoorGain = rainInGain;

    // 4. Distant Lake Lapping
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
    lakeGain.connect(this.ambienceGain);
    lakeSrc.start();
    this.lakeGain = lakeGain;

    // 4b. Rolling Coastal Ocean Surf Bed (swells up near outer coast/ocean biomes)
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this.brownBuffer;
    surfSrc.loop = true;
    const surfFilt = this.ctx.createBiquadFilter();
    surfFilt.type = 'lowpass';
    surfFilt.frequency.value = 420;
    surfFilt.Q.value = 0.7;
    const surfGain = this.ctx.createGain();
    surfGain.gain.value = 0;
    surfSrc.connect(surfFilt);
    surfFilt.connect(surfGain);
    surfGain.connect(this.ambienceGain);
    surfSrc.start();
    this.surfFilter = surfFilt;
    this.surfGain = surfGain;

    // 5. Night Crickets Gain
    const cGain = this.ctx.createGain();
    cGain.gain.value = 0;
    cGain.connect(this.ambienceGain);
    this.cricketGain = cGain;

    // 6. Eerie Anomaly Tension Drone
    const droneOscA = this.ctx.createOscillator();
    const droneOscB = this.ctx.createOscillator();
    droneOscA.type = 'sawtooth';
    droneOscB.type = 'triangle';
    droneOscA.frequency.value = 51.9;
    droneOscB.frequency.value = 55.0;
    const droneFilt = this.ctx.createBiquadFilter();
    droneFilt.type = 'lowpass';
    droneFilt.frequency.value = 165;
    const droneGain = this.ctx.createGain();
    droneGain.gain.value = 0;
    droneOscA.connect(droneFilt);
    droneOscB.connect(droneFilt);
    droneFilt.connect(droneGain);
    droneGain.connect(this.ambienceGain);
    droneOscA.start();
    droneOscB.start();
    this.droneOscA = droneOscA;
    this.droneOscB = droneOscB;
    this.droneGain = droneGain;

    // 7. Power Surge Buzz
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
    surgeGain.connect(this.ambienceGain);
    surgeOsc.start();
    this.surgeHumGain = surgeGain;

    // 8. Thermal / Night-Vision Hum
    const thOsc = this.ctx.createOscillator();
    thOsc.type = 'sine';
    thOsc.frequency.value = 392;
    const thGain = this.ctx.createGain();
    thGain.gain.value = 0;
    thOsc.connect(thGain);
    thGain.connect(this.ambienceGain);
    thOsc.start();
    this.thermalHumGain = thGain;

    // 9. Procedural 4x4 Diesel Engine Rumble & Idle Chug
    const engA = this.ctx.createOscillator();
    const engB = this.ctx.createOscillator();
    engA.type = 'sawtooth';
    engB.type = 'triangle';
    engA.frequency.value = 34;
    engB.frequency.value = 68;
    const engFilt = this.ctx.createBiquadFilter();
    engFilt.type = 'lowpass';
    engFilt.frequency.value = 145;
    engFilt.Q.value = 1.6;
    const engGain = this.ctx.createGain();
    engGain.gain.value = 0;
    engA.connect(engFilt);
    engB.connect(engFilt);
    engFilt.connect(engGain);
    engGain.connect(this.ambienceGain);
    engA.start();
    engB.start();
    this.engineOscA = engA;
    this.engineOscB = engB;
    this.engineFilter = engFilt;
    this.engineGain = engGain;

    // 10. Gravel / Dirt Tire Wash Loop
    const tireSrc = this.ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    const tireFilt = this.ctx.createBiquadFilter();
    tireFilt.type = 'bandpass';
    tireFilt.frequency.value = 920;
    tireFilt.Q.value = 0.7;
    const tireGain = this.ctx.createGain();
    tireGain.gain.value = 0;
    tireSrc.connect(tireFilt);
    tireFilt.connect(tireGain);
    tireGain.connect(this.ambienceGain);
    tireSrc.start();
    this.tireWashGain = tireGain;
  }

  public updateAmbience(dt: number, state: AmbienceState): void {
    if (this.paused || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Tick thunder delay queue using simulation dt so pausing freezes lightning/thunder delays!
    for (let i = this.pendingThunders.length - 1; i >= 0; i--) {
      const t = this.pendingThunders[i];
      t.delay -= dt;
      if (t.delay <= 0) {
        this.pendingThunders.splice(i, 1);
        if (!this.playCustomOneShot('thunder', 0.65 * t.strength)) {
          this.playThunderRoll(t.strength);
        }
      }
    }

    const gust = 0.78 + 0.22 * Math.sin(state.elapsedTime * 0.42) + 0.14 * Math.sin(state.elapsedTime * 1.15);
    const windVol = (0.025 + state.windStrength * 0.068) * gust * (state.insideCabin ? 0.58 : 1.0);
    const windCutoff = state.insideCabin
      ? 240 + state.windStrength * 110
      : 520 + state.windStrength * 640;

    if (this.customWindGain) {
      this.customWindGain.gain.setTargetAtTime(Math.min(0.65, windVol * 2.8), now, 0.22);
      const realCutoff = state.insideCabin
        ? 580 + state.windStrength * 260
        : 12000 + state.windStrength * 6000;
      this.customWindFilter?.frequency.setTargetAtTime(realCutoff, now, 0.25);
      this.windGain?.gain.setTargetAtTime(0, now, 0.2);
    } else {
      this.windGain?.gain.setTargetAtTime(windVol, now, 0.22);
      this.windFilter?.frequency.setTargetAtTime(windCutoff, now, 0.25);
    }

    if (this.customRainGain) {
      this.customRainGain.gain.setTargetAtTime(
        state.rainIntensity * (state.insideCabin ? 0.34 : 0.62),
        now,
        0.25,
      );
      this.rainOutdoorGain?.gain.setTargetAtTime(0, now, 0.2);
      this.rainIndoorGain?.gain.setTargetAtTime(0, now, 0.2);
    } else {
      this.rainOutdoorGain?.gain.setTargetAtTime(
        state.rainIntensity * (state.insideCabin ? 0.015 : 0.115),
        now,
        0.25,
      );
      this.rainIndoorGain?.gain.setTargetAtTime(
        state.rainIntensity * (state.insideCabin ? 0.13 : 0.018),
        now,
        0.25,
      );
    }

    // Optional menu theme loop
    if (this.customMenuGain) {
      this.customMenuGain.gain.setTargetAtTime(state.menuActive ? 0.35 : 0, now, 0.6);
    }

    const eerieSilence = state.activeAnomalyCount >= 2 || state.stalkerStage >= 1;
    const lapTarget = eerieSilence
      ? 0.0
      : (0.022 + 0.012 * Math.sin(state.elapsedTime * 0.55)) * (state.insideCabin ? 0.45 : 1.0);
    this.lakeGain?.gain.setTargetAtTime(lapTarget, now, 0.35);

    // Rolling coastal ocean surf swell when near outer coast/ocean biomes
    const surfProx = Math.max(0, Math.min(1, state.surfAmount ?? 0));
    const waveCycle = 0.5 + 0.5 * Math.sin(state.elapsedTime * 0.85 + Math.sin(state.elapsedTime * 0.27) * 1.1);
    const surfVol = surfProx * (0.055 + waveCycle * 0.085) * (state.insideCabin ? 0.42 : 1.0);
    this.surfGain?.gain.setTargetAtTime(surfVol, now, 0.28);
    this.surfFilter?.frequency.setTargetAtTime(240 + waveCycle * 560, now, 0.28);

    const cricketTarget =
      state.isNight && !eerieSilence && state.rainIntensity < 0.25
        ? (state.insideCabin ? 0.014 : 0.036)
        : 0.0;

    if (this.customCricketsGain) {
      this.customCricketsGain.gain.setTargetAtTime(cricketTarget * 5.0, now, 0.4);
      this.cricketGain?.gain.setTargetAtTime(0, now, 0.2);
    } else {
      this.cricketGain?.gain.setTargetAtTime(cricketTarget, now, 0.4);
      if (cricketTarget > 0.004) {
        this.cricketTimer -= dt;
        if (this.cricketTimer <= 0) {
          this.cricketTimer = 0.65 + Math.random() * 0.55;
          this.triggerCricketChirp();
        }
      }
    }

    const threatLevel = state.stalkerStage >= 1 ? 0.72 : state.activeAnomalyCount >= 2 ? 0.5 : 0;
    this.droneGain?.gain.setTargetAtTime(threatLevel * 0.10, now, 0.8);
    if (threatLevel > 0) {
      this.droneOscA?.frequency.setTargetAtTime(51.9 + threatLevel * 5.0, now, 1.0);
      this.droneOscB?.frequency.setTargetAtTime(55.0 + threatLevel * 6.5, now, 1.0);
    }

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
    if (!this.ctx || !this.sfxGain) return;
    this.pendingThunders.push({ delay: Math.max(0.05, delaySec), strength });
  }

  private playThunderRoll(strength: number): void {
    if (!this.ctx || !this.sfxGain || !this.brownBuffer) return;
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
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + dur + 0.1);
  }

  public playFootstep(
    insideCabin: boolean,
    surface: 'wood' | 'ground' = 'wood',
    gait: 'crouch' | 'walk' | 'sprint' = 'walk',
  ): void {
    if (this.paused || !this.ctx || !this.sfxGain) return;
    const volScale = gait === 'crouch' ? 0.44 : gait === 'sprint' ? 1.38 : 1.0;
    const pitchScale = gait === 'crouch' ? 0.78 : gait === 'sprint' ? 1.14 : 1.0;
    if (surface === 'wood' && this.playCustomOneShot('footstep_wood', (insideCabin ? 0.34 : 0.42) * volScale)) return;
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    if (surface === 'ground') {
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime((76 + Math.random() * 18) * pitchScale, now);
      thud.frequency.exponentialRampToValueAtTime(36, now + 0.075);
      tg.gain.setValueAtTime(0.055 * volScale, now);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      thud.connect(tg);
      tg.connect(this.sfxGain);
      thud.start(now);
      thud.stop(now + 0.09);

      const crunch = this.ctx.createBufferSource();
      crunch.buffer = this.noiseBuffer;
      const cf = this.ctx.createBiquadFilter();
      cf.type = 'bandpass';
      cf.frequency.setValueAtTime((1650 + Math.random() * 650) * pitchScale, now);
      cf.Q.value = gait === 'crouch' ? 0.55 : 0.85;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.068 * volScale, now + 0.014);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + (gait === 'sprint' ? 0.13 : 0.11));
      crunch.connect(cf);
      cf.connect(cg);
      cg.connect(this.sfxGain);
      crunch.start(now);
      crunch.stop(now + 0.14);
      return;
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = (insideCabin ? 105 + Math.random() * 24 : 135 + Math.random() * 32) * pitchScale;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(50, now + 0.068);
    g.gain.setValueAtTime(0.075 * volScale, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.072);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);

    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const nFilt = this.ctx.createBiquadFilter();
    nFilt.type = 'bandpass';
    nFilt.frequency.value = (insideCabin ? 680 : 1150) * pitchScale;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.024 * volScale, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    nSrc.connect(nFilt);
    nFilt.connect(nGain);
    nGain.connect(this.sfxGain);
    nSrc.start(now);
    nSrc.stop(now + 0.06);

    if (insideCabin && gait !== 'crouch' && Math.random() < (gait === 'sprint' ? 0.34 : 0.18)) {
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
      cg.gain.linearRampToValueAtTime(0.015 * volScale, now + 0.06);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
      creak.connect(cf);
      cf.connect(cg);
      cg.connect(this.sfxGain);
      creak.start(now + 0.03);
      creak.stop(now + 0.22);
    }
  }

  public playLandingThud(surface: 'wood' | 'ground', strength: number): void {
    if (this.paused || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.25, Math.min(1.0, strength));

    // Low weighty body thump
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = surface === 'wood' ? 'triangle' : 'sine';
    thump.frequency.setValueAtTime(surface === 'wood' ? 98 : 74, now);
    thump.frequency.exponentialRampToValueAtTime(surface === 'wood' ? 38 : 28, now + 0.15);
    tg.gain.setValueAtTime(0.18 * s, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    thump.connect(tg);
    tg.connect(this.sfxGain);
    thump.start(now);
    thump.stop(now + 0.19);

    // Surface slap / gravel crunch burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = surface === 'wood' ? 460 : 1280;
    filt.Q.value = surface === 'wood' ? 1.2 : 0.7;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.14 * s, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + (surface === 'wood' ? 0.11 : 0.18));
    src.connect(filt);
    filt.connect(ng);
    ng.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.2);
  }

  public updateVehicleAudio(active: boolean, speedAbs: number, throttleAbs: number, insideCab: boolean): void {
    if (!this.ctx || !this.engineGain || !this.engineOscA || !this.engineOscB || !this.engineFilter || !this.tireWashGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.paused) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.14);
      this.tireWashGain.gain.setTargetAtTime(0, now, 0.14);
      return;
    }

    const rpmNorm = Math.max(0, Math.min(1, speedAbs / 18.0 * 0.78 + throttleAbs * 0.28));
    const baseHz = 33 + rpmNorm * 62;
    this.engineOscA.frequency.setTargetAtTime(baseHz, now, 0.08);
    this.engineOscB.frequency.setTargetAtTime(baseHz * 1.98, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(insideCab ? 140 + rpmNorm * 240 : 210 + rpmNorm * 380, now, 0.08);
    this.engineGain.gain.setTargetAtTime((insideCab ? 0.068 : 0.052) + throttleAbs * 0.025, now, 0.08);

    const wash = Math.max(0, Math.min(1, speedAbs / 14.0)) * (insideCab ? 0.042 : 0.065);
    this.tireWashGain.gain.setTargetAtTime(wash, now, 0.12);
  }

  public playHorn(): void {
    if (this.paused || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Vintage dual-tone Forestry 4x4 horn (major third)
    for (const freq of [349.23, 440.0]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 1400;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.072, now + 0.025);
      g.gain.setValueAtTime(0.065, now + 0.30);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      osc.connect(filt);
      filt.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.40);
    }
  }

  public playToggleClick(on: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 520 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 190 : 140, now + 0.045);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playBinocularsClick(zoomingIn: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(zoomingIn ? 880 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(zoomingIn ? 420 : 280, now + 0.025);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playThermalToggle(on: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(on ? 540 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 1180 : 290, now + 0.11);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playRadioOpen(): void {
    if (!this.playCustomOneShot('radio_squelch', 0.48)) {
      this.playRadioSquelch(0.08);
    }
  }

  public playRadioTransmit(): void {
    if (!this.playCustomOneShot('radio_squelch', 0.65)) {
      this.playRadioSquelch(0.22);
    }
  }

  private playRadioSquelch(duration: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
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
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + duration + 0.02);

    const beep = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    beep.type = 'sine';
    beep.frequency.setValueAtTime(1420, now);
    bg.gain.setValueAtTime(0.045, now);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    beep.connect(bg);
    bg.connect(this.sfxGain);
    beep.start(now);
    beep.stop(now + 0.05);
  }

  public playRadioReply(confirmed: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = confirmed ? [660, 880] : [330, 247];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.075, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }

  public playBreakerSnap(online: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    if (this.playCustomOneShot('breaker_switch', 0.72)) return;
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(online ? 160 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(g);
    g.connect(this.sfxGain);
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
    cg.connect(this.sfxGain);
    clunk.start(now);
    clunk.stop(now + 0.05);
  }

  public stopDawnTheme(): void {
    const src = this.activeDawnSource;
    const g = this.activeDawnGain;
    this.activeDawnSource = null;
    this.activeDawnGain = null;
    if (!src || !g || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0.0001, now + 0.65);
      src.stop(now + 0.7);
    } catch {
      // Source may have already finished naturally
    }
  }

  public playDawnChord(): void {
    if (!this.ctx || !this.sfxGain) return;
    const dawnBuf = this.customBuffers.get('dawn_theme');
    if (dawnBuf && this.ambienceGain) {
      this.stopDawnTheme();
      const src = this.ctx.createBufferSource();
      src.buffer = dawnBuf;
      const g = this.ctx.createGain();
      const now = this.ctx.currentTime;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.55, now + 0.8);
      src.connect(g);
      g.connect(this.ambienceGain);
      src.onended = () => {
        if (this.activeDawnSource === src) {
          this.activeDawnSource = null;
          this.activeDawnGain = null;
        }
      };
      src.start(now);
      this.activeDawnSource = src;
      this.activeDawnGain = g;
      return;
    }
    const now = this.ctx.currentTime;
    const notes = [174.61, 220.0, 261.63, 329.63, 392.0];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.12;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 3.5);
    });
  }

  public playFuelPour(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Rhythmic liquid glug bursts + filtered pour noise
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.14;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(340 + i * 48, t);
      bp.Q.value = 3.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.14);
    }
    this.playToggleClick(true);
  }

  public playNotePickup(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2200, now);
    hp.frequency.exponentialRampToValueAtTime(3600, now + 0.18);
    hp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.085, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.24);
  }

  public playResetSwitch(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
    this.playRadioReply(true);
  }

  public playUiHover(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.025);
    g.gain.setValueAtTime(0.018, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.036);
  }

  public playUiClick(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.048);
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.058);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.062);
  }

  public dispose(): void {
    this.pendingThunders = [];
    this.customBuffers.clear();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.ambienceGain = null;
    this.sfxGain = null;
  }
}
