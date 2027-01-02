import * as THREE from 'three';
import type { InputState } from '../engine/input';
import { OUTER_EXPLORE_LIMIT, getWorldHeight, getWorldNormal } from './biomes';
import { COMPOUND_LAYOUT, type ShelterBox, type SpatialColliderGrid } from './colliders';
import { TOWER_POS, WATER_LEVEL } from './constants';
import { mergeStaticChildrenInGroup } from './geoBatch';

import type { CargoTypeId } from '../gameplay/deliveryContracts';
import {
  createDefaultUpgrades,
  getEngineTorqueMult,
  getFuelCapacityMult,
  getLightbarSpecs,
  getSuspensionDamageMult,
  getTireGripStats,
  type UpgradeLevels,
} from '../gameplay/upgrades';

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = facing +Z
  speed: number; // m/s signed
  headlightsOn: boolean;
  cameraMode: 'cab' | 'chase';
  steeringAngle: number;
  throttleAbs: number;
  fuelPercent: number; // 0..100
  activeCargo: CargoTypeId | null;
}

export interface VehicleCareerPhysics {
  fuelActive: boolean;
  cargoMass: number; // 0.85..1.48
  roadRoughness: number; // 0..100
  mudSnowSlip: number; // 0..100
  onJolt?: (strength: number) => void;
}

export interface ForestryJeepBundle {
  group: THREE.Group;
  position: THREE.Vector3;
  occluders: THREE.Object3D[];
  getState: () => VehicleState;
  setPose: (x: number, z: number, headingRad: number, headlightsOn?: boolean) => void;
  setActiveCargo: (cargoId: CargoTypeId | null) => void;
  setUpgradeLevels: (levels: UpgradeLevels) => void;
  setCareerPhysics: (phys: Partial<VehicleCareerPhysics>) => void;
  setFuelPercent: (pct: number) => void;
  refuel: (pctDelta: number) => number;
  toggleHeadlights: () => boolean;
  toggleCameraMode: () => 'cab' | 'chase';
  canEnter: (playerPos: THREE.Vector3) => boolean;
  getDriverExitPosition: () => THREE.Vector3;
  getCabShelter: () => ShelterBox;
  update: (
    dt: number,
    elapsedTime: number,
    driving: boolean,
    input: InputState | null,
    colliderGrid: SpatialColliderGrid,
    camera: THREE.PerspectiveCamera,
    lookYawOffset?: number,
    lookPitchOffset?: number,
  ) => void;
  dispose: () => void;
}

const WHEEL_RADIUS = 0.48;
const WHEEL_BASE_HALF = 1.48;
const TRACK_HALF = 0.96;
const MAX_FORWARD_SPEED = 20.5;
const MAX_REVERSE_SPEED = 8.5;
const DRIVE_RADIUS = 1.65;
const EXPLORE_BOUNDARY = OUTER_EXPLORE_LIMIT;

function createWheel(tireMat: THREE.Material, hubMat: THREE.Material): THREE.Group {
  const wheel = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.34, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  // Subtle tread lugs around tire circumference
  const lugGeo = new THREE.BoxGeometry(0.36, 0.055, 0.09);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, tireMat);
    lug.position.set(0, Math.cos(a) * WHEEL_RADIUS, Math.sin(a) * WHEEL_RADIUS);
    lug.rotation.x = -a;
    wheel.add(lug);
  }

  // Alloy hub rim + 5 lug bolts
  const rimGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.36, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, hubMat);
  wheel.add(rim);

  const hubCapGeo = new THREE.CylinderGeometry(0.09, 0.10, 0.40, 8);
  hubCapGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(hubCapGeo, hubMat);
  wheel.add(cap);

  mergeStaticChildrenInGroup(wheel);
  return wheel;
}

/**
 * Detailed, genuinely fun-to-drive vintage Forestry 4x4 Jeep/Pickup:
 * - Sculpted two-tone USFS sage-green & cream body, flared wheel arches, slatted grille
 * - Tubular bumper + winch, roof rack + spare tire, wooden cargo crate & red jerry can
 * - Transparent sloped windshield with wipers, interior seats, dashboard & turning steering wheel
 * - Twin HDR headlights + SpotLights (L/F), brake lights, amber roof beacon
 * - 4 spinning & steering treaded tires with 4-wheel slope conformance & tire dust particles!
 */
export function createForestryJeep(): ForestryJeepBundle {
  const group = new THREE.Group();
  group.name = 'Forestry4x4Jeep';

  const occluders: THREE.Object3D[] = [];
  const startX: number = COMPOUND_LAYOUT.jeepBay.x;
  const startZ: number = COMPOUND_LAYOUT.jeepBay.z;
  let heading: number = COMPOUND_LAYOUT.jeepBay.rotY;
  let posX: number = startX;
  let posZ: number = startZ;
  let posY = getWorldHeight(startX, startZ);
  let speed = 0;
  let steering = 0;
  let wheelSpin = 0;
  let headlightsOn = false;
  let cameraMode: 'cab' | 'chase' = 'cab';
  let suspBounce = 0;
  let suspVel = 0;
  let currentPitch = 0;
  let currentRoll = 0;
  let curThrottleAbs = 0;
  let fuelPercent = 100;
  let activeCargo: CargoTypeId | null = null;
  let upgrades: UpgradeLevels = createDefaultUpgrades();
  let careerPhys: VehicleCareerPhysics = {
    fuelActive: false,
    cargoMass: 1.0,
    roadRoughness: 0,
    mudSnowSlip: 0,
  };
  let joltCooldown = 0;
  let cargoBounceY = 0;
  let cargoBounceVel = 0;

  const paintGreen = new THREE.MeshStandardMaterial({ color: 0x486647, roughness: 0.44, metalness: 0.32 });
  const paintCream = new THREE.MeshStandardMaterial({ color: 0xd9d2c0, roughness: 0.48, metalness: 0.22 });
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x222628, roughness: 0.72, metalness: 0.55 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc8cfd4, roughness: 0.28, metalness: 0.85 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.92, metalness: 0.04 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xaab0b5, roughness: 0.38, metalness: 0.75 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2e, roughness: 0.90 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x87613a, roughness: 0.92 });
  const jerryMat = new THREE.MeshStandardMaterial({ color: 0xb03025, roughness: 0.52, metalness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xaec6d4,
    roughness: 0.12,
    metalness: 0.18,
    transparent: true,
    opacity: 0.30,
    side: THREE.DoubleSide,
  });

  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 0.45, 0.42) });
  const brakeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.05, 0.04) });
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.65, 0.12) });

  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  // Chassis frame rails
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.32, 4.45), chassisMat);
  chassis.position.set(0, 0.58, 0.0);
  chassis.castShadow = true;
  bodyPivot.add(chassis);

  // Sculpted lower body tub & hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.56, 1.56), paintGreen);
  hood.position.set(0, 1.02, 1.48);
  hood.castShadow = true;
  hood.receiveShadow = true;
  bodyPivot.add(hood);
  occluders.push(hood);

  // Subtle cream racing/USFS side stripe + raised hood bulge
  const hoodBulge = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.09, 1.32), paintCream);
  hoodBulge.position.set(0, 1.33, 1.45);
  bodyPivot.add(hoodBulge);

  // Flared wheel arches
  for (const sx of [-0.98, 0.98]) {
    for (const sz of [-1.48, 1.48]) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 1.18), chassisMat);
      arch.position.set(sx, 0.96, sz);
      bodyPivot.add(arch);
    }
    // Tubular side steps
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 1.55), chassisMat);
    step.position.set(sx * 0.98, 0.48, 0.06);
    bodyPivot.add(step);
  }

  // Slatted vintage grille
  const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 0.08), chassisMat);
  grilleBg.position.set(0, 1.00, 2.25);
  bodyPivot.add(grilleBg);
  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.36, 0.11), chromeMat);
    slat.position.set(i * 0.18, 1.00, 2.26);
    bodyPivot.add(slat);
  }

  // Tubular front bumper + winch drum
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.20, 0.24), chassisMat);
  bumperF.position.set(0, 0.66, 2.38);
  bumperF.castShadow = true;
  bodyPivot.add(bumperF);
  const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.38, 10), chromeMat);
  winch.rotation.z = Math.PI / 2;
  winch.position.set(0, 0.78, 2.38);
  bodyPivot.add(winch);

  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.20, 0.22), chassisMat);
  bumperR.position.set(0, 0.66, -2.35);
  bodyPivot.add(bumperR);

  // Twin glowing headlights + brake lights (physical decay=2 prevents close-range grass whiteout!)
  const headSpotL = new THREE.SpotLight(0xfff1d2, 0, 96, Math.PI * 0.21, 0.72, 2.0);
  const headSpotR = new THREE.SpotLight(0xfff1d2, 0, 96, Math.PI * 0.21, 0.72, 2.0);
  const headTargetL = new THREE.Object3D();
  const headTargetR = new THREE.Object3D();
  headSpotL.position.set(-0.68, 1.04, 2.32);
  headSpotR.position.set(0.68, 1.04, 2.32);
  headTargetL.position.set(-0.68, 0.25, 24);
  headTargetR.position.set(0.68, 0.25, 24);
  bodyPivot.add(headSpotL, headSpotR, headTargetL, headTargetR);
  headSpotL.target = headTargetL;
  headSpotR.target = headTargetR;

  for (const hx of [-0.66, 0.66]) {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.08, 14), chromeMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(hx, 1.02, 2.26);
    bodyPivot.add(bezel);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.09, 14), headMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(hx, 1.02, 2.27);
    bodyPivot.add(lens);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), brakeMat);
    tail.position.set(hx * 1.2, 1.02, -2.26);
    bodyPivot.add(tail);
  }

  // Cab doors, cream roof, sloped windshield, side mirrors & interior
  const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.16, 1.66), chassisMat);
  cabFloor.position.set(0, 0.78, 0.05);
  bodyPivot.add(cabFloor);

  for (const sx of [-0.90, 0.90]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.66, 1.56), paintGreen);
    door.position.set(sx, 1.12, 0.05);
    door.castShadow = true;
    bodyPivot.add(door);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.11, 1.52), paintCream);
    stripe.position.set(sx, 1.12, 0.05);
    bodyPivot.add(stripe);

    // Side mirrors
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.035), chromeMat);
    arm.position.set(sx * 1.12, 1.54, 0.64);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.14), chromeMat);
    mir.position.set(sx * 1.24, 1.54, 0.64);
    bodyPivot.add(arm, mir);

    // A/B pillars
    const pA = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.66, 0.09), paintCream);
    pA.position.set(sx, 1.72, 0.66);
    pA.rotation.x = -0.32;
    const pB = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.68, 0.14), paintCream);
    pB.position.set(sx, 1.72, -0.68);
    bodyPivot.add(pA, pB);
  }

  // Cab rear bulkhead
  const cabBack = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.66, 0.12), paintGreen);
  cabBack.position.set(0, 1.12, -0.72);
  bodyPivot.add(cabBack);
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.52, 0.04), glassMat);
  rearGlass.position.set(0, 1.72, -0.70);
  bodyPivot.add(rearGlass);

  // Cream cab roof + amber roof beacon + roof rack & spare tire
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.12, 1.62), paintCream);
  roof.position.set(0, 2.08, -0.02);
  roof.castShadow = true;
  bodyPivot.add(roof);
  occluders.push(roof);

  const beaconBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.22), chassisMat);
  beaconBar.position.set(0, 2.18, 0.22);
  bodyPivot.add(beaconBar);
  const beaconL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.10, 0.14, 10), beaconMat);
  beaconL.position.set(-0.42, 2.25, 0.22);
  const beaconR = beaconL.clone();
  beaconR.position.x = 0.42;
  bodyPivot.add(beaconL, beaconR);

  // Sloped transparent windshield + wiper blades
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.70, 0.64), glassMat);
  windshield.position.set(0, 1.72, 0.68);
  windshield.rotation.x = -0.32;
  windshield.renderOrder = 4;
  bodyPivot.add(windshield);
  for (const wx of [-0.36, 0.34]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.025, 0.025), chassisMat);
    wiper.position.set(wx, 1.48, 0.78);
    wiper.rotation.z = 0.18;
    bodyPivot.add(wiper);
  }

  // Interior bucket seats, dashboard & turning steering wheel
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.28, 0.42), chassisMat);
  dash.position.set(0, 1.32, 0.56);
  bodyPivot.add(dash);

  for (const sx of [-0.46, 0.46]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.52), seatMat);
    base.position.set(sx, 0.96, -0.05);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.58, 0.14), seatMat);
    back.position.set(sx, 1.28, -0.28);
    back.rotation.x = -0.14;
    bodyPivot.add(base, back);
  }

  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(0.46, 1.38, 0.34); // Left-hand drive when facing +Z!
  steeringPivot.rotation.x = -0.45;
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 8, 18), chassisMat);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.03), chromeMat);
  steeringPivot.add(swRim, swSpoke);
  bodyPivot.add(steeringPivot);

  // Rear pickup cargo bed with wood slats, crate, red jerry can & tailgate spare tire
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.14, 1.56), crateMat);
  bedFloor.position.set(0, 0.80, -1.52);
  bedFloor.receiveShadow = true;
  bodyPivot.add(bedFloor);
  for (const sx of [-0.90, 0.90]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.56, 1.56), paintGreen);
    wall.position.set(sx, 1.12, -1.52);
    wall.castShadow = true;
    bodyPivot.add(wall);
  }
  const tailgate = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 0.10), paintGreen);
  tailgate.position.set(0, 1.12, -2.26);
  bodyPivot.add(tailgate);

  const cargoCrate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.52, 0.68), crateMat);
  cargoCrate.position.set(-0.38, 1.12, -1.45);
  cargoCrate.castShadow = true;
  bodyPivot.add(cargoCrate);
  const jerryCan = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.36), jerryMat);
  jerryCan.position.set(0.55, 1.07, -1.35);
  jerryCan.castShadow = true;
  bodyPivot.add(jerryCan);

  // Mounted rear spare wheel on tailgate
  const spareWheel = createWheel(rubberMat, hubMat);
  spareWheel.rotation.y = Math.PI / 2;
  spareWheel.position.set(0, 1.24, -2.44);
  spareWheel.scale.setScalar(0.84);
  bodyPivot.add(spareWheel);

  // Upgradeable Roof LED Lightbar (Lv 0 hidden -> Lv 1 compact -> Lv 2 wide dual -> Lv 3 arctic array!)
  const lightbarGroup = new THREE.Group();
  lightbarGroup.position.set(0, 2.20, 0.72);
  lightbarGroup.visible = false;
  const lbHousing = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.11, 0.14), chassisMat);
  const lbLensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.55, 2.75) });
  const lbLens = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.065, 0.04), lbLensMat);
  lbLens.position.set(0, 0, 0.065);
  const lbSpot = new THREE.SpotLight(0xeef6ff, 0, 140, 0.5, 0.72, 1.8);
  lbSpot.position.set(0, 0, 0.12);
  const lbTarget = new THREE.Object3D();
  lbTarget.position.set(0, -1.6, 36);
  lightbarGroup.add(lbHousing, lbLens, lbSpot, lbTarget);
  lbSpot.target = lbTarget;
  bodyPivot.add(lightbarGroup);

  // Physical Delivery Cargo Bed Mount (visible when a contract is active; bounces on hard jolts!)
  const cargoGroup = new THREE.Group();
  cargoGroup.position.set(0, 0.88, -1.56);
  const cargoMeshes: Record<CargoTypeId, THREE.Group> = {
    fuel_drum: new THREE.Group(),
    medicine_crate: new THREE.Group(),
    repair_parts: new THREE.Group(),
    portable_generator: new THREE.Group(),
    timber_bundle: new THREE.Group(),
  };

  // Fuel Drum (twin strapped crimson steel drums)
  const drumMat = new THREE.MeshStandardMaterial({ color: 0xb83828, roughness: 0.48, metalness: 0.45 });
  const drumGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.82, 12);
  const d1 = new THREE.Mesh(drumGeo, drumMat);
  d1.position.set(-0.34, 0.41, 0.12);
  d1.castShadow = true;
  const d2 = new THREE.Mesh(drumGeo, drumMat);
  d2.position.set(0.34, 0.41, -0.10);
  d2.castShadow = true;
  cargoMeshes.fuel_drum.add(d1, d2);

  // Medicine Crate (clean white reinforced case with crimson medical cross!)
  const medMat = new THREE.MeshStandardMaterial({ color: 0xecf0f2, roughness: 0.42, metalness: 0.08 });
  const medCrossMat = new THREE.MeshStandardMaterial({ color: 0xcc2b24, roughness: 0.5 });
  const medBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.72), medMat);
  medBox.position.set(0, 0.31, 0);
  medBox.castShadow = true;
  const mcH = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.75), medCrossMat);
  mcH.position.set(0, 0.32, 0);
  const mcV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.36, 0.75), medCrossMat);
  mcV.position.set(0, 0.32, 0);
  cargoMeshes.medicine_crate.add(medBox, mcH, mcV);

  // Repair Parts Box (heavy olive steel crate + hazard latch bar)
  const partsMat = new THREE.MeshStandardMaterial({ color: 0x5c6e46, roughness: 0.62, metalness: 0.48 });
  const pBox = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.64, 0.86), partsMat);
  pBox.position.set(0, 0.32, 0);
  pBox.castShadow = true;
  const pStrap = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.08, 0.90), chassisMat);
  pStrap.position.set(0, 0.44, 0);
  cargoMeshes.repair_parts.add(pBox, pStrap);

  // Portable Generator (yellow industrial frame + steel tank + exhaust pipe)
  const genMat = new THREE.MeshStandardMaterial({ color: 0xdca028, roughness: 0.45, metalness: 0.38 });
  const gBody = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.74, 0.88), genMat);
  gBody.position.set(0, 0.37, 0);
  gBody.castShadow = true;
  const gFrame = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.10, 0.96), chassisMat);
  gFrame.position.set(0, 0.76, 0);
  const gPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 8), chromeMat);
  gPipe.position.set(0.42, 0.92, -0.25);
  cargoMeshes.portable_generator.add(gBody, gFrame, gPipe);

  // Timber Bundle (stacked heavy pine logs chained in bed)
  const logMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.92, metalness: 0.02 });
  const logGeo = new THREE.CylinderGeometry(0.18, 0.20, 1.56, 9);
  logGeo.rotateX(Math.PI * 0.5);
  for (const [lx, ly] of [[-0.38, 0.19], [0, 0.19], [0.38, 0.19], [-0.19, 0.48], [0.19, 0.48]]) {
    const log = new THREE.Mesh(logGeo, logMat);
    log.position.set(lx, ly, -0.05);
    log.castShadow = true;
    cargoMeshes.timber_bundle.add(log);
  }

  for (const id of Object.keys(cargoMeshes) as CargoTypeId[]) {
    cargoMeshes[id].visible = false;
    cargoGroup.add(cargoMeshes[id]);
  }
  bodyPivot.add(cargoGroup);

  mergeStaticChildrenInGroup(bodyPivot, new Set([steeringPivot, spareWheel, lightbarGroup, cargoGroup]));

  // 4 Articulated Wheels (front pair steer inside knuckles, all 4 spin!)
  const wheelKnuckles: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];
  const wheelCoords: Array<[number, number]> = [
    [-TRACK_HALF, WHEEL_BASE_HALF],
    [TRACK_HALF, WHEEL_BASE_HALF],
    [-TRACK_HALF, -WHEEL_BASE_HALF],
    [TRACK_HALF, -WHEEL_BASE_HALF],
  ];
  for (const [wx, wz] of wheelCoords) {
    const knuckle = new THREE.Group();
    knuckle.position.set(wx, WHEEL_RADIUS, wz);
    const w = createWheel(rubberMat, hubMat);
    knuckle.add(w);
    group.add(knuckle);
    wheelKnuckles.push(knuckle);
    wheelMeshes.push(w);
  }

  // Rear tire dust/mud kickup particles
  const dustCount = 24;
  const dustGeo = new THREE.SphereGeometry(0.18, 6, 5);
  const dustMat = new THREE.MeshBasicMaterial({ color: 0x9b8c76, transparent: true, opacity: 0.32, depthWrite: false });
  const dustPuffs: Array<{ mesh: THREE.Mesh; life: number; vx: number; vy: number; vz: number }> = [];
  const dustGroup = new THREE.Group();
  for (let i = 0; i < dustCount; i++) {
    const m = new THREE.Mesh(dustGeo, dustMat.clone());
    m.visible = false;
    dustGroup.add(m);
    dustPuffs.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0 });
  }
  let dustCursor = 0;
  let dustTimer = 0;
  const rootGroup = new THREE.Group();
  rootGroup.name = 'ForestryJeepRoot';
  rootGroup.add(group, dustGroup);

  const syncLights = () => {
    headSpotL.intensity = headlightsOn ? 96 : 0;
    headSpotR.intensity = headlightsOn ? 96 : 0;
    headMat.color.setRGB(headlightsOn ? 1.85 : 0.45, headlightsOn ? 1.68 : 0.45, headlightsOn ? 1.32 : 0.42);
    const lb = getLightbarSpecs(upgrades.lightbar);
    lightbarGroup.visible = upgrades.lightbar > 0;
    if (upgrades.lightbar > 0) {
      lightbarGroup.scale.set(0.76 + upgrades.lightbar * 0.14, 1, 1);
      lbSpot.intensity = headlightsOn ? lb.intensity : 0;
      lbSpot.distance = lb.distance;
      lbSpot.angle = lb.angle;
      lbLensMat.color.setRGB(
        headlightsOn ? 2.8 : 0.55,
        headlightsOn ? 2.95 : 0.58,
        headlightsOn ? 3.2 : 0.62,
      );
    } else {
      lbSpot.intensity = 0;
    }
  };
  syncLights();

  const applyTerrainPose = (dt: number) => {
    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);
    const flY = getWorldHeight(posX + -TRACK_HALF * cosH + WHEEL_BASE_HALF * sinH, posZ - -TRACK_HALF * sinH + WHEEL_BASE_HALF * cosH);
    const frY = getWorldHeight(posX + TRACK_HALF * cosH + WHEEL_BASE_HALF * sinH, posZ - TRACK_HALF * sinH + WHEEL_BASE_HALF * cosH);
    const rlY = getWorldHeight(posX + -TRACK_HALF * cosH - WHEEL_BASE_HALF * sinH, posZ - -TRACK_HALF * sinH - WHEEL_BASE_HALF * cosH);
    const rrY = getWorldHeight(posX + TRACK_HALF * cosH - WHEEL_BASE_HALF * sinH, posZ - TRACK_HALF * sinH - WHEEL_BASE_HALF * cosH);

    const avgY = (flY + frY + rlY + rrY) * 0.25;
    const targetPitch = Math.max(-0.42, Math.min(0.42, Math.atan2(((rlY + rrY) - (flY + frY)) * 0.5, WHEEL_BASE_HALF * 2)));
    const targetRoll = Math.max(-0.38, Math.min(0.38, Math.atan2(((frY + rrY) - (flY + rlY)) * 0.5, TRACK_HALF * 2)));

    const blend = 1 - Math.exp(-10.0 * Math.max(dt, 0.016));
    posY += (avgY - posY) * blend;
    // Strict anti-subterranean clamp so the 4x4 never dips under a ridge crest
    if (posY < avgY - 0.05) posY = avgY - 0.05;
    currentPitch += (targetPitch - currentPitch) * blend;
    currentRoll += (targetRoll - currentRoll) * blend;

    group.position.set(posX, posY, posZ);
    group.rotation.set(currentPitch, heading, currentRoll, 'YXZ');
  };
  applyTerrainPose(1.0);

  const tmpVec = new THREE.Vector3();
  const tmpCabOffset = new THREE.Vector3();
  const tmpChaseBack = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const gridRes = { x: 0, z: 0, hit: false };

  return {
    group: rootGroup,
    position: group.position,
    occluders,
    getState: () => ({
      x: posX,
      y: posY,
      z: posZ,
      heading,
      speed,
      headlightsOn,
      cameraMode,
      steeringAngle: steering,
      throttleAbs: curThrottleAbs,
      fuelPercent,
      activeCargo,
    }),
    setPose(x, z, headingRad, lights) {
      posX = x;
      posZ = z;
      heading = headingRad;
      speed = 0;
      if (typeof lights === 'boolean') {
        headlightsOn = lights;
        syncLights();
      }
      posY = getWorldHeight(x, z);
      applyTerrainPose(1.0);
    },
    setActiveCargo(cargoId) {
      activeCargo = cargoId;
      for (const id of Object.keys(cargoMeshes) as CargoTypeId[]) {
        cargoMeshes[id].visible = id === cargoId;
      }
      cargoBounceY = 0;
      cargoBounceVel = 0;
    },
    setUpgradeLevels(levels) {
      upgrades = { ...levels };
      syncLights();
    },
    setCareerPhysics(phys) {
      careerPhys = { ...careerPhys, ...phys };
    },
    setFuelPercent(pct) {
      fuelPercent = Math.max(0, Math.min(100, pct));
    },
    refuel(pctDelta) {
      const prev = fuelPercent;
      fuelPercent = Math.max(0, Math.min(100, fuelPercent + pctDelta));
      return fuelPercent - prev;
    },
    toggleHeadlights() {
      headlightsOn = !headlightsOn;
      syncLights();
      return headlightsOn;
    },
    toggleCameraMode() {
      cameraMode = cameraMode === 'cab' ? 'chase' : 'cab';
      return cameraMode;
    },
    canEnter(playerPos) {
      return Math.hypot(playerPos.x - posX, playerPos.z - posZ) < 4.2 && Math.abs(playerPos.y - (posY + 1.5)) < 2.8;
    },
    getDriverExitPosition() {
      const cosH = Math.cos(heading);
      const sinH = Math.sin(heading);
      const ex = posX + 2.35 * cosH;
      const ez = posZ - 2.35 * sinH;
      return tmpVec.set(ex, getWorldHeight(ex, ez), ez);
    },
    getCabShelter() {
      return {
        minX: posX - 1.15,
        maxX: posX + 1.15,
        minY: posY + 0.5,
        maxY: posY + 2.25,
        minZ: posZ - 1.15,
        maxZ: posZ + 1.15,
      };
    },
    update(dt, elapsedTime, driving, input, colliderGrid, camera, lookYawOffset = 0, lookPitchOffset = 0) {
      const clampedDt = Math.min(dt, 0.05);
      joltCooldown = Math.max(0, joltCooldown - clampedDt);

      const torqueMult = getEngineTorqueMult(upgrades.turboEngine);
      const tireStats = getTireGripStats(upgrades.tires);
      const suspDmgMult = getSuspensionDamageMult(upgrades.suspension);
      const mass = activeCargo ? Math.max(0.85, careerPhys.cargoMass) : 1.0;
      const slipAmt = (careerPhys.mudSnowSlip / 100) * tireStats.slipResist;
      const roughAmt = (careerPhys.roadRoughness / 100) * suspDmgMult;
      const hasFuel = !careerPhys.fuelActive || fuelPercent > 0.05;

      let throttle = 0;
      let steerInput = 0;
      let braking = false;
      if (driving && input) {
        if (hasFuel) {
          if (input.forward) throttle += 1;
          if (input.backward) throttle -= 1;
        }
        if (input.left) steerInput += 1;
        if (input.right) steerInput -= 1;
        braking = input.jump; // Space = handbrake!
      }
      curThrottleAbs = Math.abs(throttle);

      if (driving) {
        // Consume real fuel only during Career mode (scaled down by Extended Fuel Tank!)
        if (careerPhys.fuelActive && Math.abs(throttle) > 0.05 && hasFuel) {
          const tankMult = getFuelCapacityMult(upgrades.fuelTank);
          const burnRate = (0.48 + Math.abs(speed) * 0.032) * (0.9 + mass * 0.15) / tankMult;
          fuelPercent = Math.max(0, fuelPercent - burnRate * clampedDt);
        }

        const hillFactor = 1.0 + Math.max(-0.45, Math.min(0.28, -currentPitch * 1.45 * (mass / torqueMult)));
        const tractionMult = Math.max(0.55, 1.0 - slipAmt * 0.42);
        const accel = (10.8 * torqueMult * tractionMult * hillFactor) / Math.pow(mass, 0.7);
        const maxFwd = MAX_FORWARD_SPEED * tireStats.speedBonus * Math.max(0.68, 1.0 - slipAmt * 0.24);

        if (braking) {
          speed *= Math.exp(-9.0 * clampedDt);
        } else if (throttle > 0) {
          speed += accel * clampedDt;
        } else if (throttle < 0) {
          speed -= (speed > 1.0 ? 15.0 : 6.8 * torqueMult) * clampedDt;
        } else {
          speed *= Math.exp(-(2.4 - slipAmt * 0.85) * clampedDt);
        }
        speed = Math.max(-MAX_REVERSE_SPEED, Math.min(maxFwd, speed));
        if (Math.abs(speed) < 0.04 && throttle === 0) speed = 0;

        const targetSteer = steerInput * 0.46;
        steering += (targetSteer - steering) * (1 - Math.exp(-(9.5 - slipAmt * 3.0) * clampedDt));

        // Speed-sensitive turning (turns smoothly both forward & reverse)
        const speedFactor = Math.min(1, Math.abs(speed) / 3.8);
        const turnSign = speed >= 0 ? 1 : -1;
        heading += steering * (2.15 - slipAmt * 0.35) * speedFactor * turnSign * clampedDt;

        const nextX = posX + Math.sin(heading) * speed * clampedDt;
        const nextZ = posZ + Math.cos(heading) * speed * clampedDt;

        // Smooth sliding collision against trees, boulders, buildings & tower piers
        colliderGrid.resolveCircle(nextX, nextZ, DRIVE_RADIUS, false, gridRes);
        if (gridRes.hit) {
          const hitSpeed = Math.abs(speed);
          speed *= 0.35;
          suspVel -= 0.45 + hitSpeed * 0.06;
          cargoBounceVel += Math.min(2.4, hitSpeed * 0.22);
          if (activeCargo && hitSpeed > 3.5 && joltCooldown <= 0) {
            joltCooldown = 0.65;
            careerPhys.onJolt?.(Math.min(1.0, (hitSpeed / 14) * suspDmgMult));
          }
        }

        // Prevent driving straight into deep lake/ocean water or sheer cliff walls
        const nextH = getWorldHeight(gridRes.x, gridRes.z);
        const prevH = getWorldHeight(posX, posZ);
        const steepCliff = nextH > prevH + 0.05 && getWorldNormal(gridRes.x, gridRes.z).y < 0.57;
        if (nextH < WATER_LEVEL + 0.08) {
          speed *= -0.25;
        } else if (steepCliff) {
          speed *= 0.2;
          suspVel -= 0.35;
        } else {
          posX = gridRes.x;
          posZ = gridRes.z;
        }

        // Rough-road bump jolts while moving fast over corrugated trails
        if (activeCargo && roughAmt > 0.12 && Math.abs(speed) > 7.5 && joltCooldown <= 0) {
          const wave = Math.sin(elapsedTime * 11.7) * Math.sin(elapsedTime * 4.3);
          if (wave > 0.86 - roughAmt * 0.14) {
            joltCooldown = 1.25;
            suspVel -= 0.55 * roughAmt;
            cargoBounceVel += 1.45 * roughAmt;
            careerPhys.onJolt?.(Math.min(0.65, roughAmt * 0.62));
          }
        }

        // Keep inside explored valley bounds
        const dist = Math.hypot(posX - TOWER_POS.x, posZ - TOWER_POS.z);
        if (dist > EXPLORE_BOUNDARY) {
          const s = EXPLORE_BOUNDARY / dist;
          posX = TOWER_POS.x + (posX - TOWER_POS.x) * s;
          posZ = TOWER_POS.z + (posZ - TOWER_POS.z) * s;
          speed *= 0.4;
        }

        // Update dynamic jeep collider OFF while driving
        colliderGrid.setVehicleCircle(posX, posZ, 0);
      } else {
        speed *= Math.exp(-5.0 * clampedDt);
        steering *= Math.exp(-8.0 * clampedDt);
        // Solid parked collider so player walks around Jeep cleanly
        colliderGrid.setVehicleCircle(posX, posZ, DRIVE_RADIUS);
      }

      // Spin wheels & steer front knuckles + steering wheel
      wheelSpin += (speed / WHEEL_RADIUS) * clampedDt;
      for (let i = 0; i < 4; i++) {
        wheelMeshes[i].rotation.x = wheelSpin;
        if (i < 2) wheelKnuckles[i].rotation.y = steering;
      }
      steeringPivot.rotation.z = -steering * 2.2;

      // Damped suspension bounce + physical cargo bounce in pickup bed!
      suspVel += (-85 * suspBounce - 12 * suspVel) * clampedDt;
      if (Math.abs(speed) > 1.0) {
        suspVel += Math.sin(elapsedTime * 14.0) * Math.min(1, Math.abs(speed) / 14) * (0.22 + roughAmt * 0.42) * clampedDt;
      }
      suspBounce += suspVel * clampedDt;
      bodyPivot.position.y = suspBounce;

      cargoBounceVel += (-140 * cargoBounceY - 14 * cargoBounceVel) * clampedDt;
      cargoBounceY = Math.max(0, cargoBounceY + cargoBounceVel * clampedDt);
      cargoGroup.position.y = 0.88 + cargoBounceY * 0.14;
      cargoGroup.rotation.z = suspBounce * 0.18;

      const isBrakingVisual = braking || (throttle < 0 && speed >= 0);
      brakeMat.color.setRGB(isBrakingVisual ? 2.6 : 0.45, isBrakingVisual ? 0.14 : 0.05, 0.04);
      const bp = 0.65 + 0.55 * Math.max(0, Math.sin(elapsedTime * 4.5));
      beaconMat.color.setRGB(1.8 * bp, 0.92 * bp, 0.12 * bp);

      applyTerrainPose(clampedDt);

      // Spawn rear tire dust/mud kickup particles when rolling
      if (Math.abs(speed) > 1.8) {
        dustTimer -= clampedDt;
        if (dustTimer <= 0) {
          dustTimer = 0.065;
          const p = dustPuffs[dustCursor++ % dustPuffs.length];
          const side = dustCursor % 2 === 0 ? -TRACK_HALF : TRACK_HALF;
          const cosH = Math.cos(heading);
          const sinH = Math.sin(heading);
          p.mesh.position.set(
            posX + side * cosH - WHEEL_BASE_HALF * sinH,
            posY + 0.26,
            posZ - side * sinH - WHEEL_BASE_HALF * cosH,
          );
          p.mesh.scale.setScalar(0.65);
          p.mesh.visible = true;
          p.life = 0.72;
          p.vx = (Math.random() - 0.5) * 0.8;
          p.vy = 0.9 + Math.random() * 0.6;
          p.vz = (Math.random() - 0.5) * 0.8;
        }
      }
      for (const p of dustPuffs) {
        if (p.life > 0) {
          p.life -= clampedDt;
          p.mesh.position.x += p.vx * clampedDt;
          p.mesh.position.y += p.vy * clampedDt;
          p.mesh.position.z += p.vz * clampedDt;
          p.mesh.scale.addScalar(clampedDt * 1.4);
          (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (p.life / 0.72) * 0.28);
          if (p.life <= 0) p.mesh.visible = false;
        }
      }

      // Position camera in 1st-person cab or 3rd-person chase view while driving
      if (driving) {
        group.updateMatrixWorld();
        if (cameraMode === 'cab') {
          tmpCabOffset.set(0.46, 1.66 + suspBounce * 0.4, 0.04);
          tmpCabOffset.applyMatrix4(group.matrixWorld);
          camera.position.copy(tmpCabOffset);
          camera.rotation.order = 'YXZ';
          camera.rotation.set(
            currentPitch + lookPitchOffset,
            heading + Math.PI + lookYawOffset,
            0,
            'YXZ',
          );
        } else {
          tmpChaseBack.set(0, 3.35, -7.2);
          tmpChaseBack.applyAxisAngle(yAxis, heading + lookYawOffset);
          const cx = posX + tmpChaseBack.x;
          const cz = posZ + tmpChaseBack.z;
          const cy = Math.max(getWorldHeight(cx, cz) + 1.4, posY + tmpChaseBack.y);
          camera.position.lerp(tmpVec.set(cx, cy, cz), 1 - Math.exp(-8.5 * clampedDt));
          camera.lookAt(posX, posY + 1.45, posZ);
        }
      }
    },
    dispose() {
      rootGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
