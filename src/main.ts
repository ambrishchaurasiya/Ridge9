import * as THREE from 'three';
import './ui/styles.css';

import { SoundEngine } from './audio/soundEngine';
import { loadCC0Assets } from './engine/assetLoader';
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
  DRAW_DISTANCE_RADIUS,
  QUALITY_PRESET_SPECS,
  loadSettings,
  resetSettings,
  saveSettings,
  type AnisotropyLevel,
  type DrawDistanceTier,
  type Ridge9Settings,
} from './engine/settings';
import { AnomalyManager } from './gameplay/anomalyManager';
import { PlayerController } from './gameplay/playerController';
import { loadSavedGame, saveGame, type GameMode } from './gameplay/saveSystem';
import {
  SHIFT_ORDER,
  ShiftClock,
  formatDuration,
  saveEndlessRecord,
  type ShiftId,
} from './gameplay/shiftClock';
import {
  CARGO_DEFS,
  getContractDestinations,
  timeModeToMoodId,
  type DeliveryContract,
} from './gameplay/deliveryContracts';
import { type SecretDef } from './gameplay/secrets';
import {
  createDefaultUpgrades,
  getNextUpgradeCost,
  getWarmthDrainMult,
  normalizeUpgrades,
  type UpgradeId,
  type UpgradeLevels,
} from './gameplay/upgrades';
import { SurvivalSystem, type SurvivalState } from './gameplay/survival';
import { DEFAULT_FOV, LookoutTools } from './gameplay/tools';
import { createCareerHud } from './ui/careerHud';
import { createGameOverlays } from './ui/gameOverlays';
import { createGarageOverlay } from './ui/garageOverlay';
import { createHud, type ObjectiveItem, type TutorialKeyHint } from './ui/hud';
import { createJobBoardOverlay } from './ui/jobBoardOverlay';
import { createLoadingScreen } from './ui/loadingScreen';
import { createMainMenu } from './ui/mainMenu';
import { createNoteOverlay } from './ui/noteOverlay';
import { createRadioOverlay } from './ui/radioOverlay';
import {
  createSandboxHud,
  type ExploreSpawnId,
  type ExploreStartOptions,
  type ExploreWeatherMode,
} from './ui/sandboxHud';
import { createSectorMap } from './ui/sectorMap';
import { createSettingsOverlay } from './ui/settingsOverlay';
import { createBiomeAtmosphereFX } from './world/atmosphere';
import {
  BIOME_ATMOSPHERES,
  SEA_LEVEL,
  getBiomeAt,
  getWorldHeight,
  getWorldNormal,
  getWorldPois,
  type BiomeId,
  type WorldPoi,
} from './world/biomes';
import { createCC0WorldProps } from './world/cc0Props';
import { createChunkManager, type ChunkStats } from './world/chunkManager';
import { createGroundCompound } from './world/compound';
import { COMPOUND_LAYOUT, SpatialColliderGrid, type ShelterBox } from './world/colliders';
import { TOWER_DECK_Y, TOWER_POS, getCompassCardinal, getSectorFromWorldXZ } from './world/constants';
import { createDeliveryBeacon } from './world/deliveryBeacon';
import { createGroundCover } from './world/groundCover';
import { createLake } from './world/lake';
import { createLandmarks } from './world/landmarks';
import { createProceduralTextureLibrary } from './world/proceduralTextures';
import { createSecretsWorld } from './world/secretsWorld';
import { DEFAULT_WORLD_SEED, generateRandomSeed, getWorldSeed, setWorldSeed } from './world/seed';
import { createSkyDome } from './world/sky';
import { STORY_NOTES, createStoryNotesWorld, getDispatchIntroForShift, type StoryNoteDef } from './world/storyNotes';
import { createTerrainMesh } from './world/terrain';
import { generateValheimTopographicMap } from './world/topographicMap';
import { createLookoutTower, type CabinInteractableId } from './world/tower';
import { createTrailMarkersAndSurvivalProps } from './world/trailMarkers';
import { createForestAndRocks } from './world/trees';
import { createForestryJeep, type VehicleState } from './world/vehicle';
import { loadDropInActors } from './engine/actorLoader';
import { createPlayerBody, type PlayerBodyAnimState } from './world/playerBody';
import { createStalkerActor } from './world/stalkerActor';
import { createWeatherSystem } from './world/weather';
import { createSeededWorldMapDataUrl } from './world/worldAtlasMap';

type GamePhase = 'menu' | 'playing' | 'paused' | 'summary' | 'failed';
type WorldInteractableId =
  | CabinInteractableId
  | 'jeep'
  | 'jeep_refuel'
  | 'note'
  | 'secret'
  | 'jerry_can'
  | 'generator_refuel'
  | 'garage_shed'
  | 'radio_reset';

export interface Ridge9DebugHandle {
  setPose: (x: number, z: number, headingDeg: number, pitchDeg: number) => void;
  setGroundPose: (x: number, z: number, headingDeg: number, pitchDeg: number) => void;
  setFullPose: (x: number, footY: number, z: number, headingDeg: number, pitchDeg: number, crouching?: boolean) => void;
  setDoorOpen: (open: boolean) => void;
  setCampfireLit: (lit: boolean) => void;
  setZoom: (zoomed: boolean) => void;
  setSearchlight: (on: boolean) => void;
  setThermal: (on: boolean) => void;
  setMood: (id: TimeOfDayId) => void;
  setFpsVisible: (visible: boolean) => void;
  setMenuVisible: (visible: boolean) => void;
  startShift: (id: ShiftId, seed?: string) => void;
  startCareer: (seed?: string) => void;
  openJobBoard: (open: boolean) => void;
  openGarage: (open: boolean) => void;
  acceptContract: (contract: DeliveryContract) => void;
  completeActiveContract: () => void;
  setCareerCash: (amount: number) => void;
  buyUpgrade: (id: UpgradeId) => boolean;
  collectSecret: (id?: string) => boolean;
  setJeepFuel: (pct: number) => void;
  getCareerState: () => {
    mode: GameMode;
    cash: number;
    deliveriesCompleted: number;
    upgrades: UpgradeLevels;
    poweredOutposts: string[];
    foundSecrets: string[];
    activeContract: DeliveryContract | null;
    jeepFuel: number;
  };
  spawnEvent: (id: string) => string | null;
  clearEvents: () => void;
  tripBreaker: (surgeGreen?: boolean) => void;
  jumpToClock: (minutes: number) => void;
  openOverlay: (type: 'radio' | 'map' | 'pause' | 'settings' | 'none') => void;
  setMapView: (mode: 'valley' | 'world') => void;
  triggerFail: (reason?: string) => void;
  triggerTrueEnding: () => void;
  triggerReplacedEnding: () => void;
  triggerUnstuck: () => void;
  setWarmth: (val: number) => void;
  setFuel: (val: number) => void;
  giveFuelCan: () => void;
  collectNote: (id: string) => void;
  openNote: (id: string) => void;
  getSurvivalState: () => SurvivalState & { notesFound: number; collectedNotes: string[] };
  setJeepPose: (x: number, z: number, headingRad: number, headlightsOn?: boolean) => void;
  enterJeep: (enter: boolean) => void;
  setJeepCam: (mode: 'cab' | 'chase') => void;
  getJeepState: () => VehicleState & { inVehicle: boolean };
  getColliderStats: () => { circles: number; boxes: number };
  getAudioEvents: () => { footsteps: number; landings: number; lastGait: string; lastImpact: number; stepTimes: number[] };
  getTelemetry: () => ReturnType<PlayerController['getTelemetry']>;
  getGameState: () => {
    phase: GamePhase;
    shift: ShiftId;
    clock: string;
    powerOnline: boolean;
    battery: number;
    simTime: number;
    doorOpen: boolean;
    campfireLit: boolean;
    inVehicle: boolean;
    summary: ReturnType<AnomalyManager['getSummary']>;
  };
  getRenderStats: () => { calls: number; triangles: number; geometries: number; textures: number; heapMb?: number; trees: number; clutter: number; mood: string; biome: string };
  getAssetStats: () => { cc0Active: boolean; textures: number; hdris: number; models: number; characters: number; placedProps: number };
  setStalkerDemo: (active: boolean, x?: number, z?: number) => void;
  getActorStats: () => { playerBodyLoaded: boolean; stalkerLoaded: boolean; dropInOverrides: number };
  setSeed: (seed: string) => string;
  getSeed: () => string;
  getWorldPois: () => readonly WorldPoi[];
  getChunkStats: () => ChunkStats;
  getBiomeAt: (x: number, z: number) => BiomeId;
  flushChunksNow: (x: number, z: number, steps?: number) => void;
  setQualityTier: (tier: QualityTier) => void;
  setDrawDistance: (dd: DrawDistanceTier) => void;
  setAnisotropy: (lv: AnisotropyLevel) => void;
  snapToolsNow: () => void;
  auditScene: () => Array<{ name: string; meshes: number; inst: number; shadow: number; vis: boolean }>;
  startExplore: (opts: ExploreStartOptions) => void;
  setExplorePanelOpen: (open: boolean) => void;
}

declare global {
  interface Window {
    __RIDGE9_DEBUG__?: Ridge9DebugHandle;
  }
}

async function bootstrap(): Promise<void> {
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
    4200,
  );

  // 2. Editorial Startup Loading Screen + Real CC0 Scanned Assets (with procedural fallback!)
  const loadingScreen = createLoadingScreen(uiRoot);
  const textures = createProceduralTextureLibrary();
  const cc0 = await loadCC0Assets(renderer, (progress, label) => {
    loadingScreen.setProgress(progress, label);
  });
  textures.overrideWithCC0(cc0);

  // 3. Dynamic Lighting Rig + Real Scanned 1K HDRI PMREM IBL + Sky Dome
  const lighting = createLightingRig(
    renderer,
    scene,
    new THREE.Vector3(TOWER_POS.x, TOWER_DECK_Y, TOWER_POS.z),
    TOWER_DECK_Y,
  );
  lighting.setHdriEnvironments(cc0.hdris);
  const sky = createSkyDome(lighting.sunDirection);
  scene.add(sky.mesh);

  // 4. World Geometry
  const terrain = createTerrainMesh(
    textures,
    cc0.textures.forest_floor,
    cc0.textures.dirt_trail,
    getWorldHeight,
  );
  scene.add(terrain.mesh);

  const lake = createLake(lighting.sunDirection, lighting.fog.color, lighting.fog.density);
  scene.add(lake.mesh);

  const colliderGrid = new SpatialColliderGrid();

  const forest = createForestAndRocks(textures, colliderGrid);
  scene.add(forest.group);

  const landmarks = createLandmarks(textures, colliderGrid);
  scene.add(landmarks.group);

  const topoMap = generateValheimTopographicMap();
  const tower = createLookoutTower(textures, topoMap.texture, cc0.textures.wool_fabric);
  scene.add(tower.group);

  const compound = createGroundCompound(textures, colliderGrid);
  scene.add(compound.group);

  const cc0Props = createCC0WorldProps(cc0, colliderGrid);
  scene.add(cc0Props.group);

  const trailWorld = createTrailMarkersAndSurvivalProps(colliderGrid);
  scene.add(trailWorld.group);

  const storyNotes = createStoryNotesWorld();
  scene.add(storyNotes.group);

  const deliveryBeacon = createDeliveryBeacon();
  scene.add(deliveryBeacon.group);

  const secretsWorld = createSecretsWorld();
  scene.add(secretsWorld.group);

  const groundCover = createGroundCover();
  scene.add(groundCover.group);

  const jeep = createForestryJeep();
  scene.add(jeep.group);

  const chunkManager = createChunkManager(cc0, forest.sharedAssets);
  scene.add(chunkManager.group);

  const biomeFX = createBiomeAtmosphereFX();
  scene.add(biomeFX.group);

  const dropInActors = await loadDropInActors();
  const playerBody = createPlayerBody(cc0);
  scene.add(playerBody.group);
  const stalkerActor = createStalkerActor(cc0);
  scene.add(stalkerActor.group);
  let stalkerDemoActive = false;

  colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);

  const survival = new SurvivalSystem();
  try {
    const savedNotes = JSON.parse(window.localStorage.getItem('ridge9_notes_v1') || '[]') as string[];
    if (Array.isArray(savedNotes)) {
      savedNotes.forEach((id) => survival.collectedNotes.add(id));
    }
  } catch {
    // ignore storage errors
  }
  storyNotes.setCollected(survival.collectedNotes);

  const persistCollectedNotes = () => {
    try {
      window.localStorage.setItem('ridge9_notes_v1', JSON.stringify(Array.from(survival.collectedNotes)));
    } catch {
      // ignore storage errors
    }
  };

  let lastSurvival: SurvivalState = {
    warmth: 100,
    generatorFuel: 100,
    hasFuelCan: false,
    warmingActive: false,
    frostIntensity: 0,
    shiverOffset: 0,
    fuelActiveOnShift: false,
    fuelDepletedJustNow: false,
  };
  let fuelWarningShown = false;

  const towerRoofShelter: ShelterBox = {
    minX: TOWER_POS.x - 4.1,
    maxX: TOWER_POS.x + 4.1,
    minY: TOWER_DECK_Y - 0.2,
    maxY: TOWER_DECK_Y + 4.3,
    minZ: TOWER_POS.z - 4.1,
    maxZ: TOWER_POS.z + 4.1,
  };

  // Solid geometry list for searchlight raycast occlusion (never includes cabin glass panes!)
  const allOccluders: THREE.Object3D[] = [
    ...tower.occluders,
    ...compound.occluders,
    terrain.mesh,
  ];
  const allOccludersWithJeep: THREE.Object3D[] = [
    ...allOccluders,
    ...jeep.occluders,
  ];

  const weather = createWeatherSystem();
  scene.add(weather.group);

  // 5. Gameplay Systems
  const sound = new SoundEngine();
  const player = new PlayerController(camera);
  const tools = new LookoutTools(scene, camera);
  const shiftClock = new ShiftClock();

  let gamePhase: GamePhase = 'menu';
  let gameMode: GameMode = 'career';
  let careerCash = 100;
  let deliveriesCompleted = 0;
  let upgrades: UpgradeLevels = createDefaultUpgrades();
  let poweredOutposts = new Set<string>();
  let foundSecrets = new Set<string>();
  let activeContract: DeliveryContract | null = null;
  let contractFogDensityOverride: number | null = null;
  let lastJoltSfxTime = 0;
  let simTime = 0; // Frozen completely when gamePhase === 'paused'!
  let powerOnline = true;
  let surgeGreen = false;
  let breakerTimer = 45;
  let radioTransmitTimer: number | null = null;
  let debugZoomOverride: boolean | null = null;
  let breakerShake = 0;
  let openingDispatchTimer = -1;
  let boundaryToastCooldown = 0;

  let inVehicle = false;
  let jeepLookYaw = 0;
  let jeepLookPitch = -0.04;
  let currentStamina = 100;
  let currentSprintFov = 0;
  let stepTimer = 0;
  let footstepCount = 0;
  let landingCount = 0;
  let lastGait = 'walk';
  let lastImpact = 0;
  const stepTimes: number[] = [];

  const syncWeatherShelters = () => {
    const shelters: ShelterBox[] = [
      towerRoofShelter,
      ...compound.roofShelters,
      ...landmarks.roofShelters,
    ];
    if (inVehicle && jeep.getState().cameraMode === 'cab') {
      shelters.push(jeep.getCabShelter());
    }
    weather.setShelters(shelters);
  };
  syncWeatherShelters();

  let tutorialSteps = {
    walkedOutside: false,
    scannedOrDescended: false,
    spottedSmoke: false,
    reportedHazard: false,
  };
  let tutorialKeysUsed = {
    move: false,
    bino: false,
    radio: false,
    map: false,
    light: false,
  };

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

  const MOOD_TO_HDRI: Record<TimeOfDayId, 'sunset' | 'twilight' | 'night' | 'dawn' | 'overcast'> = {
    1: 'sunset',
    2: 'twilight',
    3: 'night',
    4: 'dawn',
    5: 'overcast',
  };

  let exploreMode = false;
  let exploreSurvivalHazards = false;
  let exploreTimeMinutes = 19 * 60; // Default Golden Sunset (19:00)
  let exploreTimeFrozen = false;
  let exploreWeatherMode: ExploreWeatherMode = 'auto';

  let lastHdrBakeMs = 0;
  let pendingHdriTimer: number | null = null;
  let lastTurnTimeMs = 0;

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
    // Lazy-load & apply matching HDRI off the active input/turn frame to avoid mid-steering stalls!
    const hdriSlot = MOOD_TO_HDRI[id];
    if (hdriSlot && !cc0.hdris[hdriSlot]) {
      void cc0.loadHdriSlot(hdriSlot).then((tex) => {
        if (!tex || activePreset.id !== id) return;
        if (pendingHdriTimer !== null) window.clearTimeout(pendingHdriTimer);
        const applyWhenCalm = () => {
          pendingHdriTimer = null;
          if (activePreset.id !== id) return;
          if (performance.now() - lastTurnTimeMs < 180) {
            pendingHdriTimer = window.setTimeout(applyWhenCalm, 120);
            return;
          }
          const t0 = performance.now();
          lighting.setHdriEnvironments(cc0.hdris);
          lighting.applyPreset(id, sky.material, sky.iblScene);
          lastHdrBakeMs = performance.now() - t0;
        };
        pendingHdriTimer = window.setTimeout(applyWhenCalm, 60);
      });
    }
  };
  selectMood(1, false);

  const isNearRidge9Garage = () => Math.hypot(jeep.position.x, jeep.position.z) < 44;

  const syncOutpostPowerVisuals = () => {
    deliveryBeacon.setPoweredOutposts(poweredOutposts, getContractDestinations());
  };

  const syncVehicleCareerState = () => {
    const isCareer = gameMode === 'career';
    jeep.setUpgradeLevels(isCareer ? upgrades : createDefaultUpgrades());
    if (isCareer && activeContract) {
      jeep.setActiveCargo(activeContract.cargoId);
      jeep.setCareerPhysics({
        fuelActive: true,
        cargoMass: CARGO_DEFS[activeContract.cargoId].massFactor,
        roadRoughness: activeContract.conditions.roadRoughness,
        mudSnowSlip: activeContract.conditions.mudSnowSlip,
        onJolt: (strength) => {
          if (!activeContract || gameMode !== 'career') return;
          const dmgMult = CARGO_DEFS[activeContract.cargoId].fragility;
          const loss = Math.max(0.5, strength * 8.5 * dmgMult);
          activeContract.integrity = Math.max(0, activeContract.integrity - loss);
          if (simTime - lastJoltSfxTime > 0.35) {
            lastJoltSfxTime = simTime;
            sound.playLandingThud('ground', Math.min(1, 0.35 + strength * 0.65));
          }
        },
      });
    } else {
      jeep.setActiveCargo(null);
      jeep.setCareerPhysics({
        fuelActive: isCareer,
        cargoMass: 1.0,
        roadRoughness: 0,
        mudSnowSlip: 0,
        onJolt: undefined,
      });
    }
  };

  let gameOverlaysRef: {
    setSeedLabel: (seed: string) => void;
    setPauseMode: (mode: 'career' | 'explore', hasActiveJob: boolean) => void;
  } | null = null;

  const careerHud = createCareerHud(uiRoot, {
    onNextJob: () => {
      openJobBoardOverlay(true);
    },
    onContinueFree: () => {
      if (gamePhase === 'playing') input.requestPointerLock();
    },
  });

  const acceptContract = (contract: DeliveryContract) => {
    gameMode = 'career';
    activeContract = { ...contract, integrity: 100 };
    const mood = timeModeToMoodId(contract.conditions.timeOfDay);
    selectMood(mood, false);
    weather.setWeatherOverride(contract.conditions.weather);
    contractFogDensityOverride = 0.00048 + (contract.conditions.fogDensity / 100) * 0.00215;
    deliveryBeacon.setTarget(contract.destX, contract.destZ, true);
    syncVehicleCareerState();
    gameOverlaysRef?.setPauseMode('career', true);
    hud.showToast(
      `Contract ${contract.contractCode}: ${CARGO_DEFS[contract.cargoId].name} → ${contract.destinationName}`,
      3600,
    );
    if (gamePhase === 'playing') input.requestPointerLock();
  };

  const cancelContractAndReturnToGarage = () => {
    activeContract = null;
    contractFogDensityOverride = null;
    deliveryBeacon.setTarget(0, 0, false);
    weather.setWeatherOverride('auto');
    jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, false);
    jeep.setFuelPercent(100);
    colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
    syncVehicleCareerState();
    gameOverlaysRef?.setPauseMode(gameMode, false);
    hud.showToast('Contract cancelled — 4×4 returned & refueled at Ridge 9.', 2800);
  };

  const completeActiveContract = () => {
    if (!activeContract) return;
    const c = activeContract;
    const cargo = CARGO_DEFS[c.cargoId];
    const integ = Math.max(0, Math.min(100, c.integrity));
    const maxPenalty = Math.round((c.basePay + c.riskBonus) * 0.45);
    const damagePenalty = Math.round(((100 - integ) / 100) * maxPenalty);
    const netPay = Math.max(25, c.basePay + c.riskBonus - damagePenalty);
    const wasPowered = poweredOutposts.has(c.destinationId);

    careerCash += netPay;
    deliveriesCompleted += 1;
    poweredOutposts.add(c.destinationId);
    syncOutpostPowerVisuals();

    activeContract = null;
    contractFogDensityOverride = null;
    deliveryBeacon.setTarget(0, 0, false);
    weather.setWeatherOverride('auto');
    syncVehicleCareerState();
    gameOverlaysRef?.setPauseMode('career', false);

    sound.playDawnChord();
    input.exitPointerLock();
    careerHud.showDeliveryComplete({
      destinationName: c.destinationName,
      cargoName: cargo.name,
      basePay: c.basePay,
      riskBonus: c.riskBonus,
      damagePenalty,
      netPay,
      totalCash: careerCash,
      deliveriesCompleted,
      outpostPoweredNew: !wasPowered,
    });
    saveCurrentGame();
  };

  const buyUpgrade = (id: UpgradeId): boolean => {
    const cost = getNextUpgradeCost(id, upgrades[id]);
    if (cost === null || careerCash < cost) return false;
    careerCash -= cost;
    upgrades[id] += 1;
    syncVehicleCareerState();
    garage.sync(careerCash, upgrades, jeep.getState().fuelPercent, isNearRidge9Garage());
    saveCurrentGame();
    hud.showToast(`Installed ${id} Lv ${upgrades[id]}/3`, 2200);
    return true;
  };

  const refuelJeepFreeAtGarage = () => {
    if (!isNearRidge9Garage()) return;
    jeep.setFuelPercent(100);
    sound.playFuelPour();
    garage.sync(careerCash, upgrades, 100, true);
    hud.showToast('4×4 tank refueled to 100% (FREE)', 2000);
  };

  const collectSecret = (def: SecretDef): boolean => {
    if (foundSecrets.has(def.id)) return false;
    foundSecrets.add(def.id);
    careerCash += def.reward;
    secretsWorld.setFound(foundSecrets);
    sound.playNotePickup();
    careerHud.showSecretFound(def, foundSecrets.size, secretsWorld.secrets.length);
    saveCurrentGame();
    return true;
  };

  const jobBoard = createJobBoardOverlay(uiRoot, {
    onAcceptContract: (c) => acceptContract(c),
    onCancelContract: () => cancelContractAndReturnToGarage(),
    onClose: () => {
      if (gamePhase === 'playing') input.requestPointerLock();
    },
    onUiClick: () => sound.playUiClick(),
  });

  const garage = createGarageOverlay(uiRoot, {
    onBuyUpgrade: (id) => buyUpgrade(id),
    onRefuelFree: () => refuelJeepFreeAtGarage(),
    onClose: () => {
      if (gamePhase === 'playing') input.requestPointerLock();
    },
    onUiClick: () => sound.playUiClick(),
  });

  const openJobBoardOverlay = (forceOpen?: boolean) => {
    if (gameMode !== 'career' || gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
    const shouldOpen = forceOpen ?? !jobBoard.isOpen();
    if (!shouldOpen) {
      jobBoard.close();
      input.requestPointerLock();
      return;
    }
    garage.close();
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    careerHud.hideDeliveryComplete();
    input.exitPointerLock();
    sound.playUiClick();
    jobBoard.open(getWorldSeed(), careerCash, activeContract);
  };

  const openGarageOverlay = (forceOpen?: boolean) => {
    if (gameMode !== 'career' || gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
    const shouldOpen = forceOpen ?? !garage.isOpen();
    if (!shouldOpen) {
      garage.close();
      input.requestPointerLock();
      return;
    }
    jobBoard.close();
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    careerHud.hideDeliveryComplete();
    input.exitPointerLock();
    sound.playUiClick();
    garage.open(careerCash, upgrades, jeep.getState().fuelPercent, isNearRidge9Garage());
  };

  const closeActiveModalsAndLock = () => {
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    jobBoard.close();
    garage.close();
    careerHud.hideDeliveryComplete();
    gameOverlays.hidePause();
    if (gamePhase === 'paused') {
      gamePhase = 'playing';
      sound.setPaused(false);
    }
    if (gamePhase === 'playing') input.requestPointerLock();
  };

  const sectorMap = createSectorMap(uiRoot, () => {
    if (gamePhase === 'playing') input.requestPointerLock();
  }, topoMap.dataUrl);

  const applyWorldSeedAndRefresh = (seedInput: string): string => {
    const { seed } = setWorldSeed(seedInput);
    chunkManager.rebuildForNewSeed(colliderGrid);
    const atlasUrl = createSeededWorldMapDataUrl(512);
    sectorMap.refreshWorldMap(atlasUrl, seed);
    secretsWorld.refreshForSeed(foundSecrets);
    jobBoard.refreshBoard(seed);
    syncOutpostPowerVisuals();
    gameOverlaysRef?.setSeedLabel(seed);
    if (import.meta.env.DEV) {
      const pois = getWorldPois();
      const underwaterPois = pois.filter((p) => getWorldHeight(p.x, p.z) < 0.05);
      console.log(`[DEV] Seed=${seed} POIs=${pois.length} (${pois.filter((p) => p.kind === 'town').length} towns, ${pois.filter((p) => p.kind === 'lighthouse').length} lighthouses, ${pois.filter((p) => p.kind === 'camp').length} camps) underwater=${underwaterPois.length}`);
    }
    return seed;
  };
  applyWorldSeedAndRefresh(DEFAULT_WORLD_SEED);

  const noteOverlay = createNoteOverlay(uiRoot, () => {
    if (gamePhase === 'playing') input.requestPointerLock();
  });

  const openStoryNote = (note: StoryNoteDef) => {
    if (!survival.collectedNotes.has(note.id)) {
      survival.collectedNotes.add(note.id);
      persistCollectedNotes();
      storyNotes.setCollected(survival.collectedNotes);
    }
    radioOverlay.close();
    sectorMap.close();
    input.exitPointerLock();
    sound.playNotePickup();
    noteOverlay.open(note, survival.collectedNotes.size, STORY_NOTES.length);
  };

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
      simTime,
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
        if (gamePhase !== 'playing') {
          radioOverlay.setTransmitting(false, 'Transmission cancelled.');
          return;
        }
        const result = anomalyManager.submitReport(sector, category, detailId, makeCurrentCtx());
        if (result.batteryBonus > 0) {
          tools.rechargeBattery(result.batteryBonus);
        }
        if (result.matched && shiftClock.currentShift.id === 'tutorial') {
          tutorialSteps.reportedHazard = true;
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

  const enterOrExitVehicle = (enter: boolean) => {
    if (enter === inVehicle) return;
    if (enter) {
      inVehicle = true;
      jeepLookYaw = 0;
      jeepLookPitch = -0.04;
      tools.setSearchlight(false);
      tools.setThermal(false);
      syncWeatherShelters();
      hud.showToast('Forestry 4×4 • Drive [W/S/A/D] · Exit [E]', 2600);
    } else {
      const exitPos = jeep.getDriverExitPosition();
      const js = jeep.getState();
      const exitHeadingDeg = (((180 - (js.heading * 180) / Math.PI) % 360) + 360) % 360;
      inVehicle = false;
      sound.updateVehicleAudio(false, 0, 0, false);
      player.setFullPose(exitPos.x, exitPos.y, exitPos.z, exitHeadingDeg, -4, false);
      colliderGrid.setVehicleCircle(js.x, js.z, 1.85);
      syncWeatherShelters();
    }
  };

  const saveCurrentGame = () => {
    const tel = player.getTelemetry();
    const foot = player.getFootPosition();
    const js = jeep.getState();
    const ok = saveGame({
      version: 1,
      savedAt: new Date().toISOString(),
      mode: gameMode,
      worldSeed: getWorldSeed(),
      shiftId: shiftClock.currentShift.id,
      elapsedSeconds: shiftClock.elapsedSeconds,
      inGameMinutes: shiftClock.inGameMinutes,
      moodId: activePreset.id,
      correct: anomalyManager.correct,
      missed: anomalyManager.missed,
      falseAlarms: anomalyManager.falseAlarms,
      trust: anomalyManager.trust,
      battery: tools.battery,
      activeEventIds: anomalyManager.activeEvents.map((e) => e.def.id),
      player: {
        x: foot.x,
        y: foot.y,
        z: foot.z,
        headingDeg: tel.headingDeg,
        pitchDeg: tel.pitchDeg,
        crouching: foot.crouching,
      },
      vehicle: {
        x: js.x,
        z: js.z,
        heading: js.heading,
        headlightsOn: js.headlightsOn,
        inVehicle,
        fuel: js.fuelPercent,
      },
      career: {
        cash: careerCash,
        deliveriesCompleted,
        upgrades: { ...upgrades },
        poweredOutposts: Array.from(poweredOutposts),
        foundSecrets: Array.from(foundSecrets),
        activeContract: activeContract ? { ...activeContract, conditions: { ...activeContract.conditions } } : null,
      },
      survival: {
        warmth: survival.warmth,
        generatorFuel: survival.generatorFuel,
        hasFuelCan: survival.hasFuelCan,
        usedFuelCans: Array.from(survival.usedFuelCans),
        collectedNotes: Array.from(survival.collectedNotes),
        storyFlags: { ...survival.storyFlags },
      },
      powerOnline,
      surgeGreen,
      doorOpen: tower.isDoorOpen(),
      groundFireLit: compound.isCampfireLit(),
      tutorialStepsDone: { ...tutorialSteps },
    });
    hud.showToast(ok ? 'Game Saved' : 'Save failed — storage unavailable', 2400);
    menu.refreshRecords();
  };

  const startCareer = (worldSeed?: string) => {
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }
    sound.stopDawnTheme();
    gameMode = 'career';
    exploreMode = false;
    exploreWeatherMode = 'auto';
    weather.setWeatherOverride('auto');
    sandboxHud.setActive(false);

    careerCash = 100;
    deliveriesCompleted = 0;
    upgrades = createDefaultUpgrades();
    poweredOutposts = new Set<string>();
    foundSecrets = new Set<string>();
    activeContract = null;
    contractFogDensityOverride = null;

    if (worldSeed !== undefined) {
      applyWorldSeedAndRefresh(worldSeed);
    } else {
      secretsWorld.refreshForSeed(foundSecrets);
      jobBoard.refreshBoard(getWorldSeed());
      syncOutpostPowerVisuals();
    }
    deliveryBeacon.setTarget(0, 0, false);

    chunkManager.setRingRadius(
      settings.qualityTier === 'low' ? 2 : settings.qualityTier === 'ultra' ? 4 : 3,
    );
    anomalyManager.clearAll();
    shiftClock.start('tutorial');
    shiftClock.active = false;
    survival.reset('tutorial');
    fuelWarningShown = false;
    trailWorld.fuelCans.forEach((c) => trailWorld.setFuelCanCollected(c.id, false));
    storyNotes.setCollected(survival.collectedNotes);
    tools.reset();
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    setPowerState(true, false);
    tower.setDoorOpen(true);
    compound.setCampfireLit(true);
    openingDispatchTimer = -1;

    inVehicle = false;
    jeepLookYaw = 0;
    jeepLookPitch = -0.04;
    jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, false);
    jeep.setFuelPercent(100);
    colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
    sound.updateVehicleAudio(false, 0, 0, false);
    syncVehicleCareerState();
    syncWeatherShelters();

    // Spawn player on flat Ridge 9 apron looking eye-level toward the 4×4 pickup!
    const px = COMPOUND_LAYOUT.jeepBay.x - 4.0;
    const pz = COMPOUND_LAYOUT.jeepBay.z + 1.8;
    const py = Math.max(getWorldHeight(px, pz), getWorldHeight(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z));
    const lookDeg = ((Math.atan2(COMPOUND_LAYOUT.jeepBay.x - px, -(COMPOUND_LAYOUT.jeepBay.z - pz)) * 180) / Math.PI + 360) % 360;
    player.setFullPose(px, py, pz, lookDeg, -2, false);

    gamePhase = 'playing';
    gameOverlaysRef?.setPauseMode('career', false);
    sound.setPaused(false);
    selectMood(1, false);

    menu.setVisible(false);
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    jobBoard.close();
    garage.close();
    careerHud.hideDeliveryComplete();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();

    sound.unlock();
    input.requestPointerLock();
    hud.showToast('Career Started · Press [J] Job Board · [U] 4×4 Garage', 3600);
    saveCurrentGame();
  };

  const startShift = (shiftId: ShiftId, worldSeed?: string) => {
    if (worldSeed !== undefined) {
      applyWorldSeedAndRefresh(worldSeed);
    }
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }
    const def = shiftClock.start(shiftId);
    sound.stopDawnTheme();
    exploreMode = false;
    chunkManager.setRingRadius(
      settings.qualityTier === 'low' ? 2 : settings.qualityTier === 'ultra' ? 4 : 3,
    );
    anomalyManager.reset(shiftId === 'tutorial' ? 6 : 12);
    survival.reset(shiftId);
    fuelWarningShown = false;
    trailWorld.fuelCans.forEach((c) => trailWorld.setFuelCanCollected(c.id, false));
    storyNotes.setCollected(survival.collectedNotes);
    tools.reset();
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    setPowerState(true, false);
    tower.setDoorOpen(true); // Start slightly ajar / open for smooth onboarding
    compound.setCampfireLit(true);
    inVehicle = false;
    jeepLookYaw = 0;
    jeepLookPitch = -0.04;
    jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, false);
    colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
    sound.updateVehicleAudio(false, 0, 0, false);
    syncWeatherShelters();
    breakerTimer = 42 + Math.random() * 35;
    openingDispatchTimer = 2.0;
    tutorialSteps = {
      walkedOutside: false,
      scannedOrDescended: false,
      spottedSmoke: false,
      reportedHazard: false,
    };
    tutorialKeysUsed = {
      move: false,
      bino: false,
      radio: false,
      map: false,
      light: false,
    };

    player.setPose(TOWER_POS.x, TOWER_POS.z + 0.35, 0, -4);
    gamePhase = 'playing';
    sound.setPaused(false);
    selectMood(def.startMood, true);

    menu.setVisible(false);
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();

    sound.unlock();
    input.requestPointerLock();
  };

  const continueSavedShift = () => {
    const save = loadSavedGame();
    if (!save) return;
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }

    gameMode = save.mode ?? 'career';
    exploreMode = gameMode === 'explore';
    exploreWeatherMode = 'auto';
    weather.setWeatherOverride('auto');
    sandboxHud.setActive(exploreMode);
    sandboxHud.setOpen(false);

    if (save.career) {
      careerCash = save.career.cash ?? 100;
      deliveriesCompleted = save.career.deliveriesCompleted ?? 0;
      upgrades = normalizeUpgrades(save.career.upgrades);
      poweredOutposts = new Set(save.career.poweredOutposts ?? []);
      foundSecrets = new Set(save.career.foundSecrets ?? []);
      activeContract = save.career.activeContract ? { ...save.career.activeContract } : null;
    } else {
      careerCash = 100;
      deliveriesCompleted = 0;
      upgrades = createDefaultUpgrades();
      poweredOutposts = new Set();
      foundSecrets = new Set();
      activeContract = null;
    }
    contractFogDensityOverride = null;

    applyWorldSeedAndRefresh(save.worldSeed ?? DEFAULT_WORLD_SEED);

    shiftClock.start(save.shiftId);
    shiftClock.elapsedSeconds = save.elapsedSeconds;
    shiftClock.jumpToMinutes(save.inGameMinutes);
    if (gameMode === 'career' || exploreMode) {
      shiftClock.active = false;
    }

    anomalyManager.reset(16);
    anomalyManager.correct = save.correct;
    anomalyManager.missed = save.missed;
    anomalyManager.falseAlarms = save.falseAlarms;
    anomalyManager.trust = save.trust;

    survival.reset(save.shiftId);
    fuelWarningShown = false;
    if (save.survival) {
      survival.warmth = save.survival.warmth;
      survival.generatorFuel = save.survival.generatorFuel;
      survival.hasFuelCan = save.survival.hasFuelCan;
      survival.usedFuelCans = new Set(save.survival.usedFuelCans ?? []);
      survival.collectedNotes = new Set(save.survival.collectedNotes ?? []);
      survival.storyFlags = { ...(save.survival.storyFlags ?? {}) };
      persistCollectedNotes();
    }
    trailWorld.fuelCans.forEach((c) => trailWorld.setFuelCanCollected(c.id, survival.usedFuelCans.has(c.id)));
    storyNotes.setCollected(survival.collectedNotes);

    tools.reset();
    tools.battery = save.battery;
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    setPowerState(save.powerOnline, save.surgeGreen);
    tower.setDoorOpen(save.doorOpen);
    compound.setCampfireLit(save.groundFireLit);
    openingDispatchTimer = -1;
    if (save.tutorialStepsDone) {
      tutorialSteps = { ...save.tutorialStepsDone };
    }

    if (save.vehicle) {
      jeep.setPose(save.vehicle.x, save.vehicle.z, save.vehicle.heading, save.vehicle.headlightsOn);
      jeep.setFuelPercent(save.vehicle.fuel ?? 100);
      colliderGrid.setVehicleCircle(save.vehicle.x, save.vehicle.z, 1.85);
      inVehicle = Boolean(save.vehicle.inVehicle);
    } else {
      inVehicle = false;
      jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, false);
      jeep.setFuelPercent(100);
      colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
    }
    jeepLookYaw = 0;
    jeepLookPitch = -0.04;
    syncVehicleCareerState();
    syncOutpostPowerVisuals();
    syncWeatherShelters();

    player.setFullPose(
      save.player.x,
      save.player.y,
      save.player.z,
      save.player.headingDeg,
      save.player.pitchDeg,
      save.player.crouching,
    );
    gamePhase = 'playing';
    gameOverlaysRef?.setPauseMode(gameMode, Boolean(activeContract));
    sound.setPaused(false);
    selectMood(save.moodId, false);

    if (gameMode === 'career' && activeContract) {
      weather.setWeatherOverride(activeContract.conditions.weather);
      contractFogDensityOverride = 0.00048 + (activeContract.conditions.fogDensity / 100) * 0.00215;
      deliveryBeacon.setTarget(activeContract.destX, activeContract.destZ, true);
    } else {
      deliveryBeacon.setTarget(0, 0, false);
    }

    menu.setVisible(false);
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    jobBoard.close();
    garage.close();
    careerHud.hideDeliveryComplete();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();

    sound.unlock();
    input.requestPointerLock();
    hud.showToast(gameMode === 'explore' ? 'Explore Sandbox Restored' : 'Career Restored', 2200);
  };

  const triggerFail = (reason: string, replaced = false) => {
    if (gamePhase === 'failed') return;
    gamePhase = 'failed';
    sound.setPaused(false);
    sound.updateVehicleAudio(false, 0, 0, false);
    shiftClock.active = false;
    input.exitPointerLock();
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    tools.setThermal(false);

    if (shiftClock.currentShift.isEndless) {
      saveEndlessRecord(shiftClock.elapsedSeconds, anomalyManager.correct);
    }

    const isReplaced = replaced || /anomal|stalk|tower/i.test(reason);
    const replacedEntry = isReplaced
      ? `"Stove flue cleaned. Spare lamp oil stacked. ${shiftClock.currentShift.title} complete. If you see lights under the lake, tell Dispatch everything is fine." — Ranger #9 (Handwriting matches yours.)`
      : undefined;

    gameOverlays.showFail(
      reason,
      anomalyManager.correct,
      formatDuration(shiftClock.elapsedSeconds),
      replacedEntry,
    );
  };

  const triggerShiftComplete = () => {
    if (gamePhase === 'summary') return;
    gamePhase = 'summary';
    sound.setPaused(false);
    sound.updateVehicleAudio(false, 0, 0, false);
    input.exitPointerLock();
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    tools.setThermal(false);
    selectMood(4, false); // Fade gently to Misty Dawn relief!
    sound.playDawnChord();

    const curIdx = SHIFT_ORDER.indexOf(shiftClock.currentShift.id);
    const hasNext = curIdx >= 0 && curIdx < SHIFT_ORDER.length - 1;
    const notesFound = survival.collectedNotes.size;
    const isTrueEnding = notesFound >= STORY_NOTES.length;
    const dawnSubtitle =
      shiftClock.currentShift.id === 'night3' || isTrueEnding
        ? "Road's clear, Ridge 9. Drive down. Don't look in your rearview mirror."
        : 'Relief crew en route. Good watch, Ridge 9.';

    gameOverlays.showSummary({
      shiftTitle: shiftClock.currentShift.title,
      correct: anomalyManager.correct,
      missed: anomalyManager.missed,
      falseAlarms: anomalyManager.falseAlarms,
      grade: anomalyManager.getGrade(),
      hasNextShift: hasNext,
      notesFound,
      totalNotes: STORY_NOTES.length,
      isTrueEnding,
      dawnSubtitle,
    });
  };

  const returnToMenu = () => {
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }
    sound.stopDawnTheme();
    exploreMode = false;
    exploreWeatherMode = 'auto';
    weather.setWeatherOverride('auto');
    sandboxHud.setActive(false);
    chunkManager.setRingRadius(2);
    anomalyManager.clearAll();
    shiftClock.reset();
    tools.reset();
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    openingDispatchTimer = -1;
    inVehicle = false;
    jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, false);
    colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
    sound.updateVehicleAudio(false, 0, 0, false);
    syncWeatherShelters();
    setPowerState(true, false);
    tower.setDoorOpen(true);
    jobBoard.close();
    garage.close();
    careerHud.hideDeliveryComplete();
    careerHud.update({
      visible: false,
      cash: careerCash,
      deliveries: deliveriesCompleted,
      secretsFound: foundSecrets.size,
      secretsTotal: secretsWorld.secrets.length || 6,
      jeepFuelPct: jeep.getState().fuelPercent,
      inVehicle: false,
      activeContract: null,
      distanceM: 0,
    });
    deliveryBeacon.setTarget(0, 0, false);
    contractFogDensityOverride = null;
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();
    selectMood(1, false);
    player.setPose(TOWER_POS.x, TOWER_POS.z + 0.35, 0, -4);
    gamePhase = 'menu';
    sound.setPaused(false);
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
    lighting.setIndoorShadowQuality(spec.indoorShadowMapSize);
    tools.setSearchlightShadows(spec.searchlightShadows, spec.tier === 'ultra' ? 1024 : 512);
    weather.setQualityEnabled(spec.weatherEffectsEnabled);
    weather.setRainDrawCount(spec.rainDropCount);
    chunkManager.setRingRadius(
      gamePhase === 'menu'
        ? 2
        : settings.qualityTier === 'low'
          ? 2
          : settings.qualityTier === 'ultra'
            ? 4
            : 3,
    );
    groundCover.setGrassCount(spec.grassCount);
    groundCover.setDrawDistance(DRAW_DISTANCE_RADIUS[settings.drawDistance]);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    textures.applyAnisotropy(settings.anisotropy, maxAniso);
    cc0.applyAnisotropy(settings.anisotropy, maxAniso);
    const effAniso = settings.anisotropy === 0 ? 1 : Math.min(settings.anisotropy, maxAniso);
    topoMap.texture.anisotropy = effAniso;
    topoMap.texture.needsUpdate = true;
    resizeRef?.setPixelRatioCap(spec.pixelRatioCap);

    sound.setMasterVolume(settings.masterVolume);
    sound.setAmbienceVolume(settings.ambienceVolume);
    sound.setSfxVolume(settings.sfxVolume);
    sound.setMuted(settings.muted);

    player.sensitivityScale = settings.mouseSensitivity;
    player.invertY = settings.invertY;
  };

  const triggerUnstuck = () => {
    if (inVehicle) {
      jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, jeep.getState().headlightsOn);
      colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 0);
    } else {
      player.setPose(TOWER_POS.x, TOWER_POS.z + 0.35, 0, -4);
    }
    closeActiveModalsAndLock();
    hud.showToast(inVehicle ? '4×4 returned to Ridge 9 clearing' : 'Returned to Ridge 9 tower', 2200);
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
    onUiHover: () => sound.playUiHover(),
    onUiClick: () => sound.playUiClick(),
  });

  const gameOverlays = createGameOverlays(uiRoot, {
    onResume: () => closeActiveModalsAndLock(),
    onSaveGame: () => saveCurrentGame(),
    onUnstuck: () => triggerUnstuck(),
    onCancelJob: () => {
      cancelContractAndReturnToGarage();
      closeActiveModalsAndLock();
    },
    onOpenSettings: () => {
      settingsReturnTo = 'pause';
      gameOverlays.hidePause();
      settingsOverlay.open(settings);
    },
    onRestart: () => {
      if (gameMode === 'career') startCareer(getWorldSeed());
      else startShift(shiftClock.currentShift.id);
    },
    onNextShift: () => {
      const idx = SHIFT_ORDER.indexOf(shiftClock.currentShift.id);
      const nextId = SHIFT_ORDER[Math.min(SHIFT_ORDER.length - 1, idx + 1)];
      startShift(nextId);
    },
    onReturnMenu: () => returnToMenu(),
    onQuitDesktop: () => window.ridge9Desktop?.quit(),
    onUiHover: () => sound.playUiHover(),
    onUiClick: () => sound.playUiClick(),
  });
  gameOverlaysRef = gameOverlays;
  gameOverlays.setSeedLabel(getWorldSeed());
  gameOverlays.setPauseMode(gameMode, false);

  const readHeapMb = (): number | undefined => {
    const perf = performance as unknown as { memory?: { usedJSHeapSize: number } };
    return perf.memory ? Math.round(perf.memory.usedJSHeapSize / (1024 * 1024)) : undefined;
  };

  const applyExploreTimeMinutes = (mins: number) => {
    const m = ((mins % 1440) + 1440) % 1440;
    exploreTimeMinutes = m;
    // Map 0..1440 smoothly to the nearest atmospheric mood preset
    let mood: TimeOfDayId = 3;
    if (m >= 5 * 60 && m < 8 * 60) mood = 4; // Dawn
    else if (m >= 8 * 60 && m < 17 * 60 + 30) mood = 1; // Sun / Golden day
    else if (m >= 17 * 60 + 30 && m < 19 * 60 + 30) mood = 1; // Sunset
    else if (m >= 19 * 60 + 30 && m < 21 * 60) mood = 2; // Twilight
    else mood = 3; // Night
    if (exploreWeatherMode === 'thunderstorm') mood = 5;
    if (activePreset.id !== mood) selectMood(mood, false);
    tower.setClockMinutes(m);
  };

  const findDryFlatSpot = (preferredBiome?: BiomeId): { x: number; z: number; heading: number } => {
    for (let attempt = 0; attempt < 90; attempt++) {
      const x = (Math.random() * 2 - 1) * 1450;
      const z = (Math.random() * 2 - 1) * 1450;
      const y = getWorldHeight(x, z);
      if (y < SEA_LEVEL + 2.5) continue;
      if (preferredBiome && getBiomeAt(x, z) !== preferredBiome) continue;
      const n = getWorldNormal(x, z);
      if (n.y < 0.84) continue;
      return { x, z, heading: Math.random() * Math.PI * 2 };
    }
    return { x: 0, z: 22, heading: 0 };
  };

  const resolveExploreSpawn = (spawn: ExploreSpawnId): { x: number; z: number; heading: number; isHub: boolean } => {
    if (spawn === 'watchtower') {
      return { x: TOWER_POS.x, z: TOWER_POS.z + 0.35, heading: 0, isHub: true };
    }
    const pois = getWorldPois();
    if (spawn === 'town') {
      const t = pois.find((p) => p.kind === 'town');
      if (t) return { x: t.x + 24, z: t.z + 20, heading: t.rotY + Math.PI * 0.75, isHub: false };
    }
    if (spawn === 'lighthouse') {
      const l = pois.find((p) => p.kind === 'lighthouse');
      if (l) {
        const sdx = l.seaDirX ?? 1;
        const sdz = l.seaDirZ ?? 0;
        return { x: l.x - sdx * 34, z: l.z - sdz * 34, heading: Math.atan2(sdx, sdz), isHub: false };
      }
    }
    if (spawn === 'snow') return { ...findDryFlatSpot('snow'), isHub: false };
    if (spawn === 'swamp') return { ...findDryFlatSpot('swamp'), isHub: false };
    return { ...findDryFlatSpot(), isHub: false };
  };

  const travelToExploreSpawn = (spawn: ExploreSpawnId, flushNow = true) => {
    const dest = resolveExploreSpawn(spawn);
    inVehicle = false;
    sound.updateVehicleAudio(false, 0, 0, false);

    if (flushNow && !dest.isHub) {
      const focus = new THREE.Vector3(dest.x, getWorldHeight(dest.x, dest.z), dest.z);
      for (let i = 0; i < 20; i++) {
        chunkManager.update(0.016, simTime, focus, colliderGrid, lighting.activeKeyDirection, lighting.fog.color, lighting.fog.density, activePreset.lights.keyIsMoon);
      }
    }

    if (dest.isHub) {
      player.setPose(TOWER_POS.x, TOWER_POS.z + 0.35, 0, -4);
      jeep.setPose(COMPOUND_LAYOUT.jeepBay.x, COMPOUND_LAYOUT.jeepBay.z, COMPOUND_LAYOUT.jeepBay.rotY, false);
    } else {
      const py = Math.max(SEA_LEVEL + 0.6, getWorldHeight(dest.x, dest.z));
      const yawDeg = (Math.atan2(-Math.sin(dest.heading), -Math.cos(dest.heading)) * 180) / Math.PI;
      player.setFullPose(dest.x, py, dest.z, yawDeg, -4, false);
      // Park 4x4 Jeep cleanly ahead-right of the player so it is immediately visible!
      const fx = -Math.sin(dest.heading);
      const fz = -Math.cos(dest.heading);
      const rx = Math.cos(dest.heading);
      const rz = -Math.sin(dest.heading);
      const jx = dest.x + fx * 5.2 + rx * 2.4;
      const jz = dest.z + fz * 5.2 + rz * 2.4;
      jeep.setPose(jx, jz, dest.heading + Math.PI * 0.2, activePreset.id === 3 || activePreset.id === 2);
    }
    colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
    syncWeatherShelters();
    hud.showToast(
      `EXPLORE · ${spawn.toUpperCase()} (${getBiomeAt(player.getFootPosition().x, player.getFootPosition().z).toUpperCase()})`,
      2200,
    );
  };

  const sandboxHud = createSandboxHud(uiRoot, {
    onTimeMinutesChange: (mins) => applyExploreTimeMinutes(mins),
    onFreezeTimeChange: (frozen) => {
      exploreTimeFrozen = frozen;
    },
    onSelectMood: (moodId) => {
      const presetMins: Record<TimeOfDayId, number> = {
        1: 18 * 60 + 45,
        2: 20 * 60 + 15,
        3: 23 * 60 + 30,
        4: 6 * 60 + 15,
        5: 15 * 60,
      };
      exploreTimeMinutes = presetMins[moodId];
      sandboxHud.syncTimeMinutes(exploreTimeMinutes);
      selectMood(moodId, true);
    },
    onWeatherChange: (mode) => {
      exploreWeatherMode = mode;
      weather.setWeatherOverride(mode);
      if (mode === 'auto') syncWeatherToMood(activePreset.id);
      hud.showToast(`Weather: ${mode.toUpperCase()}`, 1400);
    },
    onTravel: (spawn) => {
      travelToExploreSpawn(spawn, true);
      if (gamePhase === 'playing') sandboxHud.setOpen(false);
    },
    onNewRandomSeed: () => {
      const newSeed = generateRandomSeed();
      applyWorldSeedAndRefresh(newSeed);
      travelToExploreSpawn('random', true);
      hud.showToast(`New World Seed: ${newSeed}`, 2400);
    },
    onToggleOpen: (open) => {
      if (open) input.exitPointerLock();
      else if (gamePhase === 'playing') input.requestPointerLock();
    },
  });

  const startExplore = (opts: ExploreStartOptions) => {
    sound.stopDawnTheme();
    if (radioTransmitTimer !== null) {
      window.clearTimeout(radioTransmitTimer);
      radioTransmitTimer = null;
    }
    gameMode = 'explore';
    exploreMode = true;
    exploreSurvivalHazards = opts.survivalHazards;
    exploreTimeFrozen = false;
    exploreTimeMinutes = 18 * 60 + 45;
    exploreWeatherMode = 'auto';
    contractFogDensityOverride = null;
    deliveryBeacon.setTarget(0, 0, false);
    weather.setWeatherOverride('auto');
    sandboxHud.syncTimeMinutes(exploreTimeMinutes);
    sandboxHud.syncWeather('auto');
    sandboxHud.setActive(true);
    sandboxHud.setOpen(false);
    syncVehicleCareerState();

    applyWorldSeedAndRefresh(opts.seed);
    anomalyManager.clearAll();
    survival.reset('tutorial');
    tools.reset();
    debugZoomOverride = null;
    input.state.zoomHeld = false;
    setPowerState(true, false);
    tower.setDoorOpen(true);
    compound.setCampfireLit(true);
    openingDispatchTimer = -1;

    jobBoard.close();
    garage.close();
    careerHud.hideDeliveryComplete();
    careerHud.update({
      visible: false,
      cash: careerCash,
      deliveries: deliveriesCompleted,
      secretsFound: foundSecrets.size,
      secretsTotal: secretsWorld.secrets.length || 6,
      jeepFuelPct: jeep.getState().fuelPercent,
      inVehicle: false,
      activeContract: null,
      distanceM: 0,
    });
    radioOverlay.close();
    sectorMap.close();
    noteOverlay.close();
    settingsOverlay.close();
    gameOverlays.hidePause();
    gameOverlays.hideEndScreens();
    gameOverlays.setPauseMode('explore', false);
    menu.setVisible(false);

    gamePhase = 'playing';
    sound.setPaused(false);
    // Upgrade streaming ring radius now that user left Main Menu!
    chunkManager.setRingRadius(
      settings.qualityTier === 'low' ? 2 : settings.qualityTier === 'ultra' ? 4 : 3,
    );
    selectMood(1, false);
    travelToExploreSpawn(opts.spawn, true);
    input.requestPointerLock();
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyX' && exploreMode && gamePhase === 'playing' && !settingsOverlay.isOpen()) {
      e.preventDefault();
      sandboxHud.toggle();
    } else if (e.code === 'KeyJ' && gameMode === 'career' && gamePhase === 'playing' && !settingsOverlay.isOpen() && !noteOverlay.isOpen()) {
      e.preventDefault();
      openJobBoardOverlay();
    } else if (e.code === 'KeyU' && gameMode === 'career' && gamePhase === 'playing' && !settingsOverlay.isOpen() && !noteOverlay.isOpen()) {
      e.preventDefault();
      openGarageOverlay();
    }
  });

  const menu = createMainMenu(uiRoot, {
    onStartCareer: (worldSeed) => startCareer(worldSeed),
    onStartExplore: (opts) => startExplore(opts),
    onContinue: () => {
      continueSavedShift();
    },
    onOpenSettings: () => {
      settingsReturnTo = 'menu';
      menu.setVisible(false);
      settingsOverlay.open(settings);
    },
    onQuitDesktop: () => window.ridge9Desktop?.quit(),
    onUiHover: () => sound.playUiHover(),
    onUiClick: () => sound.playUiClick(),
  });

  // 7. Input Handling
  let currentFovScale = 1.0;

  const getActiveTelemetry = () => {
    if (!inVehicle) return player.getTelemetry();
    const js = jeep.getState();
    const worldYaw = js.heading + jeepLookYaw;
    const headingDeg = (((180 - (worldYaw * 180) / Math.PI) % 360) + 360) % 360;
    return {
      headingDeg,
      cardinal: getCompassCardinal(headingDeg),
      sector: getSectorFromWorldXZ(js.x, js.z),
      x: js.x,
      y: js.y + 1.5,
      z: js.z,
      pitchDeg: (jeepLookPitch * 180) / Math.PI,
    };
  };

  const hasActiveBeaconFault = () => anomalyManager.activeEvents.some((e) => e.def.id === 'beacon_fault');

  const getCombinedInteractTarget = (
    pos: THREE.Vector3,
    dir: THREE.Vector3,
  ): { id: WorldInteractableId; label: string; extraId?: string; noteDef?: StoryNoteDef; secretDef?: SecretDef } | null => {
    if (inVehicle || noteOverlay.isOpen()) return null;

    // 0. Optional Hidden Secret Cases (Career mode)
    if (gameMode === 'career') {
      const secret = secretsWorld.getNearestPrompt(pos, dir, foundSecrets);
      if (secret) {
        return { id: 'secret', label: `[E] Inspect Secret — ${secret.title}`, secretDef: secret };
      }
    }

    // 1. Arthur Vance torn logbook notes
    const note = storyNotes.getNearestPrompt(pos, dir);
    if (note) {
      return { id: 'note', label: `[E] Read Note — ${note.location}`, noteDef: note };
    }

    // 2. Tower interior props (radio, map, door, breaker, charger)
    const towerTarget = tower.getInteractableTarget(pos, dir);
    if (towerTarget) {
      if (gameMode === 'career' && towerTarget.id === 'radio') {
        return { id: 'radio', label: '[E] Job Board — Contracts [J]' };
      }
      if (gameMode === 'career' && towerTarget.id === 'charger') {
        return { id: 'charger', label: '[E] 4×4 Garage & Upgrades [U]' };
      }
      return towerTarget;
    }

    // 3. Collectible Red Jerry Cans (when not already carrying one)
    if (!survival.hasFuelCan) {
      for (const can of trailWorld.fuelCans) {
        if (!can.mesh.visible) continue;
        if (pos.distanceTo(can.position) < 3.6) {
          const toCan = new THREE.Vector3().subVectors(can.position, pos).normalize();
          if (toCan.dot(dir) > 0.25) {
            return { id: 'jerry_can', label: '[E] Pick Up Jerry Can', extraId: can.id };
          }
        }
      }
    }

    // 4. Generator Shed fuel drop-off or Garage/Refuel access
    if (pos.distanceTo(trailWorld.generatorRefuelPos) < 4.4) {
      const toGen = new THREE.Vector3().subVectors(trailWorld.generatorRefuelPos, pos).normalize();
      if (toGen.dot(dir) > 0.22) {
        if (survival.hasFuelCan) {
          return { id: 'generator_refuel', label: '[E] Refuel Generator (+45%)' };
        }
        if (gameMode === 'career') {
          return { id: 'garage_shed', label: '[E] Garage & Job Board [U / J]' };
        }
      }
    }

    // 5. East Radio Shed Exterior Field-Fault Reset Box (optional manual fix!)
    if (hasActiveBeaconFault() && pos.distanceTo(trailWorld.radioResetBoxPos) < 4.2) {
      const toBox = new THREE.Vector3().subVectors(trailWorld.radioResetBoxPos, pos).normalize();
      if (toBox.dot(dir) > 0.25) {
        return { id: 'radio_reset', label: '[E] Reset East Beacon Fault (+Bonus)' };
      }
    }

    if (jeep.canEnter(pos)) {
      if (gameMode === 'career' && survival.hasFuelCan && jeep.getState().fuelPercent < 99) {
        return { id: 'jeep_refuel', label: '[E] Pour Jerry Can into 4×4 (+45%)' };
      }
      return {
        id: 'jeep',
        label: '[E] Drive Forestry 4×4',
      };
    }

    // Check proximity to ground stone campfire pit
    const fireDist = pos.distanceTo(compound.campfireWorldPos);
    if (fireDist < 4.0) {
      const toFire = new THREE.Vector3().subVectors(compound.campfireWorldPos, pos).normalize();
      if (toFire.dot(dir) > 0.35) {
        return {
          id: 'campfire',
          label: compound.isCampfireLit() ? '[E] Extinguish Campfire' : '[E] Light Campfire',
        };
      }
    }
    return null;
  };

  const openRadio = () => {
    if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
    if (gameMode === 'career') {
      openJobBoardOverlay();
      return;
    }
    tutorialKeysUsed.radio = true;
    if (radioOverlay.isOpen()) {
      radioOverlay.close();
      input.requestPointerLock();
      return;
    }
    sectorMap.close();
    noteOverlay.close();
    const tel = getActiveTelemetry();
    input.exitPointerLock();
    sound.playRadioOpen();
    radioOverlay.setPowerOnline(powerOnline);
    radioOverlay.open(tel.sector);
  };

  const syncSectorMapState = () => {
    const tel = getActiveTelemetry();
    const js = jeep.getState();
    let objX: number | undefined;
    let objZ: number | undefined;
    let objLabel: string | undefined;

    if (gameMode === 'career' && activeContract) {
      objX = activeContract.destX;
      objZ = activeContract.destZ;
      objLabel = activeContract.destinationName;
    } else if (gameMode !== 'career') {
      const firstThreat = anomalyManager.activeEvents.find((e) => e.def.category === 'hazard');
      if (firstThreat) {
        const rowIdx = ['A', 'B', 'C', 'D'].indexOf(firstThreat.def.sector[0] ?? '');
        const colIdx = Number(firstThreat.def.sector[1] ?? '0') - 1;
        if (rowIdx >= 0 && colIdx >= 0) {
          objX = -450 + colIdx * 300;
          objZ = -450 + rowIdx * 300;
          objLabel = 'ALERT';
        }
      }
    }

    const poweredList =
      gameMode === 'career'
        ? getContractDestinations()
            .filter((d) => poweredOutposts.has(d.id))
            .map((d) => ({ id: d.id, x: d.x, z: d.z, name: d.name }))
        : [];

    sectorMap.updateState({
      playerX: tel.x,
      playerZ: tel.z,
      headingDeg: tel.headingDeg,
      sector: tel.sector,
      jeepX: js.x,
      jeepZ: js.z,
      collectedNoteIds: Array.from(survival.collectedNotes),
      objectiveX: objX,
      objectiveZ: objZ,
      objectiveLabel: objLabel,
      poweredOutposts: poweredList,
    });
  };

  const openMap = () => {
    if (gamePhase !== 'playing' || settingsOverlay.isOpen()) return;
    tutorialKeysUsed.map = true;
    if (sectorMap.isOpen()) {
      sectorMap.close();
      input.requestPointerLock();
      return;
    }
    radioOverlay.close();
    noteOverlay.close();
    input.exitPointerLock();
    syncSectorMapState();
    sectorMap.open();
  };

  const input = new InputManager(canvas, {
    onToggleSearchlight: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen() || noteOverlay.isOpen()) return;
      if (inVehicle) {
        const on = jeep.toggleHeadlights();
        sound.playToggleClick(on);
        hud.showToast(on ? 'Headlights ON' : 'Headlights OFF', 1200);
        return;
      }
      tutorialKeysUsed.light = true;
      const on = tools.toggleSearchlight();
      sound.playToggleClick(on);
    },
    onToggleHeadlights: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen() || !inVehicle) return;
      const on = jeep.toggleHeadlights();
      sound.playToggleClick(on);
      hud.showToast(on ? 'Headlights ON' : 'Headlights OFF', 1200);
    },
    onHorn: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen() || !inVehicle) return;
      sound.playHorn();
    },
    onToggleVehicleCam: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen() || !inVehicle) return;
      const mode = jeep.toggleCameraMode();
      syncWeatherShelters();
      hud.showToast(mode === 'chase' ? 'Chase Camera' : 'Cab View', 1200);
    },
    onToggleThermal: () => {
      if (gamePhase !== 'playing' || settingsOverlay.isOpen() || noteOverlay.isOpen()) return;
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
      if (noteOverlay.isOpen()) {
        noteOverlay.close();
        return;
      }
      if (inVehicle) {
        enterOrExitVehicle(false);
        return;
      }
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      const target = getCombinedInteractTarget(camera.position, dir);
      if (!target) return;

      if (target.id === 'secret' && target.secretDef) {
        collectSecret(target.secretDef);
      } else if (target.id === 'note' && target.noteDef) {
        openStoryNote(target.noteDef);
      } else if (target.id === 'jerry_can' && target.extraId) {
        if (survival.pickupFuelCan(target.extraId)) {
          trailWorld.setFuelCanCollected(target.extraId, true);
          sound.playToggleClick(true);
          hud.showToast(gameMode === 'career' ? 'Picked up Red Jerry Can — refuel 4×4 or Generator [E]' : 'Picked up Red Jerry Can — take to Generator Shed', 2800);
        }
      } else if (target.id === 'jeep_refuel') {
        const added = jeep.refuel(45);
        survival.hasFuelCan = false;
        sound.playFuelPour();
        hud.showToast(`Refueled 4×4 (+${Math.round(added)}%)`, 2200);
      } else if (target.id === 'garage_shed') {
        openGarageOverlay(true);
      } else if (target.id === 'generator_refuel') {
        const added = survival.pourFuelIntoGenerator();
        if (added > 0) {
          fuelWarningShown = false;
          sound.playFuelPour();
          if (!powerOnline) {
            setPowerState(true, false);
          }
          hud.showDispatchSubtitle(`Generator refueled (+${Math.round(added)}%). Station power stabilized.`, 3200);
        }
      } else if (target.id === 'radio_reset') {
        if (hasActiveBeaconFault()) {
          anomalyManager.clearEventById('beacon_fault', makeCurrentCtx());
          anomalyManager.correct += 1;
          tools.rechargeBattery(40);
          sound.playResetSwitch();
          hud.showDispatchSubtitle(
            'Dispatch: East beacon back online — nice field repair, Ridge 9! +1 Bonus & +40% NV battery.',
            4800,
          );
        }
      } else if (target.id === 'jeep') {
        enterOrExitVehicle(true);
      } else if (target.id === 'radio') openRadio();
      else if (target.id === 'map') openMap();
      else if (target.id === 'door') {
        const opened = tower.toggleDoor();
        sound.playToggleClick(opened);
      } else if (target.id === 'campfire') {
        const lit = compound.toggleCampfire();
        sound.playToggleClick(lit);
        hud.showToast(lit ? 'Campfire lit' : 'Campfire extinguished', 1800);
      } else if (target.id === 'charger') {
        if (gameMode === 'career') {
          openGarageOverlay(true);
        } else if (!powerOnline) {
          hud.showDispatchSubtitle('Charger offline — reset breaker or refuel generator [E].', 3200);
        } else {
          tools.rechargeBattery(100);
          sound.playToggleClick(true);
          hud.showDispatchSubtitle('Thermal scope battery recharged to 100%.', 2400);
        }
      } else if (target.id === 'breaker') {
        if (!powerOnline) {
          if (survival.isFuelActive(shiftClock.currentShift.id) && survival.generatorFuel <= 0.1) {
            hud.showDispatchSubtitle('Generator tank empty! Bring a Red Jerry Can to the shed [E].', 3600);
          } else {
            setPowerState(true, false);
            anomalyManager.clearEventById('power_surge', makeCurrentCtx());
            sound.playBreakerSnap(true);
            hud.showDispatchSubtitle('Breaker reset — cabin power & radio restored.', 3000);
          }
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
      if (noteOverlay.isOpen()) {
        noteOverlay.close();
        return;
      }
      if (jobBoard.isOpen()) {
        jobBoard.close();
        input.requestPointerLock();
        return;
      }
      if (garage.isOpen()) {
        garage.close();
        input.requestPointerLock();
        return;
      }
      if (careerHud.isDeliveryCardOpen()) {
        careerHud.hideDeliveryComplete();
        input.requestPointerLock();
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
        sound.setPaused(true);
        input.exitPointerLock();
        gameOverlays.setPauseMode(gameMode, Boolean(activeContract));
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
      if (gamePhase !== 'playing' || radioOverlay.isOpen() || sectorMap.isOpen() || settingsOverlay.isOpen() || jobBoard.isOpen() || garage.isOpen() || careerHud.isDeliveryCardOpen()) return;
      if (inVehicle) {
        const ySign = settings.invertY ? -1 : 1;
        jeepLookYaw = Math.max(-1.35, Math.min(1.35, jeepLookYaw - dx * 0.0022 * settings.mouseSensitivity));
        jeepLookPitch = Math.max(-0.5, Math.min(0.55, jeepLookPitch - dy * 0.002 * settings.mouseSensitivity * ySign));
        return;
      }
      player.applyLookDelta(dx, dy, currentFovScale);
    },
    onZoomChange: (zoomed) => {
      debugZoomOverride = null;
      if (zoomed && gamePhase === 'playing') {
        tutorialKeysUsed.bino = true;
        if (shiftClock.currentShift.id === 'tutorial') {
          tutorialSteps.scannedOrDescended = true;
        }
      }
      if (gamePhase === 'playing' && !settingsOverlay.isOpen()) {
        sound.playBinocularsClick(zoomed);
      }
    },
  });

  canvas.addEventListener('click', () => {
    if (gamePhase === 'playing' && !radioOverlay.isOpen() && !sectorMap.isOpen() && !settingsOverlay.isOpen() && !jobBoard.isOpen() && !garage.isOpen() && !careerHud.isDeliveryCardOpen() && !input.state.pointerLocked) {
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
      setGroundPose(x, z, headingDeg, pitchDeg) {
        player.setFullPose(x, getWorldHeight(x, z), z, headingDeg, pitchDeg, false);
      },
      setFullPose(x, footY, z, headingDeg, pitchDeg, crouching = false) {
        player.setFullPose(x, footY, z, headingDeg, pitchDeg, crouching);
      },
      setDoorOpen(open) {
        tower.setDoorOpen(open);
        lighting.refreshIndoorShadows();
      },
      setCampfireLit(lit) {
        compound.setCampfireLit(lit);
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
      startShift(id, seed) {
        startShift(id, seed);
      },
      startCareer(seed) {
        startCareer(seed);
      },
      openJobBoard(open) {
        openJobBoardOverlay(open);
      },
      openGarage(open) {
        openGarageOverlay(open);
      },
      acceptContract(contract) {
        acceptContract(contract);
      },
      completeActiveContract() {
        completeActiveContract();
      },
      setCareerCash(amount) {
        careerCash = Math.max(0, Math.round(amount));
        garage.sync(careerCash, upgrades, jeep.getState().fuelPercent, isNearRidge9Garage());
      },
      buyUpgrade(id) {
        return buyUpgrade(id);
      },
      collectSecret(id) {
        const def = id ? secretsWorld.secrets.find((s) => s.id === id) : secretsWorld.secrets.find((s) => !foundSecrets.has(s.id));
        return def ? collectSecret(def) : false;
      },
      setJeepFuel(pct) {
        jeep.setFuelPercent(pct);
      },
      getCareerState() {
        return {
          mode: gameMode,
          cash: careerCash,
          deliveriesCompleted,
          upgrades: { ...upgrades },
          poweredOutposts: Array.from(poweredOutposts),
          foundSecrets: Array.from(foundSecrets),
          activeContract: activeContract ? { ...activeContract } : null,
          jeepFuel: jeep.getState().fuelPercent,
        };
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
        noteOverlay.close();
        settingsOverlay.close();
        gameOverlays.hidePause();
        if (type === 'radio') {
          gamePhase = 'playing';
          sound.setPaused(false);
          radioOverlay.setPowerOnline(powerOnline);
          radioOverlay.open(getActiveTelemetry().sector);
        } else if (type === 'map') {
          gamePhase = 'playing';
          sound.setPaused(false);
          syncSectorMapState();
          sectorMap.open();
        } else if (type === 'pause') {
          gamePhase = 'paused';
          sound.setPaused(true);
          gameOverlays.showPause();
        } else if (type === 'settings') {
          settingsReturnTo = gamePhase === 'paused' ? 'pause' : 'menu';
          menu.setVisible(false);
          settingsOverlay.open(settings);
        } else {
          gamePhase = 'playing';
          sound.setPaused(false);
        }
      },
      triggerFail(reason = 'Wildfire Uncontained — Campfire spread across Sector A3.') {
        triggerFail(reason);
      },
      triggerTrueEnding() {
        STORY_NOTES.forEach((n) => survival.collectedNotes.add(n.id));
        persistCollectedNotes();
        storyNotes.setCollected(survival.collectedNotes);
        triggerShiftComplete();
      },
      triggerReplacedEnding() {
        triggerFail('3+ uncontained anomalies breached Ridge 9.', true);
      },
      setWarmth(val) {
        survival.warmth = Math.max(0, Math.min(100, val));
      },
      setFuel(val) {
        survival.generatorFuel = Math.max(0, Math.min(100, val));
      },
      giveFuelCan() {
        survival.hasFuelCan = true;
      },
      collectNote(id) {
        survival.collectedNotes.add(id);
        persistCollectedNotes();
        storyNotes.setCollected(survival.collectedNotes);
      },
      openNote(id) {
        const def = STORY_NOTES.find((n) => n.id === id);
        if (def) openStoryNote(def);
      },
      getSurvivalState() {
        return {
          ...lastSurvival,
          notesFound: survival.collectedNotes.size,
          collectedNotes: Array.from(survival.collectedNotes),
        };
      },
      setJeepPose(x, z, headingRad, headlightsOn) {
        jeep.setPose(x, z, headingRad, headlightsOn);
        colliderGrid.setVehicleCircle(x, z, 1.85);
        syncWeatherShelters();
      },
      enterJeep(enter) {
        enterOrExitVehicle(enter);
      },
      setJeepCam(mode) {
        if (jeep.getState().cameraMode !== mode) {
          jeep.toggleCameraMode();
        }
        syncWeatherShelters();
      },
      getJeepState() {
        return { ...jeep.getState(), inVehicle };
      },
      getColliderStats() {
        return { circles: colliderGrid.getCircleCount(), boxes: colliderGrid.getBoxCount() };
      },
      getAudioEvents() {
        return { footsteps: footstepCount, landings: landingCount, lastGait, lastImpact, stepTimes: stepTimes.slice(-20) };
      },
      getTelemetry() {
        return getActiveTelemetry();
      },
      getGameState() {
        return {
          phase: gamePhase,
          shift: shiftClock.currentShift.id,
          clock: shiftClock.getFormattedClock(),
          powerOnline,
          battery: Math.round(tools.battery),
          simTime,
          doorOpen: tower.isDoorOpen(),
          campfireLit: compound.isCampfireLit(),
          inVehicle,
          summary: anomalyManager.getSummary(),
        };
      },
      getRenderStats() {
        const pp = postProcessing.getLastRenderStats();
        return {
          calls: pp.calls,
          triangles: pp.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          heapMb: readHeapMb(),
          trees: forest.treeCount,
          clutter: forest.clutterCount,
          mood: activePreset.label,
          biome: getBiomeAt(camera.position.x, camera.position.z),
        };
      },
      setMapView(mode) {
        sectorMap.setViewMode(mode);
      },
      triggerUnstuck() {
        triggerUnstuck();
      },
      setSeed(seed) {
        return applyWorldSeedAndRefresh(seed);
      },
      getSeed() {
        return getWorldSeed();
      },
      getWorldPois() {
        return getWorldPois();
      },
      getChunkStats() {
        return chunkManager.getStats();
      },
      getBiomeAt(x, z) {
        return getBiomeAt(x, z);
      },
      flushChunksNow(x, z, steps = 40) {
        const focus = new THREE.Vector3(x, getWorldHeight(x, z), z);
        for (let i = 0; i < steps; i++) {
          chunkManager.update(0.016, simTime, focus, colliderGrid, lighting.activeKeyDirection, lighting.fog.color, lighting.fog.density, activePreset.lights.keyIsMoon);
        }
      },
      getAssetStats() {
        return {
          cc0Active: cc0.active,
          textures: Object.keys(cc0.textures).length,
          hdris: Object.keys(cc0.hdris).length,
          models: Object.keys(cc0.models).length,
          characters: Object.keys(cc0.characters).length,
          placedProps: cc0Props.propCount,
        };
      },
      setStalkerDemo(active, x, z) {
        stalkerDemoActive = active;
        stalkerActor.setActive(active, x, z);
      },
      getActorStats() {
        return {
          playerBodyLoaded: playerBody.isLoaded,
          stalkerLoaded: stalkerActor.isLoaded,
          dropInOverrides: Object.keys(dropInActors.overrides).length,
        };
      },
      setQualityTier(tier) {
        applySettings({ ...settings, qualityTier: tier }, false);
      },
      setDrawDistance(dd) {
        applySettings({ ...settings, drawDistance: dd }, false);
      },
      setAnisotropy(lv) {
        applySettings({ ...settings, anisotropy: lv }, false);
      },
      snapToolsNow() {
        const z = debugZoomOverride ?? input.state.zoomHeld;
        for (let i = 0; i < 40; i++) {
          tools.update(0.05, simTime, z, lastWeatherState.rainIntensity, lastWeatherState.mistStrength, false, allOccluders);
        }
      },
      auditScene() {
        return scene.children.map((ch) => {
          let meshes = 0;
          let inst = 0;
          let shadow = 0;
          ch.traverse((o) => {
            if (o instanceof THREE.InstancedMesh) {
              inst += 1;
              if (o.castShadow) shadow += 1;
            } else if (o instanceof THREE.Mesh) {
              meshes += 1;
              if (o.castShadow) shadow += 1;
            }
          });
          return { name: ch.name || ch.type, meshes, inst, shadow, vis: ch.visible };
        }).filter((r) => r.meshes + r.inst > 0);
      },
      startExplore(opts) {
        startExplore(opts);
      },
      setExplorePanelOpen(open) {
        sandboxHud.setOpen(open);
      },
    };
  }

  // Unlock Web Audio cleanly on first pointer/key gesture
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
  window.addEventListener('keydown', () => sound.unlock(), { once: true });

  // 10. Main Render Loop (100% frozen simulation when gamePhase === 'paused'!)
  let rafId = 0;
  let lastTime = performance.now();
  let lastWeatherState = weather.update(0, 0, camera.position, () => {});
  const tmpCamDir = new THREE.Vector3();
  const tmpFootPos = new THREE.Vector3();

  const buildObjectives = (activePlay: boolean): { title?: string; items?: ObjectiveItem[]; hints?: TutorialKeyHint[] } => {
    if (!activePlay) return {};
    if (shiftClock.currentShift.id === 'tutorial') {
      const items: ObjectiveItem[] = [
        { text: 'Walk outside on the catwalk (WASD)', done: tutorialSteps.walkedOutside },
        { text: 'Scan North cabin (RMB) or climb down', done: tutorialSteps.scannedOrDescended },
        { text: 'Spot campfire smoke in Sector A3', done: tutorialSteps.spottedSmoke },
        { text: 'Open Radio (R) & report Hazard', done: tutorialSteps.reportedHazard },
        { text: 'Hold out until 06:00 AM', done: shiftClock.completed },
      ];
      const hints: TutorialKeyHint[] = [
        { key: 'WASD', label: 'Move', used: tutorialKeysUsed.move },
        { key: 'RMB', label: 'Binoculars', used: tutorialKeysUsed.bino },
        { key: 'F', label: 'Light', used: tutorialKeysUsed.light },
        { key: 'M', label: 'Map', used: tutorialKeysUsed.map },
        { key: 'R', label: 'Radio', used: tutorialKeysUsed.radio },
      ];
      return { title: 'ORIENTATION CHECKLIST', items, hints };
    }
    const items: ObjectiveItem[] = [
      { text: 'Scan valley • Report Hazards/Anomalies (R)', done: anomalyManager.correct > 0 },
      { text: 'Watch Breaker [E] & NV Battery [T]', done: false },
    ];
    if (lastSurvival.fuelActiveOnShift && lastSurvival.generatorFuel < 35) {
      items.push({
        text: survival.hasFuelCan
          ? 'Bring Red Jerry Can to Generator Shed [E]'
          : `Refuel Generator (${Math.round(lastSurvival.generatorFuel)}%) — Find Jerry Can`,
        done: false,
      });
    }
    if (lastSurvival.warmth < 35) {
      items.push({
        text: 'Warm up at Stove, Campfire, or Brazier!',
        done: false,
      });
    }
    return { title: 'WATCH ORDERS', items };
  };

  const stoveWorldPos = new THREE.Vector3(TOWER_POS.x + 1.82, TOWER_DECK_Y + 0.65, TOWER_POS.z + 1.56);

  const tmpColorScratch = new THREE.Color();
  const tmpBiomeColorScratch = new THREE.Color();
  let prevFrameMs = 12;
  let skippedChunkFrames = 0;
  let lastCamYaw = 0;
  let spikeLogCount = 0;

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    if (webglLost) return;
    const tickStartMs = performance.now();
    const rawDt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
    lastTime = now;

    if (Math.abs(camera.rotation.y - lastCamYaw) > 0.012) {
      lastCamYaw = camera.rotation.y;
      lastTurnTimeMs = tickStartMs;
    }

    // Gate ALL simulation timers, animations, physics, weather & audio while paused!
    const isPaused = gamePhase === 'paused';
    const noteReading = noteOverlay.isOpen();
    const dt = isPaused ? 0 : rawDt;
    const simDt = isPaused || noteReading ? 0 : rawDt;
    if (!isPaused) {
      simTime += dt;
      boundaryToastCooldown = Math.max(0, boundaryToastCooldown - dt);
    }

    const activePlay =
      gamePhase === 'playing' &&
      !radioOverlay.isOpen() &&
      !sectorMap.isOpen() &&
      !settingsOverlay.isOpen() &&
      !jobBoard.isOpen() &&
      !garage.isOpen() &&
      !careerHud.isDeliveryCardOpen() &&
      !noteReading;
    const zoomHeld = activePlay && !inVehicle ? (debugZoomOverride ?? input.state.zoomHeld) : false;
    const toolsState = tools.update(
      dt,
      simTime,
      zoomHeld,
      lastWeatherState.rainIntensity,
      lastWeatherState.mistStrength,
      input.state.sprint,
      inVehicle ? allOccluders : allOccludersWithJeep,
      inVehicle ? 0 : currentSprintFov,
    );
    currentFovScale = toolsState.fovScale;

    let currentSurface: 'wood' | 'ground' = 'wood';
    let footstepAllowed = false;
    let moveSpeed = 0;
    let moveGait: 'crouch' | 'walk' | 'sprint' = 'walk';
    const physicsStartMs = performance.now();
    if (activePlay && !inVehicle) {
      const moveRes = player.update(dt, input.state, toolsState.swayPitch, toolsState.swayYaw, {
        doorOpen: tower.isDoorOpen(),
        compoundColliders: compound.colliders,
        colliderGrid,
      });
      currentSurface = moveRes.surface;
      currentStamina = moveRes.stamina;
      currentSprintFov = moveRes.sprintFovOffset;
      footstepAllowed = moveRes.grounded;
      moveSpeed = moveRes.speed;
      moveGait = moveRes.gait;
      if (moveRes.landed) {
        landingCount += 1;
        lastImpact = moveRes.impactStrength;
        sound.playLandingThud(moveRes.surface, moveRes.impactStrength);
      }
      if (moveRes.speed > 0.4) {
        tutorialKeysUsed.move = true;
      }
      if (moveRes.hitBoundary && boundaryToastCooldown <= 0) {
        boundaryToastCooldown = 4.0;
        hud.showToast('Steep ridge boundary — staying inside Ridge 9 basin.', 3200);
      }
      if (shiftClock.currentShift.id === 'tutorial') {
        const distFromCenter = Math.hypot(camera.position.x - TOWER_POS.x, camera.position.z - TOWER_POS.z);
        if (distFromCenter > 2.55) {
          tutorialSteps.walkedOutside = true;
        }
        if (moveRes.footY < TOWER_DECK_Y - 1.5) {
          tutorialSteps.scannedOrDescended = true;
        }
        const hasSmoke = anomalyManager.activeEvents.some((e) => e.def.id === 'campfire_smoke');
        if (hasSmoke && camera.position.z < 50) {
          camera.getWorldDirection(tmpCamDir);
          if (tmpCamDir.z < -0.65 && (zoomHeld || distFromCenter > 2.55)) {
            tutorialSteps.spottedSmoke = true;
          }
        }
      }
    }

    // Update Forestry 4x4 Jeep (physics when driving, gentle suspension settle when parked)
    if (!isPaused) {
      jeep.update(
        simDt,
        simTime,
        activePlay && inVehicle,
        activePlay && inVehicle ? input.state : null,
        colliderGrid,
        camera,
        jeepLookYaw,
        jeepLookPitch,
      );
      colliderGrid.setVehicleCircle(jeep.position.x, jeep.position.z, 1.85);
      const vs = jeep.getState();
      sound.updateVehicleAudio(
        activePlay && inVehicle,
        Math.abs(vs.speed),
        vs.throttleAbs,
        vs.cameraMode === 'cab',
      );
      syncWeatherShelters();
    } else {
      sound.updateVehicleAudio(false, 0, 0, false);
    }
    const physicsMs = performance.now() - physicsStartMs;

    // 1. Weather, Lightning Flashes, Wind Sway, God Rays, Fireflies, Pollen & Global Rain
    if (!isPaused) {
      lastWeatherState = weather.update(dt, simTime, camera.position, (delaySec, strength) => {
        sound.scheduleThunder(delaySec, strength);
      });
      breakerShake *= Math.exp(-6.5 * dt);

      sky.update(simTime);
      terrain.update(simTime);
      terrain.setRainWetness(lastWeatherState.rainIntensity);
      lake.update(simTime);
      lake.setWeather(lastWeatherState.rainIntensity, lastWeatherState.windStrength, lastWeatherState.lightningFlash);
      forest.updateWind(simTime, lastWeatherState.windStrength);
      tower.update(simTime, lastWeatherState.windStrength, lastWeatherState.rainIntensity);
      tower.setClockMinutes(shiftClock.inGameMinutes);
      compound.update(simTime, lastWeatherState.rainIntensity, activePreset.id === 2 || activePreset.id === 3 || activePreset.id === 5);
      cc0Props.update(
        simTime,
        tower.isDoorOpen() ? Math.min(1.0, 0.35 + lastWeatherState.windStrength * 0.4) : 0.12,
        activePreset.id === 2 || activePreset.id === 3 || activePreset.id === 5,
      );
      trailWorld.setBeaconFaultActive(hasActiveBeaconFault());
      trailWorld.setGeneratorFuelLow(lastSurvival.fuelActiveOnShift && lastSurvival.generatorFuel < 32);
      trailWorld.update(simTime);
      storyNotes.update(simTime);
      deliveryBeacon.update(simTime);
      secretsWorld.group.visible = gameMode === 'career';
      if (gameMode === 'career') secretsWorld.update(simTime);
      landmarks.update(simTime, activePreset.lights.beaconScale);

      const foot = player.getFootPosition();
      if (inVehicle) {
        tmpFootPos.copy(jeep.position);
      } else {
        tmpFootPos.set(foot.x, foot.y, foot.z);
      }
      groundCover.update(
        simTime,
        lastWeatherState.windStrength,
        tmpFootPos,
        jeep.position,
        lighting.activeKeyDirection,
        activePreset.lights.keyColor,
        activePreset.sss.color,
        activePreset.sss.strength,
        activePreset.lights.hemiSky,
        activePreset.fog.color,
        activePreset.fog.density,
      );
    }

    // Grounded-only time-based gait footsteps (crouch 0.62s / walk 0.44s / sprint 0.27s)
    const foot = player.getFootPosition();
    const insideCabin =
      !inVehicle &&
      foot.y >= TOWER_DECK_Y - 0.5 &&
      Math.abs(camera.position.x - TOWER_POS.x) < 2.42 &&
      Math.abs(camera.position.z - TOWER_POS.z) < 2.42;
    const stepInterval = moveGait === 'crouch' ? 0.62 : moveGait === 'sprint' ? 0.27 : 0.44;
    if (activePlay && !inVehicle && footstepAllowed && moveSpeed > 0.35) {
      stepTimer += dt;
      if (stepTimer >= stepInterval) {
        stepTimer -= stepInterval;
        footstepCount += 1;
        lastGait = moveGait;
        stepTimes.push(simTime);
        if (stepTimes.length > 40) stepTimes.shift();
        sound.playFootstep(insideCabin, currentSurface, moveGait);
      }
    } else if (!isPaused) {
      stepTimer = Math.min(stepTimer, stepInterval * 0.55);
    }

    camera.getWorldDirection(tmpCamDir);

    if (gamePhase === 'playing' && !noteReading && exploreMode) {
      if (!exploreTimeFrozen) {
        exploreTimeMinutes = (exploreTimeMinutes + simDt * 0.35) % 1440;
        tower.setClockMinutes(exploreTimeMinutes);
      }
      if (exploreSurvivalHazards) {
        const nearStove = insideCabin && camera.position.distanceTo(stoveWorldPos) < 3.6;
        const nearCampfire = compound.isCampfireLit() && camera.position.distanceTo(compound.campfireWorldPos) < 4.5;
        const nearBrazier = camera.position.distanceTo(trailWorld.brazierWorldPos) < 4.8;
        lastSurvival = survival.update({
          dt: simDt,
          elapsedTime: simTime,
          shiftId: 'night2',
          moodId: activePreset.id,
          rainIntensity: lastWeatherState.rainIntensity,
          inVehicleCab: inVehicle && jeep.getState().cameraMode === 'cab',
          nearHeatSource: nearStove || nearCampfire || nearBrazier,
          insideTowerCabin: insideCabin,
        });
      }
    } else if (gamePhase === 'playing' && !noteReading && gameMode === 'career') {
      // Career Wilderness Delivery loop: warmth scaled by heatedCab upgrade, no watch-shift fail timers!
      const nearStove = insideCabin && camera.position.distanceTo(stoveWorldPos) < 3.6;
      const nearCampfire = compound.isCampfireLit() && camera.position.distanceTo(compound.campfireWorldPos) < 4.5;
      const nearBrazier = camera.position.distanceTo(trailWorld.brazierWorldPos) < 4.8;
      lastSurvival = survival.update({
        dt: simDt,
        elapsedTime: simTime,
        shiftId: activeContract ? 'night2' : 'tutorial',
        moodId: activePreset.id,
        rainIntensity: lastWeatherState.rainIntensity,
        inVehicleCab: inVehicle && jeep.getState().cameraMode === 'cab',
        nearHeatSource: nearStove || nearCampfire || nearBrazier,
        insideTowerCabin: insideCabin,
        warmthDrainMult: getWarmthDrainMult(upgrades.heatedCab),
      });

      if (activeContract && activePlay) {
        const apx = inVehicle ? jeep.position.x : foot.x;
        const apz = inVehicle ? jeep.position.z : foot.z;
        const distToDest = Math.hypot(apx - activeContract.destX, apz - activeContract.destZ);
        if (distToDest <= 14.5) {
          completeActiveContract();
        }
      }
    } else if (gamePhase === 'playing' && !noteReading) {
      // Opening Dispatch narrative radio check-in at 0:02s
      if (openingDispatchTimer >= 0) {
        openingDispatchTimer -= simDt;
        if (openingDispatchTimer <= 0) {
          openingDispatchTimer = -1;
          const intro = getDispatchIntroForShift(shiftClock.currentShift.id);
          hud.showDispatchSubtitle(intro.text, 7200);
          if (!intro.silent) sound.playRadioOpen();
        }
      }

      // Light "30% Valheim" Survival: Warmth & Generator Fuel
      const nearStove = insideCabin && camera.position.distanceTo(stoveWorldPos) < 3.6;
      const nearCampfire = compound.isCampfireLit() && camera.position.distanceTo(compound.campfireWorldPos) < 4.5;
      const nearBrazier = camera.position.distanceTo(trailWorld.brazierWorldPos) < 4.8;
      lastSurvival = survival.update({
        dt: simDt,
        elapsedTime: simTime,
        shiftId: shiftClock.currentShift.id,
        moodId: activePreset.id,
        rainIntensity: lastWeatherState.rainIntensity,
        inVehicleCab: inVehicle && jeep.getState().cameraMode === 'cab',
        nearHeatSource: nearStove || nearCampfire || nearBrazier,
        insideTowerCabin: insideCabin,
      });

      if (lastSurvival.fuelActiveOnShift && lastSurvival.generatorFuel < 28 && !fuelWarningShown) {
        fuelWarningShown = true;
        hud.showDispatchSubtitle(
          'WARNING: Station generator fuel below 30%. Bring a Red Jerry Can to the Generator Shed [E]!',
          5500,
        );
      }
      if (lastSurvival.fuelDepletedJustNow) {
        setPowerState(false, false);
        breakerShake = 0.65;
        sound.playBreakerSnap(false);
        hud.showDispatchSubtitle(
          'GENERATOR DRY — Lights & VHF radio offline! Find a Red Jerry Can & refuel at the shed [E].',
          6500,
        );
      }

      const clk = shiftClock.update(simDt);
      if (clk.triggerDeepMood) {
        selectMood(shiftClock.currentShift.deepMood, true);
        hud.showDispatchSubtitle('Dispatch: Dusk has fallen. Switch to Thermal [T] or Searchlight [F] as needed.', 4500);
      }
      if (clk.reachedDawn) {
        triggerShiftComplete();
      } else {
        if (powerOnline && shiftClock.currentShift.breakerTripChance > 0) {
          breakerTimer -= simDt;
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
          simTime,
        );
        const evtRes = anomalyManager.update(
          simDt,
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

    // Dynamic ambient soundscape (automatically silent while paused!)
    const anomSummary = anomalyManager.getSummary();
    const activeBiome = getBiomeAt(camera.position.x, camera.position.z);
    const outerDist = Math.max(Math.abs(camera.position.x), Math.abs(camera.position.z));
    const seaProx =
      outerDist > 505 && (activeBiome === 'ocean' || activeBiome === 'coast')
        ? 1.0
        : outerDist > 505 && camera.position.y < SEA_LEVEL + 18
          ? Math.max(0, 1.0 - (camera.position.y - SEA_LEVEL) / 18) * 0.55
          : 0.0;
    if (!isPaused) {
      sound.updateAmbience(dt, {
        insideCabin: insideCabin || (inVehicle && jeep.getState().cameraMode === 'cab'),
        windStrength: lastWeatherState.windStrength,
        rainIntensity: lastWeatherState.rainIntensity,
        isNight: activePreset.id === 2 || activePreset.id === 3,
        activeAnomalyCount: anomSummary.activeAnomalyCount,
        stalkerStage: anomSummary.stalkerStage,
        thermalOn: toolsState.thermalActive,
        powerOnline,
        surgeActive: surgeGreen,
        menuActive: gamePhase === 'menu',
        surfAmount: seaProx,
        elapsedTime: simTime,
      });
    }

    // Cabin interior lighting reacts cleanly to breaker outage, green surge & Time-of-Day
    const flicker =
      surgeGreen
        ? Math.sin(simTime * 31.0) > 0 ? 1.35 : 0.22
        : activePreset.lights.cabinLampIntensity > 4
          ? 1.0 + Math.sin(simTime * 7.3) * 0.025 + Math.sin(simTime * 19.1) * 0.015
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

    lighting.hemiLight.intensity = activePreset.lights.hemiIntensity + lastWeatherState.lightningFlash * 1.45;
    postProcessing.setLightningExposure(lastWeatherState.lightningFlash);
    postProcessing.setThermal(toolsState.thermalAmount, simTime);

    const shakeMag = isPaused ? 0 : Math.max(lastWeatherState.shakeAmount * 0.09, breakerShake * 0.055);
    const savedCamX = camera.position.x;
    const savedCamY = camera.position.y;
    if (shakeMag > 0.002 || lastSurvival.shiverOffset !== 0) {
      camera.position.x += Math.sin(simTime * 57.0) * shakeMag + lastSurvival.shiverOffset;
      camera.position.y += Math.cos(simTime * 49.0) * shakeMag + lastSurvival.shiverOffset * 0.5;
    }

    const telemetry = getActiveTelemetry();
    if (sectorMap.isOpen()) {
      syncSectorMapState();
    }

    const interactTarget = activePlay ? getCombinedInteractTarget(camera.position, tmpCamDir) : null;

    // 1b. Stream outer 256m deterministic chunks & smoothly lerp biome atmosphere/particles
    const biomeAtmo = BIOME_ATMOSPHERES[activeBiome];
    const atmoLerp = Math.max(0, Math.min(1, 1 - Math.exp(-1.5 * Math.max(0, Math.min(rawDt, 0.1)))));
    const targetFogColor = tmpColorScratch.setHex(activePreset.fog.color);
    if (activeBiome !== 'pine') {
      targetFogColor.lerp(tmpBiomeColorScratch.setHex(biomeAtmo.fogColor), activePreset.lights.keyIsMoon ? 0.28 : 0.48);
    }
    lighting.fog.color.lerp(targetFogColor, atmoLerp);
    const targetFogDensity =
      gameMode === 'career' && contractFogDensityOverride !== null
        ? contractFogDensityOverride
        : activePreset.fog.density * biomeAtmo.fogDensityMul;
    lighting.fog.density += (targetFogDensity - lighting.fog.density) * atmoLerp;

    const chunkStartMs = performance.now();
    const allowChunkBuild = prevFrameMs <= 22.0 || gamePhase === 'menu' || skippedChunkFrames >= 3;
    if (allowChunkBuild) skippedChunkFrames = 0;
    else skippedChunkFrames += 1;
    chunkManager.update(
      dt,
      simTime,
      camera.position,
      colliderGrid,
      lighting.activeKeyDirection,
      lighting.fog.color,
      lighting.fog.density,
      activePreset.lights.keyIsMoon,
      allowChunkBuild,
    );
    const chunkBuildMs = performance.now() - chunkStartMs;

    biomeFX.update(
      rawDt,
      simTime,
      camera.position,
      biomeAtmo.particleMode,
      activePreset.lights.keyIsMoon,
    );

    // 1c. Update True First-Person Ranger Body, Rigged Stalker Entity & Drop-In Actors
    dropInActors.update(dt);
    const jsBody = jeep.getState();
    const footPose = player.getFootPosition();
    let bodyAnim: PlayerBodyAnimState = 'idle';
    if (inVehicle) {
      bodyAnim = 'sit';
      const sh = Math.sin(jsBody.heading);
      const ch = Math.cos(jsBody.heading);
      // Match vehicle.ts left-hand driver seat local (0.46, 0.96, -0.08) rotated by heading
      playerBody.update(
        dt,
        jsBody.x + 0.46 * ch - 0.08 * sh,
        jsBody.y + 0.34,
        jsBody.z - 0.46 * sh - 0.08 * ch,
        jsBody.heading,
        bodyAnim,
        jsBody.cameraMode === 'cab',
      );
      playerBody.setVisible(gamePhase !== 'menu' && jsBody.cameraMode !== 'cab');
    } else {
      const moveLen = (input.state.forward || input.state.backward || input.state.left || input.state.right) ? 1 : 0;
      if (footPose.crouching) bodyAnim = 'crouch';
      else if (moveLen > 0 && input.state.sprint) bodyAnim = 'sprint';
      else if (moveLen > 0) bodyAnim = 'walk';
      playerBody.update(dt, footPose.x, footPose.y, footPose.z, player.yaw, bodyAnim, true);
      playerBody.setVisible(gamePhase !== 'menu' && toolsState.zoomAmount < 0.25);
    }

    const stalkEv = anomalyManager.activeEvents.find((e) => e.def.id === 'stalking_figure');
    if (stalkEv && stalkerActor.isLoaded) {
      stalkEv.object.visible = false; // Replace placeholder cylinder with real rigged Rocketbox avatar!
      stalkerActor.setActive(true, stalkEv.object.position.x, stalkEv.object.position.z);
      stalkerActor.update(dt, simTime, camera.position);
    } else if (stalkerDemoActive && stalkerActor.isLoaded) {
      stalkerActor.update(dt, simTime, camera.position);
    } else {
      stalkerActor.setActive(false);
    }

    // Keep sky dome centered on active camera across the entire 4km x 4km seeded world
    sky.mesh.position.copy(camera.position);

    // Distance-cull tiny core micro-detail props when player explores far outer biomes (> 580m)
    const coreDistSq = camera.position.x * camera.position.x + camera.position.z * camera.position.z;
    const nearCore = coreDistSq < 580 * 580;
    cc0Props.group.visible = nearCore;
    trailWorld.group.visible = nearCore;
    compound.group.visible = nearCore;
    jeep.group.visible = inVehicle || camera.position.distanceToSquared(jeep.position) < 420 * 420;

    // 2. Frustum-cull planar lake reflection render pass
    const reflStartMs = performance.now();
    lake.renderReflection(renderer, scene, camera, [
      weather.rainMesh,
      weather.mistGroup,
      biomeFX.group,
      playerBody.group,
      chunkManager.oceanMesh,
      groundCover.group,
    ]);
    const reflectionMs = performance.now() - reflStartMs;

    // 3. Main Linear HDR pass -> Selective UnrealBloomPass -> Contact AO + ACES + Film Grain -> sRGB
    const renderStartMs = performance.now();
    postProcessing.render(scene, camera);
    const renderMs = performance.now() - renderStartMs;
    const frameMs = performance.now() - tickStartMs;
    prevFrameMs = frameMs;

    if (import.meta.env.DEV && (frameMs > 45 || lastHdrBakeMs > 0) && spikeLogCount < 40) {
      const hMs = lastHdrBakeMs;
      lastHdrBakeMs = 0;
      if (frameMs > 45 || hMs > 25) {
        spikeLogCount++;
        console.log(
          `[DEV][SPIKE] total=${frameMs.toFixed(1)}ms physics=${physicsMs.toFixed(1)} chunkBuild=${chunkBuildMs.toFixed(1)} reflection=${reflectionMs.toFixed(1)} render=${renderMs.toFixed(1)} hdrBake=${hMs.toFixed(1)}`,
        );
      }
    } else if (lastHdrBakeMs > 0) {
      lastHdrBakeMs = 0;
    }

    camera.position.x = savedCamX;
    camera.position.y = savedCamY;

    const objInfo = exploreMode || gameMode === 'career'
      ? { title: '', items: [] as ObjectiveItem[], hints: [] as TutorialKeyHint[] }
      : buildObjectives(gamePhase === 'playing' || gamePhase === 'paused');
    const js = jeep.getState();
    const chunkStats = chunkManager.getStats();

    const activeDist =
      activeContract
        ? Math.hypot((inVehicle ? js.x : foot.x) - activeContract.destX, (inVehicle ? js.z : foot.z) - activeContract.destZ)
        : 0;
    careerHud.update({
      visible: gameMode === 'career' && (gamePhase === 'playing' || gamePhase === 'paused'),
      cash: careerCash,
      deliveries: deliveriesCompleted,
      secretsFound: foundSecrets.size,
      secretsTotal: secretsWorld.secrets.length || 6,
      jeepFuelPct: js.fuelPercent,
      inVehicle,
      activeContract,
      distanceM: activeDist,
    });

    const ppStats = postProcessing.getLastRenderStats();
    hud.update(
      telemetry,
      toolsState.zoomAmount,
      rawDt,
      {
        calls: ppStats.calls,
        triangles: ppStats.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        heapMb: readHeapMb(),
        frameMs,
        chunks: chunkStats.loadedChunks,
        biome: activeBiome,
        seed: getWorldSeed(),
      },
      activePreset.label,
      {
        visible: (gamePhase === 'playing' || gamePhase === 'paused') && !exploreMode && gameMode !== 'career',
        shiftLabel: shiftClock.currentShift.id.toUpperCase().replace('NIGHT', 'NIGHT '),
        clockText: shiftClock.getFormattedClock(),
        trust: anomalyManager.trust,
        maxTrust: anomalyManager.maxTrust,
        thermalAmount: toolsState.thermalAmount,
        battery: toolsState.battery,
        powerOnline,
        interactLabel: interactTarget?.label ?? null,
        objectiveTitle: objInfo.title,
        objectiveItems: objInfo.items,
        tutorialHints: objInfo.hints,
        stamina: currentStamina,
        driving: inVehicle,
        jeepSpeedKmh: Math.abs(js.speed) * 3.6,
        jeepCamMode: js.cameraMode,
        jeepLightsOn: js.headlightsOn,
        warmth: lastSurvival.warmth,
        warmingActive: lastSurvival.warmingActive,
        frostIntensity: lastSurvival.frostIntensity,
        generatorFuel: lastSurvival.generatorFuel,
        fuelActive: lastSurvival.fuelActiveOnShift,
        hasFuelCan: lastSurvival.hasFuelCan,
        notesFound: survival.collectedNotes.size,
        totalNotes: STORY_NOTES.length,
      },
    );
  };

  // Pre-warm all key WebGL2 GLSL shader programs during Loading Screen so frame 1 enters cleanly!
  loadingScreen.setProgress(0.97, 'Compiling shaders...');
  try {
    renderer.compile(scene, camera);
  } catch {
    // Graceful continue if driver defers compilation
  }

  rafId = requestAnimationFrame((t) => {
    tick(t);
    loadingScreen.hide();
  });

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    if (radioTransmitTimer !== null) window.clearTimeout(radioTransmitTimer);
    if (pendingHdriTimer !== null) window.clearTimeout(pendingHdriTimer);
    resize.dispose();
    input.dispose();
    loadingScreen.dispose();
    menu.dispose();
    settingsOverlay.dispose();
    radioOverlay.dispose();
    sectorMap.dispose();
    noteOverlay.dispose();
    jobBoard.dispose();
    garage.dispose();
    careerHud.dispose();
    gameOverlays.dispose();
    hud.dispose();
    tools.dispose();
    weather.dispose();
    biomeFX.dispose();
    dropInActors.dispose();
    playerBody.dispose();
    stalkerActor.dispose();
    chunkManager.dispose(colliderGrid);
    jeep.dispose();
    groundCover.dispose();
    secretsWorld.dispose();
    deliveryBeacon.dispose();
    storyNotes.dispose();
    trailWorld.dispose();
    cc0Props.dispose();
    compound.dispose();
    tower.dispose();
    topoMap.dispose();
    landmarks.dispose();
    forest.dispose();
    lake.dispose();
    sky.dispose();
    terrain.dispose();
    cc0.dispose();
    textures.dispose();
    lighting.dispose();
    postProcessing.dispose();
    sound.dispose();
    rendererBundle.dispose();
    renderer.dispose();
  });
}

void bootstrap();
