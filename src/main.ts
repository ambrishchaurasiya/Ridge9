import * as THREE from 'three';
import './ui/styles.css';

import { SoundEngine } from './audio/soundEngine';
import { InputManager } from './engine/input';
import {
  createLightingRig,
  type TimeOfDayId,
  type TimeOfDayPreset,
} from './engine/lighting';
import { createPostProcessing, type QualityTier } from './engine/postProcessing';
import { createRenderer } from './engine/renderer';
import { attachResizeHandler } from './engine/resize';
import {
  QUALITY_PRESET_SPECS,
  loadSettings,
  resetSettings,
  saveSettings,
  type Ridge9Settings,
} from './engine/settings';
import { AnomalyManager } from './gameplay/anomalyManager';
import { PlayerController } from './gameplay/playerController';
import {
  SHIFT_ORDER,
  ShiftClock,
  formatDuration,
  saveEndlessRecord,
  type ShiftId,
} from './gameplay/shiftClock';
import { DEFAULT_FOV, LookoutTools } from './gameplay/tools';
import { createGameOverlays } from './ui/gameOverlays';
import { createHud } from './ui/hud';
import { createMainMenu } from './ui/mainMenu';
import { createRadioOverlay } from './ui/radioOverlay';
import { createSectorMap } from './ui/sectorMap';
import { createSettingsOverlay } from './ui/settingsOverlay';
import { TOWER_DECK_Y, TOWER_POS } from './world/constants';
import { createLake } from './world/lake';
import { createLandmarks } from './world/landmarks';
import { createProceduralTextureLibrary } from './world/proceduralTextures';
import { createSkyDome } from './world/sky';
import { createTerrainMesh } from './world/terrain';
import { createLookoutTower } from './world/tower';
import { createForestAndRocks } from './world/trees';
import { createWeatherSystem } from './world/weather';

type GamePhase = 'menu' | 'playing' | 'paused' | 'summary' | 'failed';

export interface Ridge9DebugHandle {
  setPose: (x: number, z: number, headingDeg: number, pitchDeg: number) => void;
  setZoom: (zoomed: boolean) => void;
  setSearchlight: (on: boolean) => void;
  setThermal: (on: boolean) => void;
  setMood: (id: TimeOfDayId) => void;
  setFpsVisible: (visible: boolean) => void;
  setMenuVisible: (visible: boolean) => void;
  startShift: (id: ShiftId) => void;
  spawnEvent: (id: string) => string | null;
  clearEvents: () => void;
  tripBreaker: (surgeGreen?: boolean) => void;
  jumpToClock: (minutes: number) => void;
  openOverlay: (type: 'radio' | 'map' | 'pause' | 'none') => void;
  triggerFail: (reason?: string) => void;
  getTelemetry: () => ReturnType<PlayerController['getTelemetry']>;
  getGameState: () => {
    phase: GamePhase;
    shift: ShiftId;
    clock: string;
    powerOnline: boolean;
    battery: number;
    summary: ReturnType<AnomalyManager['getSummary']>;
  };
  getRenderStats: () => { calls: number; triangles: number; trees: number; clutter: number; mood: string };
  setQualityTier: (tier: QualityTier) => void;
  snapToolsNow: () => void;
}

declare global {
  interface Window {
    __RIDGE9_DEBUG__?: Ridge9DebugHandle;
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('Missing #game-canvas or #ui-root elements in index.html.');
  }

  // 1. Engine & Linear HDR WebGL2 Renderer with graceful Context Lost recovery
  const contextLostBanner = document.createElement('div');
  contextLostBanner.className = 'context-lost-banner hidden';
  contextLostBanner.id = 'context-lost-banner';
  contextLostBanner.innerHTML = `
    <div class="status-card fail-card">
      <div class="modal-kicker fail-kicker">DISPLAY INTERRUPTED</div>
      <div class="modal-title fail-title">GRAPHICS CONTEXT LOST</div>
      <p class="fail-reason">Your GPU driver reset or suspended WebGL2. Waiting to restore rendering automatically...</p>
      <button type="button" class="entry-btn" id="context-reload-btn">Reload Game</button>
    </div>
  `;
  uiRoot.appendChild(contextLostBanner);
  contextLostBanner.querySelector('#context-reload-btn')?.addEventListener('click', () => {
    window.location.reload();
  });

  let webglLost = false;
  const rendererBundle = createRenderer(canvas, {
    onContextLost: () => {
      webglLost = true;
      contextLostBanner.classList.remove('hidden');
    },
    onContextRestored: () => {
      webglLost = false;
      contextLostBanner.classList.add('hidden');
    },
  });
  const { renderer } = rendererBundle;
  const postProcessing = createPostProcessing(renderer);
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    DEFAULT_FOV,
    window.innerWidth / Math.max(window.innerHeight, 1),
    0.1,
    2200,
  );

  // 2. Procedural Texture Library
  const textures = createProceduralTextureLibrary();

  // 3. Dynamic Lighting Rig + PMREM IBL + Sky Dome
  const lighting = createLightingRig(
    renderer,
    scene,
    new THREE.Vector3(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z),
    TOWER_DECK_Y,
  );
  const sky = createSkyDome(lighting.sunDirection);
  scene.add(sky.mesh);

  // 4. World Geometry
  const terrain = createTerrainMesh(textures);
  scene.add(terrain.mesh);

  const lake = createLake(lighting.sunDirection, lighting.fog.color, lighting.fog.density);
  scene.add(lake.mesh);

  const forest = createForestAndRocks(textures);
  scene.add(forest.group);

  const landmarks = createLandmarks(textures);
  scene.add(landmarks.group);

  const tower = createLookoutTower(textures);
  scene.add(tower.group);

  const weather = createWeatherSystem();
  scene.add(weather.group);

  // 5. Gameplay Systems
  const sound = new SoundEngine();
  const player = new PlayerController(camera);
  const tools = new LookoutTools(scene, camera);
  const shiftClock = new ShiftClock();

  let gamePhase: GamePhase = 'menu';
  let powerOnline = true;
  let surgeGreen = false;
  let breakerTimer = 45;
  let radioTransmitTimer: number | null = null;
  let debugZoomOverride: boolean | null = null;
  let breakerShake = 0;
  let activePreset: TimeOfDayPreset = lighting.applyPreset(1, sky.material, sky.iblScene);

  const setPowerState = (online: boolean, surge = false) => {
    powerOnline = online;
    surgeGreen = surge;
    tower.setPowerState(online, surge);
    radioOverlay.setPowerOnline(online);
  };

  const anomalyManager = new AnomalyManager({
    setCabinVisible: (v) => landmarks.setCabinVisible(v),
    setCabinWindowRed: (r) => landmarks.setCabinWindowRed(r),
    setBeaconMode: (m) => landmarks.setBeaconMode(m),
    setBloodMoon: (a) => sky.setBloodMoon(a),
    tripBreaker: (green) => {
      setPowerState(false, green);
      breakerShake = 0.85;
      sound.playBreakerSnap(false);
      hud.showDispatchSubtitle(
        'WARNING: Breaker tripped! Walk inside to the SW corner panel and press [E] to restore power.',
        5500,
      );
    },
    setSurgeGreen: (active) => {
      surgeGreen = active;
      tower.setPowerState(powerOnline, active);
    },
  });
  scene.add(anomalyManager.group);

  // 6. UI Systems
  const hud = createHud(uiRoot);

  const syncWeatherToMood = (id: TimeOfDayId) => {
    const isStormShift = gamePhase !== 'menu' && shiftClock.currentShift.id === 'night3';
    weather.setMoodAndShift(id, isStormShift);
    const mistDensity = id === 4 ? 0.0042 : id === 5 || isStormShift ? 0.0036 : id === 3 ? 0.0028 : 0.0020;
    const mistTop = id === 4 ? 32.0 : id === 5 ? 36.0 : 24.0;
    terrain.setHeightFog(activePreset.fog.color, mistDensity, mistTop);
    lake.setHeightFog(activePreset.fog.color, mistDensity * 1.15, mistTop);
  };

  const selectMood = (id: TimeOfDayId, showToast = true) => {
    activePreset = lighting.applyPreset(id, sky.material, sky.iblScene);
    terrain.setCloudShadows(activePreset.terrain.cloudShadowStrength);
    lake.applyMood(activePreset, lighting.activeKeyDirection);
    forest.applySss(
      lighting.activeKeyDirection,
      activePreset.sss.color,
      activePreset.sss.strength,
    );
    postProcessing.setGrading(activePreset.grading);
    tower.applyMood(
      activePreset.lights.cabinWindowWarmth,
      activePreset.lights.cabinLampIntensity,
      0,
    );
    syncWeatherToMood(id);
    if (showToast) {
      hud.showMoodToast(activePreset.label, id);
    }
  };
  selectMood(1, false);

  const closeActiveModalsAndLock = () => {
    radioOverlay.close();
    sectorMap.close();
    gameOverlays.hidePause();
    if (gamePhase === 'paused') gamePhase = 'playing';
    if (gamePhase === 'playing') input.requestPointerLock();
  };

  const sectorMap = createSectorMap(uiRoot, () => {
    if (gamePhase === 'playing') input.requestPointerLock();
  });

  const makeCurrentCtx = () => {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    return anomalyManager.makeCtx(
      camera.position,
      dir,
      tools.searchlightOn,
      tools.getBeamOrigin(),
      dir,
      tools.thermalOn ? 1 : 0,
      elapsedTime,
    );
  };

  const radioOverlay = createRadioOverlay(uiRoot, {
    onSubmit: (sector, category, detailId) => {
      if (!powerOnline || radioTransmitTimer !== null) return;
      const delaySec = anomalyManager.getRadioDelaySeconds();
      radioOverlay.setTransmitting(true, `Contacting Dispatch (${delaySec.toFixed(1)}s)...`);
      sound.playRadioTransmit();

      radioTransmitTimer = window.setTimeout(() => {
        radioTransmitTimer = null;
        const result = anomalyManager.submitReport(sector, category, detailId, makeCurrentCtx());
        if (result.batteryBonus > 0) {
          tools.rechargeBattery(result.batteryBonus);
        }
        radioOverlay.setTransmitting(false, result.message);
        hud.showDispatchSubtitle(result.message, 6000);
        sound.playRadioReply(result.matched);
        if (result.matched) {
          radioOverlay.close();
          if (gamePhase === 'playing') input.requestPointerLock();
        }
      }, delaySec * 1000);
    },
    onClose: () => {
      if (gamePhase === 'playing') input.requestPointerLock();
    },
  });

  const startShift = (shiftId: ShiftId) => {
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }
    const def = shiftClock.start(shiftId);
    anomalyManager.reset(shiftId === 'tutorial' ? 6 : 12);
    tools.reset();
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    setPowerState(true, false);
    breakerTimer = 42 + Math.random() * 35;

    player.setPose(TOWER_POS.x, TOWER_POS.z + 0.35, 0, -4);
    gamePhase = 'playing';
    selectMood(def.startMood, true);

    menu.setVisible(false);
    radioOverlay.close();
    sectorMap.close();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();

    sound.unlock();
    input.requestPointerLock();

    if (shiftId === 'tutorial') {
      hud.showDispatchSubtitle(
        'Dispatch: Welcome to Ridge 9. Use [RMB] Binoculars to scan the valley, [M] Map, [R] Radio.',
        6000,
      );
    } else {
      hud.showDispatchSubtitle(`Dispatch: ${def.title} started. Watch sectors A1–D4 until 06:00 AM.`, 4800);
    }
  };

  const triggerFail = (reason: string) => {
    if (gamePhase === 'failed') return;
    gamePhase = 'failed';
    shiftClock.active = false;
    input.exitPointerLock();
    radioOverlay.close();
    sectorMap.close();
    tools.setThermal(false);

    if (shiftClock.currentShift.isEndless) {
      saveEndlessRecord(shiftClock.elapsedSeconds, anomalyManager.correct);
    }

    gameOverlays.showFail(
      reason,
      anomalyManager.correct,
      formatDuration(shiftClock.elapsedSeconds),
    );
  };

  const triggerShiftComplete = () => {
    if (gamePhase === 'summary') return;
    gamePhase = 'summary';
    input.exitPointerLock();
    radioOverlay.close();
    sectorMap.close();
    tools.setThermal(false);
    selectMood(4, false); // Fade gently to Misty Dawn relief!
    sound.playDawnChord();

    const curIdx = SHIFT_ORDER.indexOf(shiftClock.currentShift.id);
    const hasNext = curIdx >= 0 && curIdx < SHIFT_ORDER.length - 1;
    gameOverlays.showSummary({
      shiftTitle: shiftClock.currentShift.title,
      correct: anomalyManager.correct,
      missed: anomalyManager.missed,
      falseAlarms: anomalyManager.falseAlarms,
      grade: anomalyManager.getGrade(),
      hasNextShift: hasNext,
    });
  };

  const returnToMenu = () => {
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }
    anomalyManager.clearAll();
    shiftClock.reset();
    tools.reset();
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    setPowerState(true, false);
    radioOverlay.close();
    sectorMap.close();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();
    selectMood(1, false);
    player.setPose(TOWER_POS.x, TOWER_POS.z + 0.35, 0, -4);
    gamePhase = 'menu';
    input.exitPointerLock();
    menu.setVisible(true);
  };

  let settings: Ridge9Settings = loadSettings();
  let settingsReturnTo: 'menu' | 'pause' = 'menu';

  const toggleFullscreen = () => {
    if (window.ridge9Desktop?.isElectron) {
      void window.ridge9Desktop.toggleFullscreen();
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  let resizeRef: ReturnType<typeof attachResizeHandler> | null = null;
  const applySettings = (next: Ridge9Settings, persist = true) => {
    settings = { ...next };
    if (persist) saveSettings(settings);

    const spec = QUALITY_PRESET_SPECS[settings.qualityTier];
    postProcessing.setQualityTier(settings.qualityTier);
    postProcessing.setBrightness(settings.brightness);
    lake.setReflectionsEnabled(spec.reflectionsEnabled);
    lake.setReflectionScale(spec.reflectionScale);
    lighting.setShadowQuality(spec.shadowMapSize);
    weather.setQualityEnabled(spec.weatherEffectsEnabled);
    weather.setRainDrawCount(spec.rainDropCount);
    resizeRef?.setPixelRatioCap(spec.pixelRatioCap);

    sound.setMasterVolume(settings.masterVolume);
    sound.setAmbienceVolume(settings.ambienceVolume);
    sound.setSfxVolume(settings.sfxVolume);
    sound.setMuted(settings.muted);

    player.sensitivityScale = settings.mouseSensitivity;
    player.invertY = settings.invertY;
  };

  const settingsOverlay = createSettingsOverlay(uiRoot, settings, {
    onChange: (next) => applySettings(next, true),
    onReset: () => {
      const fresh = resetSettings();
      applySettings(fresh, false);
      return fresh;
    },
    onToggleFullscreen: toggleFullscreen,
    onClose: () => {
      if (settingsReturnTo === 'pause' && gamePhase === 'paused') {
        gameOverlays.showPause();
      } else if (settingsReturnTo === 'menu' && gamePhase === 'menu') {
        menu.setVisible(true);
      }
    },
  });

  const gameOverlays = createGameOverlays(uiRoot, {
    onResume: () => closeActiveModalsAndLock(),
    onOpenSettings: () => {
      settingsReturnTo = 'pause';
      gameOverlays.hidePause();
      settingsOverlay.open(settings);
    },
    onRestart: () => startShift(shiftClock.currentShift.id),
    onNextShift: () => {
      const idx = SHIFT_ORDER.indexOf(shiftClock.currentShift.id);
      const nextId = SHIFT_ORDER[Math.min(SHIFT_ORDER.length - 1, idx + 1)];
      startShift(nextId);
    },
    onReturnMenu: () => returnToMenu(),
  });

  const menu = createMainMenu(uiRoot, {
    onStartShift: (shiftId) => startShift(shiftId),
    onOpenSettings: () => {
      settingsReturnTo = 'menu';
      menu.setVisible(false);
      settingsOverlay.open(settings);
    },
    onQuitDesktop: () => window.ridge9Desktop?.quit(),
  });

  // 7. Input Handling
  let currentFovScale = 1.0;

  const openRadio = () => {
    if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
    if (radioOverlay.isOpen()) {
      radioOverlay.close();
      input.requestPointerLock();
      return;
    }
    sectorMap.close();
    const tel = player.getTelemetry();
    input.exitPointerLock();
    sound.playRadioOpen();
    radioOverlay.setPowerOnline(powerOnline);
    radioOverlay.open(tel.sector);
  };

  const openMap = () => {
    if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
    if (sectorMap.isOpen()) {
      sectorMap.close();
      input.requestPointerLock();
      return;
    }
    radioOverlay.close();
    input.exitPointerLock();
    const tel = player.getTelemetry();
    sectorMap.updateHeading(tel.headingDeg, tel.sector);
    sectorMap.open();
  };

  const input = new InputManager(canvas, {
    onToggleSearchlight: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
      const on = tools.toggleSearchlight();
      sound.playToggleClick(on);
    },
    onToggleThermal: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
      const ok = tools.toggleThermal();
      sound.playThermalToggle(ok);
      if (!ok && tools.battery <= 4) {
        hud.showDispatchSubtitle('Thermal scope battery depleted — recharge at desk dock [E].', 3200);
      }
    },
    onToggleRadio: openRadio,
    onToggleMap: openMap,
    onInteract: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const target = tower.getInteractableTarget(camera.position, dir);
      if (!target) return;

      if (target.id === 'radio') openRadio();
      else if (target.id === 'map') openMap();
      else if (target.id === 'charger') {
        if (!powerOnline) {
          hud.showDispatchSubtitle('Charger offline — reset breaker panel first [E].', 3200);
        } else {
          tools.rechargeBattery(100);
          sound.playToggleClick(true);
          hud.showDispatchSubtitle('Thermal scope battery recharged to 100%.', 2400);
        }
      } else if (target.id === 'breaker') {
        if (!powerOnline) {
          setPowerState(true, false);
          anomalyManager.clearEventById('power_surge', makeCurrentCtx());
          sound.playBreakerSnap(true);
          hud.showDispatchSubtitle('Breaker reset — cabin power & radio restored.', 3000);
        } else {
          hud.showDispatchSubtitle('Breaker panel is already online.', 2000);
        }
      }
    },
    onEscape: () => {
      if (settingsOverlay.isOpen()) {
        settingsOverlay.close();
        if (settingsReturnTo === 'pause' && gamePhase === 'paused') {
          gameOverlays.showPause();
        } else if (settingsReturnTo === 'menu' && gamePhase === 'menu') {
          menu.setVisible(true);
        }
        return;
      }
      if (gamePhase === 'menu' || gamePhase === 'summary' || gamePhase === 'failed') return;
      if (radioOverlay.isOpen()) {
        radioOverlay.close();
        input.requestPointerLock();
        return;
      }
      if (sectorMap.isOpen()) {
        sectorMap.close();
        input.requestPointerLock();
        return;
      }
      if (gamePhase === 'paused') {
        closeActiveModalsAndLock();
      } else {
        gamePhase = 'paused';
        input.exitPointerLock();
        gameOverlays.showPause();
      }
    },
    onDebugSpawnEvent: () => {
      if (!import.meta.env.DEV || gamePhase !== 'playing') return;
      const name = anomalyManager.spawnRandomDebugEvent(makeCurrentCtx());
      if (name) hud.showDispatchSubtitle(`[DEV] Spawned: ${name}`, 2800);
    },
    onToggleFps: () => {
      hud.toggleFps();
    },
    onToggleMute: () => {
      const muted = sound.toggleMute();
      settings = { ...settings, muted };
      saveSettings(settings);
      settingsOverlay.syncValues(settings);
      hud.showDispatchSubtitle(muted ? 'Audio muted [V]' : 'Audio unmuted [V]', 1600);
    },
    onToggleFullscreen: toggleFullscreen,
    onSelectMood: (id) => {
      if (!import.meta.env.DEV) return;
      selectMood(id, true);
    },
    onPointerLockChange: (locked) => {
      document.body.classList.toggle('pointer-locked', locked);
    },
    onMouseDelta: (dx, dy) => {
      if (gamePhase !== 'playing' || radioOverlay.isOpen() || sectorMap.isOpen() || settingsOverlay.isOpen()) return;
      player.applyLookDelta(dx, dy, currentFovScale);
    },
    onZoomChange: (zoomed) => {
      debugZoomOverride = null;
      if (gamePhase === 'playing' && !settingsOverlay.isOpen()) {
        sound.playBinocularsClick(zoomed);
      }
    },
  });

  canvas.addEventListener('click', () => {
    if (gamePhase === 'playing' && !radioOverlay.isOpen() && !sectorMap.isOpen() && !settingsOverlay.isOpen() && !input.state.pointerLocked) {
      sound.unlock();
      input.requestPointerLock();
    }
  });

  // 8. Resize + Initial Persisted Settings Application
  const resize = attachResizeHandler(renderer, camera, (w, h) => {
    postProcessing.setSize(w, h);
    lake.setSize(w, h);
  });
  resizeRef = resize;
  applySettings(settings, false);

  // 9. Dev Debug Bridge (STRICTLY stripped from production / Steam builds!)
  if (import.meta.env.DEV) {
    window.__RIDGE9_DEBUG__ = {
    setPose(x, z, headingDeg, pitchDeg) {
      player.setPose(x, z, headingDeg, pitchDeg);
    },
    setZoom(zoomed) {
      debugZoomOverride = zoomed;
    },
    setSearchlight(on) {
      tools.setSearchlight(on);
    },
    setThermal(on) {
      tools.setThermal(on);
    },
    setMood(id) {
      selectMood(id, true);
    },
    setFpsVisible(visible) {
      hud.setFpsVisible(visible);
    },
    setMenuVisible(visible) {
      menu.setVisible(visible);
    },
    startShift(id) {
      startShift(id);
    },
    spawnEvent(id) {
      const st = anomalyManager.spawnById(id, makeCurrentCtx());
      return st ? st.def.name : null;
    },
    clearEvents() {
      anomalyManager.clearAll();
    },
    tripBreaker(green = false) {
      setPowerState(false, green);
    },
    jumpToClock(minutes) {
      shiftClock.jumpToMinutes(minutes);
    },
    openOverlay(type) {
      radioOverlay.close();
      sectorMap.close();
      gameOverlays.hidePause();
      if (type === 'radio') {
        gamePhase = 'playing';
        radioOverlay.setPowerOnline(powerOnline);
        radioOverlay.open(player.getTelemetry().sector);
      } else if (type === 'map') {
        gamePhase = 'playing';
        sectorMap.open();
      } else if (type === 'pause') {
        gamePhase = 'paused';
        gameOverlays.showPause();
      } else {
        gamePhase = 'playing';
      }
    },
    triggerFail(reason = 'Wildfire Uncontained — Campfire spread across Sector A3.') {
      triggerFail(reason);
    },
    getTelemetry() {
      return player.getTelemetry();
    },
    getGameState() {
      return {
        phase: gamePhase,
        shift: shiftClock.currentShift.id,
        clock: shiftClock.getFormattedClock(),
        powerOnline,
        battery: Math.round(tools.battery),
        summary: anomalyManager.getSummary(),
      };
    },
    getRenderStats() {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        trees: forest.treeCount,
        clutter: forest.clutterCount,
        mood: activePreset.label,
      };
    },
    setQualityTier(tier) {
      applySettings({ ...settings, qualityTier: tier }, false);
    },
    snapToolsNow() {
      const z = debugZoomOverride ?? input.state.zoomHeld;
      for (let i = 0; i < 40; i++) {
        tools.update(0.05, elapsedTime, z);
      }
    },
  };
  }

  // Unlock Web Audio cleanly on first pointer/key gesture
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
  window.addEventListener('keydown', () => sound.unlock(), { once: true });

  // 10. Main Render Loop
  let rafId = 0;
  let lastTime = performance.now();
  let elapsedTime = 0;
  let stepAccum = 0;
  let prevPosX = camera.position.x;
  let prevPosZ = camera.position.z;
  const tmpCamDir = new THREE.Vector3();

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    if (webglLost) return;
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsedTime += dt;

    // 1. Weather, Lightning Flashes & Wind Sway
    const weatherState = weather.update(dt, elapsedTime, camera.position, (delaySec, strength) => {
      sound.scheduleThunder(delaySec, strength);
    });
    breakerShake *= Math.exp(-6.5 * dt);

    sky.update(elapsedTime);
    terrain.update(elapsedTime);
    terrain.setRainWetness(weatherState.rainIntensity);
    lake.update(elapsedTime);
    lake.setWeather(weatherState.rainIntensity, weatherState.windStrength, weatherState.lightningFlash);
    forest.updateWind(elapsedTime, weatherState.windStrength);
    tower.update(elapsedTime, weatherState.windStrength, weatherState.rainIntensity);
    landmarks.update(elapsedTime, activePreset.lights.beaconScale);

    const activePlay = gamePhase === 'playing' && !radioOverlay.isOpen() && !sectorMap.isOpen() && !settingsOverlay.isOpen();
    const zoomHeld = activePlay ? (debugZoomOverride ?? input.state.zoomHeld) : false;
    const toolsState = tools.update(
      dt,
      elapsedTime,
      zoomHeld,
      weatherState.rainIntensity,
      weatherState.mistStrength,
    );
    currentFovScale = toolsState.fovScale;

    if (activePlay) {
      player.update(dt, input.state, toolsState.swayPitch, toolsState.swayYaw);
    }

    // Wooden plank footstep cadence tied to real horizontal movement
    const movedDist = Math.hypot(camera.position.x - prevPosX, camera.position.z - prevPosZ);
    prevPosX = camera.position.x;
    prevPosZ = camera.position.z;
    const insideCabin =
      Math.abs(camera.position.x - TOWER_POS.x) < 2.42 &&
      Math.abs(camera.position.z - TOWER_POS.z) < 2.42;
    if (activePlay && movedDist > 0.001 && movedDist < 1.5) {
      stepAccum += movedDist;
      if (stepAccum >= 1.15) {
        stepAccum -= 1.15;
        sound.playFootstep(insideCabin);
      }
    }

    camera.getWorldDirection(tmpCamDir);

    if (gamePhase === 'playing') {
      const clk = shiftClock.update(dt);
      if (clk.triggerDeepMood) {
        selectMood(shiftClock.currentShift.deepMood, true);
        hud.showDispatchSubtitle('Dispatch: Dusk has fallen. Switch to Thermal [T] or Searchlight [F] as needed.', 4500);
      }
      if (clk.reachedDawn) {
        triggerShiftComplete();
      } else {
        // Random breaker surge trips on Night 2 / Night 3 / Endless
        if (powerOnline && shiftClock.currentShift.breakerTripChance > 0) {
          breakerTimer -= dt;
          if (breakerTimer <= 0) {
            breakerTimer = 55 + Math.random() * 55;
            if (Math.random() < shiftClock.currentShift.breakerTripChance) {
              setPowerState(false, false);
              breakerShake = 0.72;
              sound.playBreakerSnap(false);
              hud.showDispatchSubtitle(
                'WARNING: Power surge tripped the breaker! Reset SW wall panel inside cabin [E].',
                5500,
              );
            }
          }
        }

        const evtCtx = anomalyManager.makeCtx(
          camera.position,
          tmpCamDir,
          toolsState.searchlightOn,
          toolsState.beamOrigin,
          toolsState.beamDir,
          toolsState.thermalAmount,
          elapsedTime,
        );
        const evtRes = anomalyManager.update(
          dt,
          shiftClock.currentShift.minShiftTier,
          shiftClock.currentShift.spawnIntervalMin,
          shiftClock.currentShift.spawnIntervalMax,
          shiftClock.currentShift.maxConcurrent,
          shiftClock.currentShift.id === 'tutorial',
          evtCtx,
        );
        if (evtRes.spawnedHint) hud.showDispatchSubtitle(evtRes.spawnedHint, 6500);
        if (evtRes.failReason) triggerFail(evtRes.failReason);
      }
    }

    // Dynamic ambient soundscape (indoor/outdoor wind & rain, silence-on-anomaly, drone)
    const anomSummary = anomalyManager.getSummary();
    sound.updateAmbience(dt, {
      insideCabin,
      windStrength: weatherState.windStrength,
      rainIntensity: weatherState.rainIntensity,
      isNight: activePreset.id === 2 || activePreset.id === 3,
      activeAnomalyCount: anomSummary.activeAnomalyCount,
      stalkerStage: anomSummary.stalkerStage,
      thermalOn: toolsState.thermalActive,
      powerOnline,
      surgeActive: surgeGreen,
      menuActive: gamePhase === 'menu',
      elapsedTime,
    });

    // Cabin interior lighting reacts cleanly to breaker outage, green surge & Time-of-Day
    const flicker =
      surgeGreen
        ? Math.sin(elapsedTime * 31.0) > 0 ? 1.35 : 0.22
        : activePreset.lights.cabinLampIntensity > 4
          ? 1.0 + Math.sin(elapsedTime * 7.3) * 0.025 + Math.sin(elapsedTime * 19.1) * 0.015
          : 1.0;

    if (!powerOnline && !surgeGreen) {
      lighting.cabinFillLight.intensity = 0.0;
      lighting.deskLampLight.intensity = 0.0;
    } else {
      lighting.cabinFillLight.color.setHex(surgeGreen ? 0x56f588 : 0xffc680);
      lighting.cabinFillLight.intensity =
        (surgeGreen ? 7.5 : activePreset.lights.cabinLampIntensity) * flicker;
      lighting.deskLampLight.intensity =
        (surgeGreen ? 2.5 : activePreset.lights.deskLampIntensity) * flicker;
    }
    tower.applyMood(
      activePreset.lights.cabinWindowWarmth,
      powerOnline ? activePreset.lights.cabinLampIntensity * flicker : 0,
      toolsState.zoomAmount,
    );

    // Subtle lightning flash lighting boost + thunder/breaker micro camera shake
    lighting.hemiLight.intensity = activePreset.lights.hemiIntensity + weatherState.lightningFlash * 1.45;
    postProcessing.setLightningExposure(weatherState.lightningFlash);
    postProcessing.setThermal(toolsState.thermalAmount, elapsedTime);

    const shakeMag = Math.max(weatherState.shakeAmount * 0.09, breakerShake * 0.055);
    const savedCamX = camera.position.x;
    const savedCamY = camera.position.y;
    if (shakeMag > 0.002) {
      camera.position.x += Math.sin(elapsedTime * 57.0) * shakeMag;
      camera.position.y += Math.cos(elapsedTime * 49.0) * shakeMag;
    }

    const telemetry = player.getTelemetry();
    if (sectorMap.isOpen()) {
      sectorMap.updateHeading(telemetry.headingDeg, telemetry.sector);
    }

    const interactTarget = activePlay ? tower.getInteractableTarget(camera.position, tmpCamDir) : null;

    // 2. Half-resolution planar reflection render pass (skip local rain streaks & mist for crispness)
    lake.renderReflection(renderer, scene, camera, [weather.rainMesh, weather.mistGroup]);

    // 3. Main Linear HDR pass -> Selective UnrealBloomPass -> Contact AO + ACES + Film Grain -> sRGB
    postProcessing.render(scene, camera);

    // Restore camera after transient micro-shake so player position never drifts
    camera.position.x = savedCamX;
    camera.position.y = savedCamY;

    hud.update(
      telemetry,
      toolsState.zoomAmount,
      dt,
      {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      },
      activePreset.label,
      {
        visible: gamePhase === 'playing' || gamePhase === 'paused',
        shiftLabel: shiftClock.currentShift.id.toUpperCase().replace('NIGHT', 'NIGHT '),
        clockText: shiftClock.getFormattedClock(),
        trust: anomalyManager.trust,
        maxTrust: anomalyManager.maxTrust,
        thermalAmount: toolsState.thermalAmount,
        battery: toolsState.battery,
        powerOnline,
        interactLabel: interactTarget?.label ?? null,
      },
    );
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    if (radioTransmitTimer !== null) window.clearTimeout(radioTransmitTimer);
    resize.dispose();
    input.dispose();
    menu.dispose();
    settingsOverlay.dispose();
    radioOverlay.dispose();
    sectorMap.dispose();
    gameOverlays.dispose();
    hud.dispose();
    tools.dispose();
    weather.dispose();
    tower.dispose();
    landmarks.dispose();
    forest.dispose();
    lake.dispose();
    sky.dispose();
    terrain.dispose();
    textures.dispose();
    lighting.dispose();
    postProcessing.dispose();
    sound.dispose();
    rendererBundle.dispose();
    renderer.dispose();
  });
}

bootstrap();
