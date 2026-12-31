import * as THREE from 'three';
import { LANDMARKS, TOWER_POS, WATER_LEVEL } from '../world/constants';
import type { BeaconMode } from '../world/landmarks';
import { getTerrainHeight } from '../world/terrain';

export type EventCategory = 'hazard' | 'anomaly' | 'false_alarm';
export type ThermalKind = 'hot' | 'cold' | 'neutral';

export interface AnomalyWorldHooks {
  setCabinVisible: (visible: boolean) => void;
  setCabinWindowRed: (red: boolean) => void;
  setBeaconMode: (mode: BeaconMode) => void;
  setBloodMoon: (amount: number) => void;
  tripBreaker: (surgeGreen: boolean) => void;
  setSurgeGreen: (active: boolean) => void;
}

export interface EventContext {
  group: THREE.Group;
  hooks: AnomalyWorldHooks;
  cameraPos: THREE.Vector3;
  cameraDir: THREE.Vector3;
  searchlightOn: boolean;
  beamOrigin: THREE.Vector3;
  beamDir: THREE.Vector3;
  thermalAmount: number;
  elapsedTime: number;
  onStalkerReachedTower: () => void;
}

export interface AnomalyEventDef {
  id: string;
  name: string;
  reportLabel: string;
  category: EventCategory;
  sector: string;
  minShift: number;
  thermalKind: ThermalKind;
  durationSec: number;
  spawn: (ctx: EventContext, state: ActiveEventState) => void;
  update: (dt: number, ctx: EventContext, state: ActiveEventState) => void;
  clear: (ctx: EventContext, state: ActiveEventState) => void;
}

export interface ActiveEventState {
  def: AnomalyEventDef;
  object: THREE.Group;
  age: number;
  escalation: number; // 0..1 toward fail
  stage: number; // Used by stalking_figure
  timer: number;
  scared: boolean;
  thermalMeshes: Array<{ mesh: THREE.Mesh; baseColor: THREE.Color; baseEmissive: number }>;
  data: Record<string, number | boolean | THREE.Vector3>;
}

export interface ReportResult {
  matched: boolean;
  kind: 'correct' | 'false_alarm' | 'wrong';
  message: string;
  batteryBonus: number;
}

export interface AnomalyHudSummary {
  correct: number;
  missed: number;
  falseAlarms: number;
  trust: number; // 0..3
  maxTrust: number;
  activeCount: number;
  activeHazardCount: number;
  activeAnomalyCount: number;
  activeIds: string[];
  stalkerStage: number;
}

function tagThermal(
  mesh: THREE.Mesh,
  kind: ThermalKind,
  state: ActiveEventState,
  baseEmissive = 1.0,
): void {
  mesh.userData.thermalKind = kind;
  const mat = mesh.material;
  if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshStandardMaterial) {
    state.thermalMeshes.push({
      mesh,
      baseColor: mat.color.clone(),
      baseEmissive,
    });
  }
}

function isPointInBeam(point: THREE.Vector3, ctx: EventContext, maxDist = 420, cosThresh = 0.94): boolean {
  if (!ctx.searchlightOn) return false;
  const toP = new THREE.Vector3().subVectors(point, ctx.beamOrigin);
  const d = toP.length();
  if (d > maxDist || d < 1) return false;
  toP.divideScalar(d);
  return toP.dot(ctx.beamDir) > cosThresh;
}

function isLookingAtPoint(point: THREE.Vector3, ctx: EventContext, cosThresh = 0.80): boolean {
  const toP = new THREE.Vector3().subVectors(point, ctx.cameraPos).normalize();
  return toP.dot(ctx.cameraDir) > cosThresh;
}

function makeSmokePuff(radius: number, opacity: number, color = 0x777c80): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Full Modular 20-Event Registry (6 Real Hazards, 10 Creepy Anomalies, 4 False Alarms).
 */
export const EVENT_REGISTRY: AnomalyEventDef[] = [
  // ===========================================================================
  // 6 REAL HAZARDS (thermalKind: 'hot')
  // ===========================================================================
  {
    id: 'campfire_smoke',
    name: 'Campfire & Smoke Plume',
    reportLabel: 'Unattended Campfire',
    category: 'hazard',
    sector: 'A3',
    minShift: 0,
    thermalKind: 'hot',
    durationSec: 120,
    spawn(_ctx, state) {
      const x = -28;
      const z = -318;
      const y = getTerrainHeight(x, z);
      state.object.position.set(x, y, z);

      const embers = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 3.8, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.95, 0.18) }),
      );
      embers.position.y = 1.6;
      tagThermal(embers, 'hot', state, 2.2);
      state.object.add(embers);

      const glow = new THREE.PointLight(0xff6b21, 22, 60, 1.4);
      glow.position.y = 3.2;
      state.object.add(glow);

      for (let i = 0; i < 10; i++) {
        const puff = makeSmokePuff(2.8 + i * 0.72, 0.46 - i * 0.032, 0x8f959c);
        puff.position.set((i % 2 - 0.5) * 2.2, 4 + i * 4.1, (i % 3 - 1) * 1.4);
        puff.userData.puffIdx = i;
        state.object.add(puff);
      }

      // Rising glowing campfire ember sparks
      const sparkGeo = new THREE.SphereGeometry(0.28, 6, 6);
      for (let i = 0; i < 10; i++) {
        const spark = new THREE.Mesh(
          sparkGeo.clone(),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.35, 0.35) }),
        );
        spark.userData.emberIdx = i;
        state.object.add(spark);
      }
      sparkGeo.dispose();
    },
    update(dt, _ctx, state) {
      const scale = 1 + state.escalation * 1.25;
      state.object.children.forEach((child, idx) => {
        if (idx === 0 && child instanceof THREE.Mesh) {
          child.scale.set(scale, scale * (0.9 + Math.sin(state.age * 11.0) * 0.22), scale);
        } else if (child instanceof THREE.PointLight) {
          child.intensity = (18 + Math.sin(state.age * 9.0) * 6) * scale;
        } else if (child instanceof THREE.Mesh && child.userData.puffIdx !== undefined) {
          const i = child.userData.puffIdx as number;
          const rise = ((state.age * 5.2 + i * 4.2) % 42);
          child.position.y = 3.5 + rise;
          child.position.x = Math.sin(rise * 0.14 + state.age) * (1.8 + rise * 0.07);
          const s = (0.72 + rise * 0.048) * (0.85 + state.escalation * 0.45);
          child.scale.setScalar(s);
          (child.material as THREE.MeshBasicMaterial).opacity = Math.max(0.05, 0.44 * (1 - rise / 42));
        } else if (child instanceof THREE.Mesh && child.userData.emberIdx !== undefined) {
          const i = child.userData.emberIdx as number;
          const rise = (state.age * 8.5 + i * 2.1) % 21;
          const swirl = state.age * 2.4 + i * 1.7;
          child.position.set(Math.sin(swirl) * (1.2 + rise * 0.16), 2.2 + rise, Math.cos(swirl * 0.9) * (1.2 + rise * 0.14));
          child.scale.setScalar(Math.max(0.15, 1.0 - rise / 21));
        }
      });
      void dt;
    },
    clear() {},
  },
  {
    id: 'distress_flare',
    name: 'Red Distress Flare',
    reportLabel: 'Distress Flare',
    category: 'hazard',
    sector: 'C2',
    minShift: 0,
    thermalKind: 'hot',
    durationSec: 110,
    spawn(_ctx, state) {
      const x = -54;
      const z = 196;
      const y = getTerrainHeight(x, z);
      state.object.position.set(x, y, z);

      const core = new THREE.Mesh(
        new THREE.SphereGeometry(2.2, 14, 12),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.36, 0.16) }),
      );
      core.position.y = 38;
      tagThermal(core, 'hot', state, 3.0);
      state.object.add(core);

      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(7.2, 12, 10),
        new THREE.MeshBasicMaterial({
          color: 0xff3b22,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halo.position.y = 38;
      state.object.add(halo);

      const light = new THREE.PointLight(0xff3018, 32, 95, 1.3);
      light.position.y = 38;
      state.object.add(light);

      for (let i = 0; i < 8; i++) {
        const puff = makeSmokePuff(1.9 + i * 0.48, 0.36, 0xd89288);
        puff.position.set(0, 38 + i * 3.8, 0);
        puff.userData.puffIdx = i;
        state.object.add(puff);
      }
    },
    update(_dt, _ctx, state) {
      const hangY = 44 - Math.min(24, state.age * 0.25) + Math.sin(state.age * 2.1) * 1.4;
      const swayX = Math.sin(state.age * 1.1) * 3.8;
      state.object.children.forEach((child, idx) => {
        if (idx < 3) {
          child.position.set(swayX, hangY, 0);
          if (idx === 1) {
            const p = 0.85 + Math.sin(state.age * 14.0) * 0.25;
            child.scale.setScalar(p);
          }
        } else if (child instanceof THREE.Mesh && child.userData.puffIdx !== undefined) {
          const i = child.userData.puffIdx as number;
          child.position.set(swayX + Math.sin(state.age * 1.2 + i) * (1.2 + i * 0.45), hangY + i * 3.6, 0);
        }
      });
    },
    clear() {},
  },
  {
    id: 'brush_fire',
    name: 'East Ridge Brush Fire',
    reportLabel: 'Active Brush Fire',
    category: 'hazard',
    sector: 'B4',
    minShift: 1,
    thermalKind: 'hot',
    durationSec: 115,
    spawn(_ctx, state) {
      const x = 312;
      const z = -118;
      const y = getTerrainHeight(x, z);
      state.object.position.set(x, y, z);

      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const r = i === 0 ? 0 : 4.5 + (i % 2) * 2.8;
        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(3.4 + (i % 2) * 1.4, 9.5 + (i % 3) * 3.0, 7),
          new THREE.MeshBasicMaterial({
            color: i % 2 === 0 ? new THREE.Color(2.6, 0.85, 0.14) : new THREE.Color(2.8, 1.55, 0.26),
          }),
        );
        flame.position.set(Math.cos(ang) * r, 4.2, Math.sin(ang) * r);
        flame.userData.flameIdx = i;
        tagThermal(flame, 'hot', state, 2.5);
        state.object.add(flame);
      }

      const fireLight = new THREE.PointLight(0xff6b1c, 42, 120, 1.3);
      fireLight.position.y = 8;
      state.object.add(fireLight);

      for (let i = 0; i < 7; i++) {
        const smoke = makeSmokePuff(5.5 + i * 1.25, 0.40, 0x5c5b5e);
        smoke.position.set((i - 2) * 2.0, 14 + i * 7, 0);
        smoke.userData.smokeIdx = i;
        state.object.add(smoke);
      }

      const sparkGeo = new THREE.SphereGeometry(0.55, 6, 6);
      for (let i = 0; i < 12; i++) {
        const ember = new THREE.Mesh(
          sparkGeo.clone(),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.35, 0.3) }),
        );
        ember.userData.brushEmberIdx = i;
        state.object.add(ember);
      }
      sparkGeo.dispose();
    },
    update(_dt, _ctx, state) {
      const grow = 1.0 + state.escalation * 1.45;
      state.object.children.forEach((child) => {
        if (child.userData.flameIdx !== undefined) {
          const i = child.userData.flameIdx as number;
          child.scale.set(grow, grow * (0.85 + Math.sin(state.age * 10 + i * 1.7) * 0.3), grow);
        } else if (child instanceof THREE.PointLight) {
          child.intensity = (36 + Math.sin(state.age * 8.5) * 12) * grow;
        } else if (child.userData.smokeIdx !== undefined) {
          const i = child.userData.smokeIdx as number;
          const rise = (state.age * 6.5 + i * 8) % 56;
          child.position.y = 11 + rise;
          child.position.x = Math.sin(state.age * 0.8 + i) * 6;
        } else if (child.userData.brushEmberIdx !== undefined) {
          const i = child.userData.brushEmberIdx as number;
          const rise = (state.age * 12 + i * 4.5) % 44;
          child.position.set(
            Math.sin(state.age * 1.6 + i * 2.1) * (5 + rise * 0.25),
            6 + rise,
            Math.cos(state.age * 1.3 + i * 1.8) * (5 + rise * 0.22),
          );
        }
      });
    },
    clear() {},
  },
  {
    id: 'road_headlights',
    name: 'Stalled Vehicle Headlights',
    reportLabel: 'Vehicle Past Gate',
    category: 'hazard',
    sector: 'D2',
    minShift: 1,
    thermalKind: 'hot',
    durationSec: 125,
    spawn(_ctx, state) {
      const x = -28;
      const z = 315;
      const y = getTerrainHeight(x, z);
      state.object.position.set(x, y, z);

      // Dark vehicle silhouette + bright twin warm headlights
      const car = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.2, 6.4),
        new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.65 }),
      );
      car.position.y = 1.2;
      state.object.add(car);

      for (const lx of [-1.05, 1.05]) {
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.62, 10, 8),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.5, 1.7) }),
        );
        bulb.position.set(lx, 1.4, -3.25);
        tagThermal(bulb, 'hot', state, 2.8);
        state.object.add(bulb);

        const beam = new THREE.Mesh(
          new THREE.ConeGeometry(4.6, 26, 12, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xffeeb0,
            transparent: true,
            opacity: 0.22,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        beam.rotation.x = Math.PI / 2;
        beam.position.set(lx, 1.35, -16);
        state.object.add(beam);
      }

      const light = new THREE.PointLight(0xffebb0, 26, 65, 1.4);
      light.position.set(0, 2.0, -5);
      state.object.add(light);
    },
    update(_dt, _ctx, state) {
      // Subtle idle hazard flicker
      const blink = Math.sin(state.age * 3.8) > 0.35;
      state.object.children.forEach((c) => {
        if (c instanceof THREE.PointLight) c.intensity = blink ? 32 : 18;
      });
    },
    clear() {},
  },
  {
    id: 'beacon_fault',
    name: 'Radio Tower Beacon Fault',
    reportLabel: 'Beacon Malfunction',
    category: 'hazard',
    sector: 'B4',
    minShift: 1,
    thermalKind: 'hot',
    durationSec: 120,
    spawn(ctx) {
      ctx.hooks.setBeaconMode('fault');
    },
    update() {},
    clear(ctx) {
      ctx.hooks.setBeaconMode('normal');
    },
  },
  {
    id: 'lake_boat_light',
    name: 'Drifting Boat Lantern',
    reportLabel: 'Unauthorized Boat',
    category: 'hazard',
    sector: 'B3',
    minShift: 1,
    thermalKind: 'hot',
    durationSec: 130,
    spawn(_ctx, state) {
      state.object.position.set(-24, WATER_LEVEL + 0.25, -164);
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 1.0, 6.2),
        new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.9 }),
      );
      hull.position.y = 0.35;
      state.object.add(hull);

      const lantern = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 12, 10),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.75, 0.52) }),
      );
      lantern.position.set(0, 2.2, -1.8);
      tagThermal(lantern, 'hot', state, 2.6);
      state.object.add(lantern);

      const light = new THREE.PointLight(0xffb84a, 24, 52, 1.4);
      light.position.set(0, 2.6, -1.8);
      state.object.add(light);
    },
    update(_dt, _ctx, state) {
      state.object.position.x = -24 + Math.sin(state.age * 0.09) * 32;
      state.object.position.z = -164 + Math.cos(state.age * 0.07) * 16;
      state.object.position.y = WATER_LEVEL + 0.25 + Math.sin(state.age * 2.1) * 0.14;
      state.object.rotation.y = Math.cos(state.age * 0.09) * 0.4 + Math.PI * 0.5;
    },
    clear() {},
  },

  // ===========================================================================
  // 10 CREEPY ANOMALIES (thermalKind: 'cold')
  // ===========================================================================
  {
    id: 'red_cabin_window',
    name: 'Crimson Cabin Windows',
    reportLabel: 'Red Cabin Glow',
    category: 'anomaly',
    sector: 'A3',
    minShift: 0,
    thermalKind: 'cold',
    durationSec: 120,
    spawn(ctx) {
      ctx.hooks.setCabinWindowRed(true);
    },
    update() {},
    clear(ctx) {
      ctx.hooks.setCabinWindowRed(false);
    },
  },
  {
    id: 'extra_shore_pine',
    name: 'Impossible Lake Pine',
    reportLabel: 'Extra Shoreline Pine',
    category: 'anomaly',
    sector: 'B2',
    minShift: 1,
    thermalKind: 'cold',
    durationSec: 130,
    spawn(_ctx, state) {
      // Unnaturally tall black monolith-pine standing right in shallow lake water
      state.object.position.set(-72, WATER_LEVEL - 0.5, -148);
      const darkMat = new THREE.MeshBasicMaterial({ color: 0x05090d });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 34, 7), darkMat);
      trunk.position.y = 17;
      tagThermal(trunk, 'cold', state, 0);
      state.object.add(trunk);

      for (let i = 0; i < 6; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(5.6 - i * 0.72, 7.2, 7), darkMat);
        cone.position.y = 9 + i * 4.4;
        tagThermal(cone, 'cold', state, 0);
        state.object.add(cone);
      }
    },
    update(_dt, _ctx, state) {
      state.object.rotation.z = Math.sin(state.age * 0.45) * 0.02;
    },
    clear() {},
  },
  {
    id: 'sos_tower_light',
    name: 'SOS Morse Beacon',
    reportLabel: 'SOS Tower Signal',
    category: 'anomaly',
    sector: 'B4',
    minShift: 1,
    thermalKind: 'cold',
    durationSec: 120,
    spawn(ctx) {
      ctx.hooks.setBeaconMode('sos');
    },
    update() {},
    clear(ctx) {
      ctx.hooks.setBeaconMode('normal');
    },
  },
  {
    id: 'submerged_lake_lights',
    name: 'Submerged Lake Lights',
    reportLabel: 'Underwater Lights',
    category: 'anomaly',
    sector: 'B3',
    minShift: 1,
    thermalKind: 'cold',
    durationSec: 125,
    spawn(_ctx, state) {
      state.object.position.set(14, WATER_LEVEL - 0.65, -172);
      const offsets: Array<[number, number]> = [
        [0, -14],
        [-15, 11],
        [15, 11],
      ];
      for (const [ox, oz] of offsets) {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(2.6, 14, 12),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(0.38, 2.15, 2.45),
            transparent: true,
            opacity: 0.88,
          }),
        );
        orb.position.set(ox, 0, oz);
        tagThermal(orb, 'cold', state, 1.5);
        state.object.add(orb);

        const halo = new THREE.Mesh(
          new THREE.CircleGeometry(7.2, 20),
          new THREE.MeshBasicMaterial({
            color: 0x2cd8ff,
            transparent: true,
            opacity: 0.32,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.set(ox, 0.82, oz);
        state.object.add(halo);
      }
    },
    update(_dt, _ctx, state) {
      state.object.rotation.y = state.age * 0.22;
      const pulse = 0.72 + Math.sin(state.age * 3.0) * 0.28;
      state.object.children.forEach((child, i) => {
        if (i % 2 === 1 && child instanceof THREE.Mesh) {
          (child.material as THREE.MeshBasicMaterial).opacity = 0.18 + pulse * 0.28;
        }
      });
    },
    clear() {},
  },
  {
    id: 'doppelganger_tower',
    name: 'Doppelganger Lookout Tower',
    reportLabel: 'Phantom Lookout Tower',
    category: 'anomaly',
    sector: 'A4',
    minShift: 2,
    thermalKind: 'cold',
    durationSec: 130,
    spawn(_ctx, state) {
      const x = 310;
      const z = -345;
      const y = getTerrainHeight(x, z);
      state.object.position.set(x, y, z);

      const dark = new THREE.MeshBasicMaterial({ color: 0x0b1118 });
      for (const sx of [-3.6, 3.6]) {
        for (const sz of [-3.6, 3.6]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 22, 0.6), dark);
          leg.position.set(sx, 11, sz);
          state.object.add(leg);
        }
      }
      const deck = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.9, 10.5), dark);
      deck.position.y = 22;
      state.object.add(deck);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.2, 6.8), dark);
      cabin.position.y = 24.5;
      state.object.add(cabin);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 3.6, 4), dark);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 28.4;
      state.object.add(roof);

      const eerieWin = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 1.5, 7.0),
        new THREE.MeshBasicMaterial({ color: 0x8ef5c6 }),
      );
      eerieWin.position.y = 24.8;
      tagThermal(eerieWin, 'cold', state, 1.2);
      state.object.add(eerieWin);
    },
    update(_dt, _ctx, state) {
      const flicker = Math.sin(state.age * 4.2) > -0.6;
      const last = state.object.children[state.object.children.length - 1];
      if (last) last.visible = flicker;
    },
    clear() {},
  },
  {
    id: 'stalking_figure',
    name: 'Stalking Ridge Figure',
    reportLabel: 'Unidentified Figure',
    category: 'anomaly',
    sector: 'C1',
    minShift: 2,
    thermalKind: 'cold',
    durationSec: 220,
    spawn(_ctx, state) {
      // 4 stages approaching tower from West ridge clearing
      state.stage = 0;
      state.timer = 0;
      const stages: Array<[number, number]> = [
        [-225, 22],
        [-145, 16],
        [-78, 12],
        [-26, 6],
      ];
      const [sx, sz] = stages[0];
      state.object.position.set(sx, getTerrainHeight(sx, sz), sz);

      const voidMat = new THREE.MeshBasicMaterial({ color: 0x05070a });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.05, 5.2, 8), voidMat);
      body.position.y = 2.6;
      tagThermal(body, 'cold', state, 0);
      state.object.add(body);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 8), voidMat);
      head.position.y = 5.8;
      tagThermal(head, 'cold', state, 0);
      state.object.add(head);

      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xd8f6ff });
      for (const ez of [-0.22, 0.22]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), eyeMat);
        eye.position.set(0.62, 5.9, ez);
        state.object.add(eye);
      }
      state.data.pauseTimer = 0;
    },
    update(dt, ctx, state) {
      const stages: Array<[number, number]> = [
        [-225, 22],
        [-145, 16],
        [-78, 12],
        [-26, 6],
      ];
      const figCenter = state.object.position.clone().add(new THREE.Vector3(0, 3.2, 0));

      // Searchlight reaction: shining F on the figure pauses advancement & triggers subtle recoil!
      if (isPointInBeam(figCenter, ctx, 320, 0.94)) {
        state.data.pauseTimer = 4.0;
        state.object.rotation.z = Math.sin(state.age * 28.0) * 0.08;
        state.timer = Math.max(0, state.timer - dt * 1.5);
        return;
      }
      state.object.rotation.z = 0;

      const pause = state.data.pauseTimer as number;
      if (pause > 0) {
        state.data.pauseTimer = pause - dt;
        return;
      }

      if (!isLookingAtPoint(figCenter, ctx, 0.72)) {
        state.timer += dt;
        if (state.timer > 6.5) {
          state.timer = 0;
          state.stage += 1;
          if (state.stage >= stages.length) {
            ctx.onStalkerReachedTower();
            return;
          }
          const [nx, nz] = stages[state.stage];
          state.object.position.set(nx, getTerrainHeight(nx, nz), nz);
          state.object.lookAt(TOWER_POS.x, state.object.position.y, TOWER_POS.z);
        }
      } else {
        state.timer = Math.max(0, state.timer - dt * 0.6);
      }
    },
    clear() {},
  },
  {
    id: 'oversized_blood_moon',
    name: 'Oversized Blood Moon',
    reportLabel: 'Blood Moon Anomaly',
    category: 'anomaly',
    sector: 'A3',
    minShift: 1,
    thermalKind: 'cold',
    durationSec: 150,
    spawn(ctx, state) {
      state.data.progress = 0;
      ctx.hooks.setBloodMoon(0.15);
    },
    update(dt, ctx, state) {
      const p = Math.min(1, (state.data.progress as number) + dt * 0.14);
      state.data.progress = p;
      ctx.hooks.setBloodMoon(p);
    },
    clear(ctx) {
      ctx.hooks.setBloodMoon(0);
    },
  },
  {
    id: 'cliff_light_ring',
    name: 'Hovering Cliff Light Ring',
    reportLabel: 'Aerial Light Ring',
    category: 'anomaly',
    sector: 'C1',
    minShift: 2,
    thermalKind: 'cold',
    durationSec: 130,
    spawn(_ctx, state) {
      const x = LANDMARKS.cliffOverhang.x;
      const z = LANDMARKS.cliffOverhang.z;
      const y = getTerrainHeight(x, z) + 64;
      state.object.position.set(x, y, z);

      const orbCount = 8;
      for (let i = 0; i < orbCount; i++) {
        const a = (i / orbCount) * Math.PI * 2;
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(2.1, 10, 8),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 2.25, 2.55) }),
        );
        orb.position.set(Math.cos(a) * 28, 0, Math.sin(a) * 28);
        tagThermal(orb, 'cold', state, 1.8);
        state.object.add(orb);
      }
    },
    update(_dt, _ctx, state) {
      state.object.rotation.y = state.age * 0.65;
      state.object.position.y =
        getTerrainHeight(LANDMARKS.cliffOverhang.x, LANDMARKS.cliffOverhang.z) +
        64 +
        Math.sin(state.age * 1.4) * 3.5;
    },
    clear() {},
  },
  {
    id: 'missing_cabin',
    name: 'Missing North Cabin',
    reportLabel: 'Missing Structure',
    category: 'anomaly',
    sector: 'A3',
    minShift: 2,
    thermalKind: 'cold',
    durationSec: 135,
    spawn(ctx) {
      ctx.hooks.setCabinVisible(false);
    },
    update() {},
    clear(ctx) {
      ctx.hooks.setCabinVisible(true);
    },
  },
  {
    id: 'power_surge',
    name: 'Lookout Power Surge',
    reportLabel: 'Electrical Surge',
    category: 'anomaly',
    sector: 'B3',
    minShift: 2,
    thermalKind: 'cold',
    durationSec: 110,
    spawn(ctx) {
      ctx.hooks.setSurgeGreen(true);
      ctx.hooks.tripBreaker(true);
    },
    update() {},
    clear(ctx) {
      ctx.hooks.setSurgeGreen(false);
    },
  },

  // ===========================================================================
  // 4 FALSE ALARMS (thermalKind: 'neutral' — reporting wastes Dispatch Trust!)
  // ===========================================================================
  {
    id: 'deer_glint',
    name: 'Deer Eye Glints',
    reportLabel: 'Animal Eyes',
    category: 'false_alarm',
    sector: 'C3',
    minShift: 0,
    thermalKind: 'neutral',
    durationSec: 45,
    spawn(_ctx, state) {
      const x = 62;
      const z = 92;
      state.object.position.set(x, getTerrainHeight(x, z) + 1.9, z);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe6ffd4 });
      for (const ex of [-0.26, 0.26]) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), eyeMat);
        dot.position.set(ex, 0, 0);
        state.object.add(dot);
      }
    },
    update(dt, ctx, state) {
      if (!state.scared && isPointInBeam(state.object.position, ctx, 200, 0.92)) {
        state.scared = true;
      }
      if (state.scared) {
        state.object.position.x += dt * 18;
        state.object.position.z += dt * 9;
        state.object.position.y = getTerrainHeight(state.object.position.x, state.object.position.z) + 1.9;
        if (state.object.position.x > 130) {
          state.age = state.def.durationSec + 1; // Despawn naturally
        }
      }
    },
    clear() {},
  },
  {
    id: 'mist_bank',
    name: 'Harmless Meadow Mist',
    reportLabel: 'Low Mist Bank',
    category: 'false_alarm',
    sector: 'B2',
    minShift: 0,
    thermalKind: 'neutral',
    durationSec: 42,
    spawn(_ctx, state) {
      const x = -112;
      const z = -98;
      state.object.position.set(x, getTerrainHeight(x, z) + 4.5, z);
      for (let i = 0; i < 6; i++) {
        const m = makeSmokePuff(10 + (i % 3) * 4, 0.16, 0xcad6df);
        m.scale.set(1.8, 0.45, 1.4);
        m.position.set((i - 2.5) * 9, (i % 2) * 1.5, (i % 3 - 1) * 5);
        state.object.add(m);
      }
    },
    update(dt, _ctx, state) {
      state.object.position.x += dt * 2.2;
    },
    clear() {},
  },
  {
    id: 'meteor_streak',
    name: 'Brief Meteor Streak',
    reportLabel: 'Shooting Star',
    category: 'false_alarm',
    sector: 'A2',
    minShift: 1,
    thermalKind: 'neutral',
    durationSec: 12,
    spawn(_ctx, state) {
      state.object.position.set(-180, 260, -480);
      const streak = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 2.2, 58, 6),
        new THREE.MeshBasicMaterial({ color: 0xe6f2ff, transparent: true, opacity: 0.9 }),
      );
      streak.rotation.z = -1.1;
      state.object.add(streak);
    },
    update(dt, _ctx, state) {
      state.object.position.x += dt * 110;
      state.object.position.y -= dt * 42;
    },
    clear() {},
  },
  {
    id: 'owl_sweep',
    name: 'Gliding Owl Silhouette',
    reportLabel: 'Night Owl',
    category: 'false_alarm',
    sector: 'C2',
    minShift: 1,
    thermalKind: 'neutral',
    durationSec: 28,
    spawn(_ctx, state) {
      state.object.position.set(-90, 56, 75);
      const dark = new THREE.MeshBasicMaterial({ color: 0x0b0e12 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.4, 1.2), dark);
      state.object.add(body);
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.8), dark);
        wing.position.set(s * 1.4, 0, 0);
        wing.userData.wingSign = s;
        state.object.add(wing);
      }
    },
    update(dt, _ctx, state) {
      state.object.position.x += dt * 12.5;
      state.object.position.z += Math.sin(state.age * 0.6) * dt * 4.0;
      state.object.children.forEach((c) => {
        if (c.userData.wingSign) {
          c.rotation.z = (c.userData.wingSign as number) * Math.sin(state.age * 5.2) * 0.42;
        }
      });
    },
    clear() {},
  },
];

export const REPORT_DETAIL_OPTIONS: Record<'hazard' | 'anomaly', Array<{ id: string; label: string }>> = {
  hazard: [
    { id: 'campfire_smoke', label: 'Unattended Campfire / Smoke' },
    { id: 'distress_flare', label: 'Red Distress Flare' },
    { id: 'brush_fire', label: 'Active Brush Fire' },
    { id: 'road_headlights', label: 'Vehicle Past Gate' },
    { id: 'beacon_fault', label: 'Tower Beacon Fault' },
    { id: 'lake_boat_light', label: 'Drifting Boat Lantern' },
  ],
  anomaly: [
    { id: 'red_cabin_window', label: 'Red Cabin Glow' },
    { id: 'extra_shore_pine', label: 'Impossible Shoreline Pine' },
    { id: 'sos_tower_light', label: 'SOS Tower Signal' },
    { id: 'submerged_lake_lights', label: 'Submerged Lake Lights' },
    { id: 'doppelganger_tower', label: 'Phantom Lookout Tower' },
    { id: 'stalking_figure', label: 'Stalking Figure' },
    { id: 'oversized_blood_moon', label: 'Blood Moon' },
    { id: 'cliff_light_ring', label: 'Cliff Light Ring' },
    { id: 'missing_cabin', label: 'Missing Structure' },
    { id: 'power_surge', label: 'Power Surge / Electrical' },
  ],
};

export class AnomalyManager {
  public readonly group = new THREE.Group();
  public activeEvents: ActiveEventState[] = [];

  public correct = 0;
  public missed = 0;
  public falseAlarms = 0;
  public trust = 3;
  public readonly maxTrust = 3;

  private readonly hooks: AnomalyWorldHooks;
  private spawnTimer = 10;
  private tutorialStep = 0;
  private debugCycleIdx = 0;
  private failedReason: string | null = null;

  constructor(hooks: AnomalyWorldHooks) {
    this.hooks = hooks;
    this.group.name = 'ActiveAnomaliesAndHazards';
  }

  public getFailReason(): string | null {
    return this.failedReason;
  }

  public reset(initialDelaySec = 10): void {
    this.clearAll();
    this.correct = 0;
    this.missed = 0;
    this.falseAlarms = 0;
    this.trust = 3;
    this.tutorialStep = 0;
    this.debugCycleIdx = 0;
    this.spawnTimer = initialDelaySec;
    this.failedReason = null;
  }

  public clearAll(): void {
    const dummyCtx = this.makeCtx(
      new THREE.Vector3(),
      new THREE.Vector3(0, 0, -1),
      false,
      new THREE.Vector3(),
      new THREE.Vector3(0, 0, -1),
      0,
      0,
    );
    for (const st of this.activeEvents) {
      st.def.clear(dummyCtx, st);
      this.group.remove(st.object);
      disposeGroup(st.object);
    }
    this.activeEvents = [];
    this.hooks.setCabinVisible(true);
    this.hooks.setCabinWindowRed(false);
    this.hooks.setBeaconMode('normal');
    this.hooks.setBloodMoon(0);
    this.hooks.setSurgeGreen(false);
  }

  public spawnById(id: string, ctx: EventContext): ActiveEventState | null {
    const def = EVENT_REGISTRY.find((e) => e.id === id);
    if (!def) return null;
    if (this.activeEvents.some((e) => e.def.id === id)) return null;

    const obj = new THREE.Group();
    obj.name = `Event_${def.id}`;
    this.group.add(obj);

    const state: ActiveEventState = {
      def,
      object: obj,
      age: 0,
      escalation: 0,
      stage: 0,
      timer: 0,
      scared: false,
      thermalMeshes: [],
      data: {},
    };

    def.spawn(ctx, state);
    this.activeEvents.push(state);
    return state;
  }

  public spawnRandomDebugEvent(ctx: EventContext): string | null {
    const def = EVENT_REGISTRY[this.debugCycleIdx % EVENT_REGISTRY.length];
    this.debugCycleIdx += 1;
    // Keep dev cycling from tripping the 3-anomaly overload blackout
    if (def.category === 'anomaly') {
      const existingAnom = this.activeEvents.filter((e) => e.def.category === 'anomaly');
      if (existingAnom.length >= 2) {
        this.clearEventById(existingAnom[0].def.id, ctx);
      }
    }
    this.clearEventById(def.id, ctx);
    const created = this.spawnById(def.id, ctx);
    return created ? def.name : null;
  }

  public clearEventById(id: string, ctx: EventContext): void {
    const idx = this.activeEvents.findIndex((e) => e.def.id === id);
    if (idx === -1) return;
    const st = this.activeEvents[idx];
    st.def.clear(ctx, st);
    this.group.remove(st.object);
    disposeGroup(st.object);
    this.activeEvents.splice(idx, 1);
  }

  public makeCtx(
    cameraPos: THREE.Vector3,
    cameraDir: THREE.Vector3,
    searchlightOn: boolean,
    beamOrigin: THREE.Vector3,
    beamDir: THREE.Vector3,
    thermalAmount: number,
    elapsedTime: number,
  ): EventContext {
    return {
      group: this.group,
      hooks: this.hooks,
      cameraPos,
      cameraDir,
      searchlightOn,
      beamOrigin,
      beamDir,
      thermalAmount,
      elapsedTime,
      onStalkerReachedTower: () => {
        this.failedReason = 'The figure reached the base of Ridge 9.';
      },
    };
  }

  public update(
    dt: number,
    shiftTier: number,
    spawnMin: number,
    spawnMax: number,
    maxConcurrent: number,
    isTutorial: boolean,
    ctx: EventContext,
  ): { failReason: string | null; spawnedHint: string | null } {
    if (this.failedReason) {
      return { failReason: this.failedReason, spawnedHint: null };
    }

    let spawnedHint: string | null = null;

    // 1. Update active events + thermal visual contrast
    for (let i = this.activeEvents.length - 1; i >= 0; i--) {
      const st = this.activeEvents[i];
      st.age += dt;
      st.escalation = Math.min(1, st.age / Math.max(1, st.def.durationSec));
      st.def.update(dt, ctx, st);

      // Thermal scope signature emphasis (hot glows bright white/amber, cold dims eerie void)
      if (ctx.thermalAmount > 0.05) {
        for (const tm of st.thermalMeshes) {
          const mat = tm.mesh.material;
          if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshStandardMaterial) {
            if (st.def.thermalKind === 'hot') {
              mat.color.setRGB(1.9, 1.35, 0.72);
            } else if (st.def.thermalKind === 'cold') {
              const glitch = Math.sin(ctx.elapsedTime * 22 + st.age * 7) > 0.65 ? 0.35 : 0.12;
              mat.color.setRGB(glitch, glitch * 0.8, glitch * 1.1);
            }
          }
        }
      } else {
        for (const tm of st.thermalMeshes) {
          const mat = tm.mesh.material;
          if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshStandardMaterial) {
            if (st.def.id !== 'red_cabin_window') {
              mat.color.copy(tm.baseColor);
            }
          }
        }
      }

      // Expiration / Escalation rules
      if (st.age >= st.def.durationSec) {
        if (st.def.category === 'false_alarm') {
          this.clearEventById(st.def.id, ctx);
        } else if (st.def.category === 'hazard') {
          this.missed += 1;
          this.failedReason = `Wildfire Uncontained — ${st.def.name} in Sector ${st.def.sector}.`;
          return { failReason: this.failedReason, spawnedHint: null };
        } else {
          this.missed += 1;
          this.clearEventById(st.def.id, ctx);
        }
      }
    }

    // 2. Anomaly overload fail check (3+ uncontained anomalies simultaneously)
    const activeAnomalies = this.activeEvents.filter((e) => e.def.category === 'anomaly').length;
    if (activeAnomalies >= 3) {
      this.failedReason = 'Signal Lost — Too many uncontained anomalies around Ridge 9.';
      return { failReason: this.failedReason, spawnedHint: null };
    }

    // 3. Scheduled spawning
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.activeEvents.length < maxConcurrent) {
      if (isTutorial) {
        if (this.tutorialStep === 0) {
          this.spawnById('campfire_smoke', ctx);
          this.tutorialStep = 1;
          spawnedHint = 'Dispatch: Spot the smoke in Sector A3 with Binoculars [RMB], then report via Radio [R].';
          this.spawnTimer = 42;
        } else if (this.tutorialStep === 1) {
          this.spawnById('red_cabin_window', ctx);
          this.tutorialStep = 2;
          spawnedHint = 'Dispatch: Watch the North cabin closely — strange lights mean an Anomaly.';
          this.spawnTimer = 60;
        } else {
          this.spawnTimer = 60;
        }
      } else {
        const candidates = EVENT_REGISTRY.filter(
          (e) => e.minShift <= shiftTier && !this.activeEvents.some((a) => a.def.id === e.id),
        );
        if (candidates.length > 0) {
          const picked = candidates[Math.floor(Math.random() * candidates.length)];
          this.spawnById(picked.id, ctx);
        }
        this.spawnTimer = spawnMin + Math.random() * (spawnMax - spawnMin);
      }
    }

    return { failReason: null, spawnedHint };
  }

  public submitReport(
    sector: string,
    category: 'hazard' | 'anomaly',
    detailId: string,
    ctx: EventContext,
  ): ReportResult {
    // Prefer exact detailId match, otherwise match same sector + category
    const match =
      this.activeEvents.find((e) => e.def.id === detailId && e.def.sector === sector) ??
      this.activeEvents.find((e) => e.def.category === category && e.def.sector === sector);

    if (match) {
      this.clearEventById(match.def.id, ctx);
      this.correct += 1;
      return {
        matched: true,
        kind: 'correct',
        message: `Dispatch: Confirmed ${match.def.name} in Sector ${sector}. Crew dispatched — good eyes.`,
        batteryBonus: 20,
      };
    }

    // Check if player reported a harmless false alarm in that sector
    const falseMatch = this.activeEvents.find(
      (e) => e.def.category === 'false_alarm' && e.def.sector === sector,
    );
    this.falseAlarms += 1;
    this.trust = Math.max(0, this.trust - 1);

    if (falseMatch) {
      this.clearEventById(falseMatch.def.id, ctx);
      return {
        matched: false,
        kind: 'false_alarm',
        message: `Dispatch: False alarm in ${sector} — that was just ${falseMatch.def.name.toLowerCase()}. Check closer.`,
        batteryBonus: 0,
      };
    }

    return {
      matched: false,
      kind: 'wrong',
      message: `Dispatch: Negative contact for ${category} in Sector ${sector}. Verify sector and try again.`,
      batteryBonus: 0,
    };
  }

  public getRadioDelaySeconds(): number {
    if (this.trust >= 3) return 1.3;
    if (this.trust === 2) return 2.1;
    return 3.0;
  }

  public getSummary(): AnomalyHudSummary {
    const stalker = this.activeEvents.find((e) => e.def.id === 'stalking_figure');
    return {
      correct: this.correct,
      missed: this.missed,
      falseAlarms: this.falseAlarms,
      trust: this.trust,
      maxTrust: this.maxTrust,
      activeCount: this.activeEvents.length,
      activeHazardCount: this.activeEvents.filter((e) => e.def.category === 'hazard').length,
      activeAnomalyCount: this.activeEvents.filter((e) => e.def.category === 'anomaly').length,
      activeIds: this.activeEvents.map((e) => e.def.id),
      stalkerStage: stalker ? stalker.stage : -1,
    };
  }

  public getGrade(): 'S' | 'A' | 'B' | 'C' {
    if (this.missed === 0 && this.falseAlarms === 0 && this.correct >= 2) return 'S';
    if (this.missed === 0 && this.falseAlarms <= 1) return 'A';
    if (this.falseAlarms <= 3) return 'B';
    return 'C';
  }
}

function disposeGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
}
