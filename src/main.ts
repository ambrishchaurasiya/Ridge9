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
import { ShiftClock } from './gameplay/shiftClock';
import { DEFAULT_FOV, LookoutTools } from './gameplay/tools';
import { createHud } from './ui/hud';
import { createMainMenu } from './ui/mainMenu';
import { createSectorMap } from './ui/sectorMap';
import { TOWER_DECK_Y, TOWER_POS } from './world/constants';
import { createLake } from './world/lake';
import { createLandmarks } from './world/landmarks';
import { createProceduralTextureLibrary } from './world/proceduralTextures';
import { createSkyDome } from './world/sky';
import { createTerrainMesh } from './world/terrain';
import { createLookoutTower } from './world/tower';
import { createForestAndRocks } from './world/trees';

export interface Ridge9DebugHandle {
  setPose: (x: number, z: number, headingDeg: number, pitchDeg: number) => void;
  setZoom: (zoomed: boolean) => void;
  setSearchlight: (on: boolean) => void;
  setMood: (id: TimeOfDayId) => void;
  setFpsVisible: (visible: boolean) => void;
  setMenuVisible: (visible: boolean) => void;
  getTelemetry: () => ReturnType<PlayerController['getTelemetry']>;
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

  // 1. Engine & Linear HDR WebGL2 Renderer (single ACES pass lives in postProcessing.ts)
  const { renderer } = createRenderer(canvas);
  const postProcessing = createPostProcessing(renderer);
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    DEFAULT_FOV,
    window.innerWidth / Math.max(window.innerHeight, 1),
    0.1,
    2200,
  );

  // 2. Pure-code Seamless Procedural PBR & Alpha-Cut Texture Library
  const textures = createProceduralTextureLibrary();

  // 3. Dynamic Time-of-Day Lighting Rig + PMREM IBL + Atmospheric Sky
  const lighting = createLightingRig(
    renderer,
    scene,
    new THREE.Vector3(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z),
    TOWER_DECK_Y,
  );
  const sky = createSkyDome(lighting.sunDirection);
  scene.add(sky.mesh);

  // 4. World: Domain-Warped Terrain, Lake, Alpha-Cut Forest & SSS, Landmarks, Tower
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

  // 5. Audio & Gameplay Systems
  const sound = new SoundEngine();
  const player = new PlayerController(camera);
  const tools = new LookoutTools(scene, camera);
  const anomalyManager = new AnomalyManager();
  const shiftClock = new ShiftClock();
  void anomalyManager;

  // 6. Minimal UI
  const hud = createHud(uiRoot);
  const sectorMap = createSectorMap();
  void sectorMap;

  let activePreset: TimeOfDayPreset = lighting.applyPreset(1, sky.material, sky.iblScene);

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

  // Initial sync for Default Preset 1 (Golden Sunset)
  selectMood(1, false);

  let enteredOnce = false;
  let debugZoomOverride: boolean | null = null;

  const menu = createMainMenu(uiRoot, () => {
    enteredOnce = true;
    sound.unlock();
    menu.setVisible(false);
    input.requestPointerLock();
  });

  // 7. Input Handling (includes temporary Phase B debug keys 1-5)
  let currentFovScale = 1.0;

  const input = new InputManager(canvas, {
    onToggleSearchlight: () => {
      const on = tools.toggleSearchlight();
      sound.playToggleClick(on);
    },
    onToggleFps: () => {
      hud.toggleFps();
    },
    onSelectMood: (id) => {
      selectMood(id, true);
    },
    onPointerLockChange: (locked) => {
      if (locked) {
        enteredOnce = true;
        menu.setVisible(false);
      } else if (!enteredOnce) {
        menu.setVisible(true);
      }
    },
    onMouseDelta: (dx, dy) => {
      player.applyLookDelta(dx, dy, currentFovScale);
    },
    onZoomChange: () => {
      debugZoomOverride = null;
    },
  });

  canvas.addEventListener('click', () => {
    if (enteredOnce && !input.state.pointerLocked) {
      sound.unlock();
      input.requestPointerLock();
    }
  });

  // 8. Resize Handling
  const resize = attachResizeHandler(renderer, camera, (w, h) => {
    postProcessing.setSize(w, h);
  });

  // 9. Debug / inspection bridge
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
    setMood(id) {
      selectMood(id, true);
    },
    setFpsVisible(visible) {
      hud.setFpsVisible(visible);
    },
    setMenuVisible(visible) {
      menu.setVisible(visible);
    },
    getTelemetry() {
      return player.getTelemetry();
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

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsedTime += dt;

    shiftClock.update(dt);
    sky.update(elapsedTime);
    terrain.update(elapsedTime);
    lake.update(elapsedTime);
    tower.update(elapsedTime);
    landmarks.update(elapsedTime, activePreset.lights.beaconScale);

    const zoomHeld = debugZoomOverride ?? input.state.zoomHeld;
    const toolsState = tools.update(dt, elapsedTime, zoomHeld);
    currentFovScale = toolsState.fovScale;

    // Subtle flicker on warm cabin tungsten bulb when on (Twilight/Night/Storm) + clear glass in binoculars
    const flicker =
      activePreset.lights.cabinLampIntensity > 4
        ? 1.0 + Math.sin(elapsedTime * 7.3) * 0.025 + Math.sin(elapsedTime * 19.1) * 0.015
        : 1.0;
    lighting.cabinFillLight.intensity = activePreset.lights.cabinLampIntensity * flicker;
    lighting.deskLampLight.intensity = activePreset.lights.deskLampIntensity * flicker;
    tower.applyMood(
      activePreset.lights.cabinWindowWarmth,
      activePreset.lights.cabinLampIntensity * flicker,
      toolsState.zoomAmount,
    );

    player.update(dt, input.state, toolsState.swayPitch, toolsState.swayYaw);

    const telemetry = player.getTelemetry();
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
    );
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    resize.dispose();
    input.dispose();
    menu.dispose();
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
