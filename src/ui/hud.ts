import type { PlayerTelemetry } from '../gameplay/playerController';

export interface RenderStats {
  calls: number;
  triangles: number;
  geometries?: number;
  textures?: number;
  heapMb?: number;
  frameMs?: number;
  chunks?: number;
  biome?: string;
  seed?: string;
}

export interface ObjectiveItem {
  text: string;
  done: boolean;
}

export interface TutorialKeyHint {
  key: string;
  label: string;
  used: boolean;
}

export interface GameplayHudState {
  visible: boolean;
  shiftLabel: string;
  clockText: string;
  trust: number;
  maxTrust: number;
  thermalAmount: number;
  battery: number;
  powerOnline: boolean;
  interactLabel: string | null;
  objectiveTitle?: string;
  objectiveItems?: ObjectiveItem[];
  tutorialHints?: TutorialKeyHint[];
  stamina?: number; // 0..100 (hidden when >= 99)
  driving?: boolean;
  jeepSpeedKmh?: number;
  jeepCamMode?: 'cab' | 'chase';
  jeepLightsOn?: boolean;
  warmth?: number; // 0..100
  warmingActive?: boolean;
  frostIntensity?: number; // 0..1
  generatorFuel?: number; // 0..100
  fuelActive?: boolean;
  hasFuelCan?: boolean;
  notesFound?: number;
  totalNotes?: number;
}

export interface HudController {
  update: (
    telemetry: PlayerTelemetry,
    zoomAmount: number,
    dt: number,
    renderStats?: RenderStats,
    moodLabel?: string,
    gameplay?: GameplayHudState,
  ) => void;
  showMoodToast: (label: string, id: number) => void;
  showToast: (text: string, durationMs?: number) => void;
  showDispatchSubtitle: (text: string, durationMs?: number) => void;
  toggleFps: () => boolean;
  setFpsVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createHud(container: HTMLElement): HudController {
  // Top-center compass bearing & sector estimate
  const compass = document.createElement('div');
  compass.className = 'hud-compass';
  compass.id = 'hud-compass';

  const bearingEl = document.createElement('div');
  bearingEl.className = 'hud-compass-bearing';
  bearingEl.textContent = '000° • N';

  const sectorEl = document.createElement('div');
  sectorEl.className = 'hud-compass-sector';
  sectorEl.textContent = 'SECTOR A3';
  compass.append(bearingEl, sectorEl);

  // Top-left minimal shift clock + quiet Dispatch Trust pips
  const shiftBadge = document.createElement('div');
  shiftBadge.className = 'hud-shift-badge hidden';
  shiftBadge.id = 'hud-shift-badge';
  shiftBadge.innerHTML = `
    <div class="hud-shift-row">
      <span class="hud-shift-name" id="hud-shift-name">NIGHT 1</span>
      <span class="hud-shift-clock" id="hud-shift-clock">12:00 AM</span>
    </div>
    <div class="hud-trust-row">
      <span class="hud-trust-label">TRUST</span>
      <div class="hud-trust-pips" id="hud-trust-pips"></div>
      <span class="hud-power-dot" id="hud-power-dot" title="Tower Power"></span>
    </div>
  `;

  // Top-left Active Objective Pill (sits neatly underneath shift clock)
  const objectivePill = document.createElement('div');
  objectivePill.className = 'hud-objective-pill hidden';
  objectivePill.id = 'hud-objective-pill';

  // Bottom unobtrusive Tutorial key-hint bar
  const tutorialBar = document.createElement('div');
  tutorialBar.className = 'hud-tutorial-bar hidden';
  tutorialBar.id = 'hud-tutorial-bar';

  // Top-right subtle thermal battery pill (visible when thermal active or low)
  const thermalPill = document.createElement('div');
  thermalPill.className = 'hud-thermal-pill hidden';
  thermalPill.id = 'hud-thermal-pill';
  thermalPill.innerHTML = `
    <span class="hud-thermal-tag">NV</span>
    <div class="hud-thermal-bar"><div class="hud-thermal-fill" id="hud-thermal-fill"></div></div>
    <span class="hud-thermal-pct" id="hud-thermal-pct">100%</span>
  `;

  // Brief mood preset / save / boundary toast
  const moodToast = document.createElement('div');
  moodToast.className = 'hud-mood-toast';
  moodToast.id = 'hud-mood-toast';
  let toastTimeout = 0;

  // Center interact reticle + contextual [E] prompt
  const reticle = document.createElement('div');
  reticle.className = 'hud-reticle';
  reticle.id = 'hud-reticle';

  const interactPrompt = document.createElement('div');
  interactPrompt.className = 'hud-interact hidden';
  interactPrompt.id = 'hud-interact';

  // Dispatch subtitle toast at bottom-center
  const subtitleEl = document.createElement('div');
  subtitleEl.className = 'hud-subtitle hidden';
  subtitleEl.id = 'hud-subtitle';
  let subTimeout = 0;

  // Toggleable FPS & draw-call debug badge (press P)
  const fpsEl = document.createElement('div');
  fpsEl.className = 'hud-fps';
  fpsEl.id = 'hud-fps';
  fpsEl.textContent = '60 FPS · 0 DC · 0k Δ';
  let fpsVisible = false;

  // Clean Thermal / Night-Vision Scope frame overlay (T)
  const thermalOverlay = document.createElement('div');
  thermalOverlay.className = 'thermal-overlay';
  thermalOverlay.id = 'thermal-overlay';
  thermalOverlay.innerHTML = `
    <div class="thermal-corners"></div>
    <div class="thermal-label-top">THERMAL / NV SCOPE • ACTIVE</div>
    <div class="thermal-hint-bot">HOT: BRIGHT &nbsp;|&nbsp; COLD ANOMALY: DARK/FLICKER</div>
  `;

  // Dual-lens binocular vignette overlay (Hold RMB) with live sector/bearing readout
  const bino = document.createElement('div');
  bino.className = 'binocular-overlay';
  bino.id = 'binocular-overlay';
  bino.innerHTML = `
    <svg class="binocular-mask" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id="binoBlur" x="-15%" y="-15%" width="130%" height="130%">
          <feGaussianBlur stdDeviation="24" />
        </filter>
        <mask id="binoCutout">
          <rect width="1600" height="900" fill="white" />
          <g fill="black">
            <circle cx="560" cy="450" r="395" />
            <circle cx="1040" cy="450" r="395" />
          </g>
        </mask>
        <mask id="binoSoftEdge">
          <rect width="1600" height="900" fill="white" />
          <g fill="black" filter="url(#binoBlur)">
            <circle cx="560" cy="450" r="365" />
            <circle cx="1040" cy="450" r="365" />
          </g>
        </mask>
      </defs>
      <rect width="1600" height="900" fill="rgba(6,5,4,0.68)" mask="url(#binoSoftEdge)" />
      <rect width="1600" height="900" fill="#050403" mask="url(#binoCutout)" />
    </svg>
    <div class="binocular-reticle">
      <div class="binocular-center-gap"></div>
    </div>
    <div class="binocular-zoom-tag" id="bino-readout">4.0× • SECTOR A3 • 000°</div>
  `;

  // Subtle bottom-center Stamina Bar (hidden when full)
  const staminaWrap = document.createElement('div');
  staminaWrap.className = 'hud-stamina-wrap';
  staminaWrap.id = 'hud-stamina-wrap';
  staminaWrap.style.opacity = '0';
  const staminaFill = document.createElement('div');
  staminaFill.className = 'hud-stamina-fill';
  staminaWrap.appendChild(staminaFill);

  // Compact bottom Driving Controls Hint Bar (shown while driving 4x4 jeep)
  const drivingBar = document.createElement('div');
  drivingBar.className = 'hud-driving-bar hidden';
  drivingBar.id = 'hud-driving-bar';

  // Subtle corner cold-blue frost overlay (below 25% warmth)
  const frostOverlay = document.createElement('div');
  frostOverlay.className = 'hud-frost-overlay';
  frostOverlay.id = 'hud-frost-overlay';

  // Top-right light survival stack (Warmth auto-fades >90%, Fuel on Night 2/3, Can badge, Notes X/4)
  const survivalRow = document.createElement('div');
  survivalRow.className = 'hud-survival-row hidden';
  survivalRow.id = 'hud-survival-row';
  survivalRow.innerHTML = `
    <div class="hud-surv-pill" id="hud-warmth-pill">
      <span id="hud-warmth-lbl">WARM</span>
      <div class="hud-surv-bar"><div class="hud-surv-fill warmth" id="hud-warmth-fill"></div></div>
      <span id="hud-warmth-pct">100%</span>
    </div>
    <div class="hud-surv-pill hidden" id="hud-fuel-pill">
      <span>FUEL</span>
      <div class="hud-surv-bar"><div class="hud-surv-fill fuel" id="hud-fuel-fill"></div></div>
      <span id="hud-fuel-pct">100%</span>
    </div>
    <div class="hud-can-badge hidden" id="hud-can-badge">⛽ FUEL CAN</div>
    <div class="hud-notes-tag" id="hud-notes-tag">NOTES 0/4</div>
  `;

  container.append(
    thermalOverlay,
    frostOverlay,
    bino,
    compass,
    shiftBadge,
    objectivePill,
    thermalPill,
    survivalRow,
    moodToast,
    reticle,
    interactPrompt,
    subtitleEl,
    staminaWrap,
    drivingBar,
    tutorialBar,
    fpsEl,
  );

  const warmthPill = survivalRow.querySelector('#hud-warmth-pill') as HTMLElement;
  const warmthLbl = survivalRow.querySelector('#hud-warmth-lbl') as HTMLElement;
  const warmthFill = survivalRow.querySelector('#hud-warmth-fill') as HTMLElement;
  const warmthPct = survivalRow.querySelector('#hud-warmth-pct') as HTMLElement;
  const fuelPill = survivalRow.querySelector('#hud-fuel-pill') as HTMLElement;
  const fuelFill = survivalRow.querySelector('#hud-fuel-fill') as HTMLElement;
  const fuelPct = survivalRow.querySelector('#hud-fuel-pct') as HTMLElement;
  const canBadge = survivalRow.querySelector('#hud-can-badge') as HTMLElement;
  const notesTag = survivalRow.querySelector('#hud-notes-tag') as HTMLElement;

  const shiftNameEl = shiftBadge.querySelector('#hud-shift-name') as HTMLElement;
  const shiftClockEl = shiftBadge.querySelector('#hud-shift-clock') as HTMLElement;
  const trustPipsEl = shiftBadge.querySelector('#hud-trust-pips') as HTMLElement;
  const powerDotEl = shiftBadge.querySelector('#hud-power-dot') as HTMLElement;
  const thermalFillEl = thermalPill.querySelector('#hud-thermal-fill') as HTMLElement;
  const thermalPctEl = thermalPill.querySelector('#hud-thermal-pct') as HTMLElement;
  const binoReadoutEl = bino.querySelector('#bino-readout') as HTMLElement;

  let frameAccum = 0;
  let frameCount = 0;
  let lastHeading = '';
  let lastSector = '';
  let lastTrustKey = '';
  let lastObjKey = '';
  let lastHintKey = '';

  return {
    update(
      telemetry: PlayerTelemetry,
      zoomAmount: number,
      dt: number,
      renderStats?: RenderStats,
      moodLabel?: string,
      gameplay?: GameplayHudState,
    ) {
      const roundedDeg = Math.round(telemetry.headingDeg) % 360;
      const degPadded = String(roundedDeg).padStart(3, '0');
      const degStr = `${degPadded}° • ${telemetry.cardinal}`;
      if (degStr !== lastHeading) {
        bearingEl.textContent = degStr;
        lastHeading = degStr;
      }

      const secStr = `SECTOR ${telemetry.sector}`;
      if (secStr !== lastSector) {
        sectorEl.textContent = secStr;
        lastSector = secStr;
      }

      if (zoomAmount > 0.02) {
        bino.style.visibility = 'visible';
        bino.style.opacity = zoomAmount.toFixed(3);
        binoReadoutEl.textContent = `4.0× • SECTOR ${telemetry.sector} • ${degPadded}°`;
      } else {
        bino.style.opacity = '0';
        bino.style.visibility = 'hidden';
      }

      if (gameplay) {
        const showPlayHud = gameplay.visible;
        compass.classList.toggle('hidden', !showPlayHud);
        reticle.classList.toggle('hidden', !showPlayHud);
        reticle.style.opacity = showPlayHud ? Math.max(0, 1 - zoomAmount * 1.4).toFixed(3) : '0';

        shiftBadge.classList.toggle('hidden', !showPlayHud);
        if (showPlayHud) {
          shiftNameEl.textContent = gameplay.shiftLabel;
          shiftClockEl.textContent = gameplay.clockText;

          const trustKey = `${gameplay.trust}/${gameplay.maxTrust}/${gameplay.powerOnline}`;
          if (trustKey !== lastTrustKey) {
            trustPipsEl.innerHTML = '';
            for (let i = 0; i < gameplay.maxTrust; i++) {
              const pip = document.createElement('span');
              pip.className = `trust-pip${i < gameplay.trust ? ' filled' : ''}`;
              trustPipsEl.appendChild(pip);
            }
            powerDotEl.classList.toggle('offline', !gameplay.powerOnline);
            powerDotEl.title = gameplay.powerOnline ? 'Power Online' : 'Breaker Tripped!';
            lastTrustKey = trustKey;
          }

          // Active Objective Pill
          const items = gameplay.objectiveItems ?? [];
          if (items.length > 0 || gameplay.objectiveTitle) {
            const objKey = `${gameplay.objectiveTitle ?? ''}|${items.map((o) => `${o.done ? '1' : '0'}:${o.text}`).join('|')}`;
            if (objKey !== lastObjKey) {
              const header = gameplay.objectiveTitle
                ? `<div class="hud-obj-title">${gameplay.objectiveTitle}</div>`
                : '';
              const rows = items
                .map(
                  (o) =>
                    `<div class="hud-obj-row${o.done ? ' done' : ''}"><span class="hud-obj-check">${o.done ? '✓' : '○'}</span><span>${o.text}</span></div>`,
                )
                .join('');
              objectivePill.innerHTML = header + rows;
              lastObjKey = objKey;
            }
            objectivePill.classList.remove('hidden');
          } else {
            objectivePill.classList.add('hidden');
          }

          // Unobtrusive bottom Tutorial key-hint bar (fades used hints & hides once all used or while driving)
          const isDriving = Boolean(gameplay.driving);
          const hints = gameplay.tutorialHints ?? [];
          const remaining = hints.filter((h) => !h.used);
          if (!isDriving && hints.length > 0 && remaining.length > 0 && zoomAmount < 0.25) {
            const hintKey = hints.map((h) => `${h.used ? '1' : '0'}:${h.key}`).join('|');
            if (hintKey !== lastHintKey) {
              tutorialBar.innerHTML = hints
                .map(
                  (h) =>
                    `<span class="tut-chip${h.used ? ' used' : ''}"><kbd>${h.key}</kbd>${h.label}</span>`,
                )
                .join('');
              lastHintKey = hintKey;
            }
            tutorialBar.classList.remove('hidden');
          } else {
            tutorialBar.classList.add('hidden');
          }

          // Driving controls bar
          if (isDriving) {
            const spd = Math.round(gameplay.jeepSpeedKmh ?? 0);
            const camLbl = gameplay.jeepCamMode === 'chase' ? 'CHASE' : 'CAB';
            const lgtLbl = gameplay.jeepLightsOn ? 'ON' : 'OFF';
            drivingBar.innerHTML = `<span class="hud-driving-speed">${spd} KM/H</span><span><kbd>W/S</kbd>Drive</span><span><kbd>A/D</kbd>Steer</span><span><kbd>Space</kbd>Brake</span><span><kbd>L/F</kbd>Lights <em class="hud-driving-tag">${lgtLbl}</em></span><span><kbd>H</kbd>Horn</span><span><kbd>B/Tab</kbd>${camLbl}</span><span><kbd>E</kbd>Exit</span>`;
            drivingBar.classList.remove('hidden');
          } else {
            drivingBar.classList.add('hidden');
          }

          // Subtle stamina bar (hidden when full or driving)
          const stam = gameplay.stamina ?? 100;
          if (!isDriving && stam < 99.0 && zoomAmount < 0.25) {
            staminaWrap.style.opacity = '1';
            staminaFill.style.width = `${Math.max(0, Math.min(100, stam)).toFixed(1)}%`;
            staminaFill.classList.toggle('low', stam < 25);
          } else {
            staminaWrap.style.opacity = '0';
          }

          thermalPill.classList.remove('hidden');
          thermalFillEl.style.width = `${Math.round(gameplay.battery)}%`;
          thermalFillEl.classList.toggle('low', gameplay.battery < 25);
          thermalPill.classList.toggle('active', gameplay.thermalAmount > 0.05);
          thermalPctEl.textContent = `${Math.round(gameplay.battery)}%`;

          // Survival row: warmth (auto-fades when >90% & not warming), fuel (Night 2/3), fuel can, notes X/4
          survivalRow.classList.remove('hidden');
          const warmth = Math.max(0, Math.min(100, gameplay.warmth ?? 100));
          const warming = Boolean(gameplay.warmingActive);
          warmthPill.style.opacity = warmth > 90 && !warming ? '0' : '1';
          warmthPill.classList.toggle('cold', warmth < 30 && !warming);
          warmthPill.classList.toggle('warming', warming && warmth < 99);
          warmthLbl.textContent = warming && warmth < 99 ? 'WARMING' : 'WARM';
          warmthFill.style.width = `${warmth.toFixed(0)}%`;
          warmthPct.textContent = `${Math.round(warmth)}%`;

          const frost = Math.max(0, Math.min(1, gameplay.frostIntensity ?? 0));
          frostOverlay.style.opacity = (frost * (zoomAmount > 0.5 ? 0.35 : 0.85)).toFixed(3);

          const fuelActive = Boolean(gameplay.fuelActive);
          fuelPill.classList.toggle('hidden', !fuelActive);
          if (fuelActive) {
            const f = Math.max(0, Math.min(100, gameplay.generatorFuel ?? 100));
            fuelFill.style.width = `${f.toFixed(0)}%`;
            fuelPct.textContent = `${Math.round(f)}%`;
            fuelPill.classList.toggle('fuel-low', f < 30);
          }

          canBadge.classList.toggle('hidden', !gameplay.hasFuelCan);
          notesTag.textContent = `NOTES ${gameplay.notesFound ?? 0}/${gameplay.totalNotes ?? 4}`;
        } else {
          thermalPill.classList.add('hidden');
          survivalRow.classList.add('hidden');
          frostOverlay.style.opacity = '0';
          objectivePill.classList.add('hidden');
          tutorialBar.classList.add('hidden');
          drivingBar.classList.add('hidden');
          staminaWrap.style.opacity = '0';
        }

        const thermalVisible = showPlayHud && gameplay.thermalAmount > 0.02;
        thermalOverlay.style.visibility = thermalVisible ? 'visible' : 'hidden';
        thermalOverlay.style.opacity = thermalVisible ? gameplay.thermalAmount.toFixed(3) : '0';
        thermalOverlay.dataset.active = thermalVisible ? 'true' : 'false';

        if (showPlayHud && gameplay.interactLabel && zoomAmount < 0.25) {
          interactPrompt.textContent = gameplay.interactLabel;
          interactPrompt.classList.remove('hidden');
        } else {
          interactPrompt.classList.add('hidden');
        }
      } else {
        reticle.style.opacity = Math.max(0, 1 - zoomAmount * 1.4).toFixed(3);
      }

      if (fpsVisible) {
        frameAccum += dt;
        frameCount += 1;
        if (frameAccum >= 0.35 || fpsEl.textContent?.includes('0 DC')) {
          const fps = Math.max(1, Math.round(frameCount / Math.max(frameAccum, 0.001)));
          const moodSuffix = moodLabel ? ` · ${moodLabel}` : '';
          if (renderStats) {
            const triStr =
              renderStats.triangles >= 1000
                ? `${Math.round(renderStats.triangles / 1000)}k`
                : `${renderStats.triangles}`;
            const msStr = renderStats.frameMs !== undefined ? ` · ${renderStats.frameMs.toFixed(1)}ms` : '';
            const memStr =
              renderStats.geometries !== undefined && renderStats.textures !== undefined
                ? ` · ${renderStats.geometries} GEO · ${renderStats.textures} TEX`
                : '';
            const heapStr = renderStats.heapMb !== undefined ? ` · ${renderStats.heapMb}MB` : '';
            const chunkStr = renderStats.chunks !== undefined ? ` · ${renderStats.chunks} CHK` : '';
            const biomeStr = renderStats.biome ? ` · ${renderStats.biome.toUpperCase()}` : '';
            const seedStr = renderStats.seed ? ` · ${renderStats.seed}` : '';
            fpsEl.textContent = `${fps} FPS${msStr} · ${renderStats.calls} DC · ${triStr} Δ${memStr}${heapStr}${chunkStr}${biomeStr}${seedStr}${moodSuffix}`;
          } else {
            fpsEl.textContent = `${fps} FPS${moodSuffix}`;
          }
          frameAccum = 0;
          frameCount = 0;
        }
      }
    },
    showMoodToast(label: string, id: number) {
      moodToast.textContent = `${id} · ${label.toUpperCase()}`;
      moodToast.classList.add('visible');
      window.clearTimeout(toastTimeout);
      toastTimeout = window.setTimeout(() => {
        moodToast.classList.remove('visible');
      }, 2200);
      if (fpsVisible) {
        fpsEl.textContent = '0 DC';
        frameAccum = 0.4;
      }
    },
    showToast(text: string, durationMs = 2400) {
      moodToast.textContent = text;
      moodToast.classList.add('visible');
      window.clearTimeout(toastTimeout);
      toastTimeout = window.setTimeout(() => {
        moodToast.classList.remove('visible');
      }, durationMs);
    },
    showDispatchSubtitle(text: string, durationMs = 5200) {
      subtitleEl.textContent = text;
      subtitleEl.classList.remove('hidden');
      window.clearTimeout(subTimeout);
      subTimeout = window.setTimeout(() => {
        subtitleEl.classList.add('hidden');
      }, durationMs);
    },
    toggleFps(): boolean {
      fpsVisible = !fpsVisible;
      fpsEl.classList.toggle('visible', fpsVisible);
      return fpsVisible;
    },
    setFpsVisible(visible: boolean) {
      fpsVisible = visible;
      fpsEl.classList.toggle('visible', fpsVisible);
    },
    dispose() {
      window.clearTimeout(toastTimeout);
      window.clearTimeout(subTimeout);
      thermalOverlay.remove();
      frostOverlay.remove();
      bino.remove();
      compass.remove();
      shiftBadge.remove();
      objectivePill.remove();
      thermalPill.remove();
      survivalRow.remove();
      moodToast.remove();
      reticle.remove();
      interactPrompt.remove();
      subtitleEl.remove();
      staminaWrap.remove();
      drivingBar.remove();
      tutorialBar.remove();
      fpsEl.remove();
    },
  };
}
