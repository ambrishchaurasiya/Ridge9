import * as THREE from 'three';
import './ui/styles.css';

import { SoundEngine } from './audio/soundEngine';
import { InputManager } from './engine/input';
import {
  createLightingRig,
  type TimeOfDayId,
  type TimeOfDayPreset,
} from './engine/lighting';
import { createPostProcessing } from './engine/postProcessing';
import { createRenderer } from './engine/renderer';
import { attachResizeHandler } from './engine/resize';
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
import { TOWER_DECK_Y, TOWER_POS } from './world/constants';
import { createLake } from './world/lake';
import { createLandmarks } from './world/landmarks';
import { createProceduralTextureLibrary } from './world/proceduralTextures';
import { createSkyDome } from './world/sky';
import { createTerrainMesh } from './world/terrain';
import { createLookoutTower } from './world/tower';
import { createForestAndRocks } from './world/trees';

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

  // 1. Engine & Linear HDR WebGL2 Renderer
  const { renderer } = createRenderer(canvas);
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
      sound.playToggleClick(false);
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
      sound.playToggleClick(true);

      radioTransmitTimer = window.setTimeout(() => {
        radioTransmitTimer = null;
        const result = anomalyManager.submitReport(sector, category, detailId, makeCurrentCtx());
        if (result.batteryBonus > 0) {
          tools.rechargeBattery(result.batteryBonus);
        }
        radioOverlay.setTransmitting(false, result.message);
        hud.showDispatchSubtitle(result.message, 6000);
        sound.playToggleClick(result.matched);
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
    selectMood(def.startMood, true);

    menu.setVisible(false);
    radioOverlay.close();
    sectorMap.close();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();
    gamePhase = 'playing';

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

  const gameOverlays = createGameOverlays(uiRoot, {
    onResume: () => closeActiveModalsAndLock(),
    onRestart: () => startShift(shiftClock.currentShift.id),
    onNextShift: () => {
      const idx = SHIFT_ORDER.indexOf(shiftClock.currentShift.id);
      const nextId = SHIFT_ORDER[Math.min(SHIFT_ORDER.length - 1, idx + 1)];
      startShift(nextId);
    },
    onReturnMenu: () => returnToMenu(),
  });

  const menu = createMainMenu(uiRoot, (shiftId) => {
    startShift(shiftId);
  });

  // 7. Input Handling
  let currentFovScale = 1.0;

  const openRadio = () => {
    if (gamePhase !== 'playing') return;
    if (radioOverlay.isOpen()) {
      radioOverlay.close();
      input.requestPointerLock();
      return;
    }
    sectorMap.close();
    const tel = player.getTelemetry();
    input.exitPointerLock();
    radioOverlay.setPowerOnline(powerOnline);
    radioOverlay.open(tel.sector);
  };

  const openMap = () => {
    if (gamePhase !== 'playing') return;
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
      if (gamePhase !== 'playing') return;
      const on = tools.toggleSearchlight();
      sound.playToggleClick(on);
    },
    onToggleThermal: () => {
      if (gamePhase !== 'playing') return;
      const ok = tools.toggleThermal();
      sound.playToggleClick(ok);
      if (!ok && tools.battery <= 4) {
        hud.showDispatchSubtitle('Thermal scope battery depleted — recharge at desk dock [E].', 3200);
      }
    },
    onToggleRadio: openRadio,
    onToggleMap: openMap,
    onInteract: () => {
      if (gamePhase !== 'playing') return;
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
          sound.playToggleClick(true);
          hud.showDispatchSubtitle('Breaker reset — cabin power & radio restored.', 3000);
        } else {
          hud.showDispatchSubtitle('Breaker panel is already online.', 2000);
        }
      }
    },
    onEscape: () => {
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
      if (gamePhase !== 'playing') return;
      const name = anomalyManager.spawnRandomDebugEvent(makeCurrentCtx());
      if (name) hud.showDispatchSubtitle(`[DEV] Spawned: ${name}`, 2800);
    },
    onToggleFps: () => {
      hud.toggleFps();
    },
    onSelectMood: (id) => {
      selectMood(id, true);
    },
    onPointerLockChange: () => {
      // Esc is handled cleanly by onEscape when playing; avoid snapping back to menu
    },
    onMouseDelta: (dx, dy) => {
      if (gamePhase !== 'playing' || radioOverlay.isOpen() || sectorMap.isOpen()) return;
      player.applyLookDelta(dx, dy, currentFovScale);
    },
    onZoomChange: () => {
      debugZoomOverride = null;
    },
  });

  canvas.addEventListener('click', () => {
    if (gamePhase === 'playing' && !radioOverlay.isOpen() && !sectorMap.isOpen() && !input.state.pointerLocked) {
      sound.unlock();
      input.requestPointerLock();
    }
  });

  // 8. Resize
  const resize = attachResizeHandler(renderer, camera, (w, h) => {
    postProcessing.setSize(w, h);
  });

  // 9. Dev Debug Bridge (hidden from UI hints)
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
    snapToolsNow() {
      const z = debugZoomOverride ?? input.state.zoomHeld;
      for (let i = 0; i < 40; i++) {
        tools.update(0.05, elapsedTime, z);
      }
    },
  };

  // 10. Main Render Loop
  let rafId = 0;
  let lastTime = performance.now();
  let elapsedTime = 0;
  const tmpCamDir = new THREE.Vector3();

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsedTime += dt;

    sky.update(elapsedTime);
    terrain.update(elapsedTime);
    lake.update(elapsedTime);
    tower.update(elapsedTime);
    landmarks.update(elapsedTime, activePreset.lights.beaconScale);

    const activePlay = gamePhase === 'playing' && !radioOverlay.isOpen() && !sectorMap.isOpen();
    const zoomHeld = activePlay ? (debugZoomOverride ?? input.state.zoomHeld) : false;
    const toolsState = tools.update(dt, elapsedTime, zoomHeld);
    currentFovScale = toolsState.fovScale;

    if (activePlay) {
      player.update(dt, input.state, toolsState.swayPitch, toolsState.swayYaw);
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

    // Thermal Scope post-processing blend
    postProcessing.setThermal(toolsState.thermalAmount, elapsedTime);

    const telemetry = player.getTelemetry();
    if (sectorMap.isOpen()) {
      sectorMap.updateHeading(telemetry.headingDeg, telemetry.sector);
    }

    const interactTarget = activePlay ? tower.getInteractableTarget(camera.position, tmpCamDir) : null;
    postProcessing.render(scene, camera);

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
    radioOverlay.dispose();
    sectorMap.dispose();
    gameOverlays.dispose();
    hud.dispose();
    tools.dispose();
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
    renderer.dispose();
  });
}

bootstrap();
