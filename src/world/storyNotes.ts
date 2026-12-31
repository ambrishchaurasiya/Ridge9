import * as THREE from 'three';
import { COMPOUND_LAYOUT } from './colliders';
import { LANDMARKS, TOWER_DECK_Y, TOWER_POS } from './constants';
import { getTerrainHeight } from './terrain';
import type { ShiftId } from '../gameplay/shiftClock';

export interface StoryNoteDef {
  id: 'note_desk' | 'note_genshed' | 'note_dock' | 'note_gate';
  title: string;
  location: string;
  dateLabel: string;
  author: string;
  body: string;
  position: THREE.Vector3;
}

export const STORY_NOTES: readonly StoryNoteDef[] = [
  {
    id: 'note_desk',
    title: 'CLOSING CHECKLIST — TORN PAGE',
    location: 'Lookout Cabin Desk',
    dateLabel: 'OCT 14 · 11:42 PM',
    author: 'Arthur Vance (Prev. Ranger)',
    body:
      'Stove flue cleaned. Spare lamp oil stacked. Radio check clear.\n\n' +
      '— Scratched in red pencil along the margin:\n' +
      '"If you see lights under the lake, DO NOT answer the door. Ignore the second tower. Keep the stove lit."',
    position: new THREE.Vector3(TOWER_POS.x + 0.46, TOWER_DECK_Y + 0.826, TOWER_POS.z - 1.76),
  },
  {
    id: 'note_genshed',
    title: 'FIELD LOG #2',
    location: 'Ground Generator Shed',
    dateLabel: 'OCT 15 · 02:18 AM',
    author: 'Arthur Vance',
    body:
      'East beacon isn’t malfunctioning. It’s spelling SOS — three short, three long, three short.\n\n' +
      'I hiked up to the shed. Nobody’s there. Lock wasn’t touched.\n' +
      'Just fresh wet bootprints leading right back toward my stairs.',
    position: new THREE.Vector3(
      COMPOUND_LAYOUT.generatorShed.x + 2.85,
      getTerrainHeight(COMPOUND_LAYOUT.generatorShed.x + 2.85, COMPOUND_LAYOUT.generatorShed.z + 1.15) + 0.72,
      COMPOUND_LAYOUT.generatorShed.z + 1.15,
    ),
  },
  {
    id: 'note_dock',
    title: 'WATERLOGGED PAGE',
    location: 'North Cabin Dock',
    dateLabel: 'OCT 16 · 03:54 AM',
    author: 'Arthur Vance',
    body:
      'Found my own tracks in the mud walking straight into the lake.\n\n' +
      'The water wasn’t moving when I shone the light down. My VHF keeps playing back transmissions I haven’t made yet — in my own voice.',
    position: new THREE.Vector3(
      LANDMARKS.cabin.x + 1.4,
      getTerrainHeight(LANDMARKS.cabin.x + 1.4, LANDMARKS.cabin.z + 6.4) + 0.55,
      LANDMARKS.cabin.z + 6.4,
    ),
  },
  {
    id: 'note_gate',
    title: 'FOLDED NOTE — SOUTH GATE',
    location: 'South Logging Road Gate',
    dateLabel: 'OCT 17 · 04:41 AM',
    author: 'Arthur Vance',
    body:
      'Truck keys are gone. Gate’s chained from the outside.\n\n' +
      'Whatever lives in these pines hates being watched alone — and waits until you’re cold. If you’re reading this, make it to sunrise.',
    position: new THREE.Vector3(
      -4.2,
      getTerrainHeight(-4.2, 75.0) + 1.05,
      75.0,
    ),
  },
];

export function getDispatchIntroForShift(shiftId: ShiftId): { text: string; silent?: boolean } {
  if (shiftId === 'tutorial') {
    return {
      text: 'Dispatch to Ridge 9 — welcome aboard. Scan the lake basin, grab the logbook note on your desk, and report any smoke on Channel 1 (R).',
    };
  }
  if (shiftId === 'night1') {
    return {
      text: 'Dispatch to Ridge 9 — copy your report about Arthur’s notes. Old rangers get jumpy alone up there. Probably just kids near the lake.',
    };
  }
  if (shiftId === 'night2') {
    return {
      text: 'Dispatch: ...kssht... Ridge 9, do you copy? Keep the generator fueled tonight. ...wait, who’s keying my mic on Channel 1—kssht...',
    };
  }
  if (shiftId === 'night3') {
    return {
      text: '...[STATIC — NO DISPATCH CARRIER]... You’re on your own until 06:00 AM.',
      silent: true,
    };
  }
  return {
    text: 'Ridge 9 automated relay online. Maintain watch and monitor all four compass sectors.',
  };
}

export interface StoryNotesBundle {
  group: THREE.Group;
  setCollected: (ids: Iterable<string>) => void;
  getNearestPrompt: (playerPos: THREE.Vector3, lookDir: THREE.Vector3) => StoryNoteDef | null;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

/**
 * Places Arthur Vance's 4 physical torn logbook notes with subtle warm glints
 * (cabin desk, generator shed, North cabin dock, South logging gate).
 */
export function createStoryNotesWorld(): StoryNotesBundle {
  const group = new THREE.Group();
  group.name = 'ArthurVanceStoryNotes';

  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xe9d8b4,
    emissive: 0x5c3e16,
    emissiveIntensity: 0.45,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.85, 1.32, 0.52),
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });

  const nodes = new Map<string, { def: StoryNoteDef; root: THREE.Group; glint: THREE.Mesh; baseY: number }>();

  for (const def of STORY_NOTES) {
    const root = new THREE.Group();
    root.position.copy(def.position);

    const sheet = new THREE.Mesh(
      def.id === 'note_desk' ? new THREE.PlaneGeometry(0.21, 0.27) : new THREE.PlaneGeometry(0.32, 0.42),
      paperMat,
    );
    sheet.rotation.x = def.id === 'note_desk' ? -Math.PI / 2 : -0.35;
    sheet.rotation.z = def.id === 'note_desk' ? 0.16 : 0.08;
    root.add(sheet);

    const glint = new THREE.Mesh(
      new THREE.OctahedronGeometry(def.id === 'note_desk' ? 0.028 : 0.052, 0),
      glintMat,
    );
    glint.position.y = def.id === 'note_desk' ? 0.10 : 0.28;
    root.add(glint);

    group.add(root);
    nodes.set(def.id, { def, root, glint, baseY: def.position.y });
  }

  return {
    group,
    setCollected(ids) {
      const set = new Set(ids);
      for (const [id, n] of nodes) {
        n.glint.visible = !set.has(id);
        n.root.visible = !set.has(id) || id === 'note_desk';
      }
    },
    getNearestPrompt(playerPos, lookDir) {
      let best: { def: StoryNoteDef; score: number } | null = null;
      const to = new THREE.Vector3();
      for (const n of nodes.values()) {
        if (!n.root.visible || !n.glint.visible) continue;
        const dist = playerPos.distanceTo(n.def.position);
        if (dist > 3.6) continue;
        to.subVectors(n.def.position, playerPos).normalize();
        const dot = to.dot(lookDir);
        if (dot < 0.28) continue;
        const score = dot - dist * 0.08;
        if (!best || score > best.score) best = { def: n.def, score };
      }
      return best ? best.def : null;
    },
    update(elapsedTime) {
      let idx = 0;
      for (const n of nodes.values()) {
        if (n.glint.visible) {
          const p = elapsedTime * 2.4 + idx * 1.3;
          n.glint.rotation.y = p;
          n.glint.position.y = (n.def.id === 'note_desk' ? 0.14 : 0.28) + Math.sin(p * 1.5) * 0.04;
          const s = 0.8 + 0.35 * Math.sin(p * 2.2);
          n.glint.scale.setScalar(s);
        }
        idx++;
      }
    },
    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
