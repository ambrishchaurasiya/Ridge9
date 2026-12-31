import * as THREE from 'three';
import { COMPOUND_LAYOUT } from './colliders';
import { LANDMARKS, SECTOR_EXTENT, TOWER_POS, WATER_LEVEL } from './constants';
import { getLakeNormalizedDistance, getTerrainHeight, getTrailPoints, type TrailId } from './terrain';

export interface TopographicMapAsset {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  dataUrl: string;
  dispose: () => void;
}

const MAP_SIZE = 1024;
const GRID_RES = 256;

function worldToPx(wx: number, wz: number): [number, number] {
  const u = (wx + SECTOR_EXTENT) / (SECTOR_EXTENT * 2);
  const v = (wz + SECTOR_EXTENT) / (SECTOR_EXTENT * 2);
  return [u * MAP_SIZE, v * MAP_SIZE];
}

function drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(54, 38, 22, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // 4 cardinal points (dark/light halves like antique cartography)
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.fillStyle = i === 0 ? '#7c2f1f' : '#3a2a19';
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.16, 0);
    ctx.lineTo(0, -r * 0.18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#d9c59d';
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(-r * 0.16, 0);
    ctx.lineTo(0, -r * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = '#6e2316';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, -r - 6);
  ctx.restore();
}

/**
 * Generates a gorgeous procedural Valheim-style 1024x1024 topographic map directly from
 * the live terrain.ts heightmap, lake shoreline, pine forest bands, trail splines, and landmarks.
 * Shared verbatim by BOTH the physical lookout cabin desk AND the full-screen `M` overlay!
 */
export function generateValheimTopographicMap(): TopographicMapAsset {
  const canvas = document.createElement('canvas');
  canvas.width = MAP_SIZE;
  canvas.height = MAP_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for topographic map.');
  }

  // 1. Sample live heightfield + lake mask across [-SECTOR_EXTENT, SECTOR_EXTENT]
  const heights = new Float32Array(GRID_RES * GRID_RES);
  const lakeDist = new Float32Array(GRID_RES * GRID_RES);
  for (let iz = 0; iz < GRID_RES; iz++) {
    const wz = -SECTOR_EXTENT + (iz / (GRID_RES - 1)) * (SECTOR_EXTENT * 2);
    for (let ix = 0; ix < GRID_RES; ix++) {
      const wx = -SECTOR_EXTENT + (ix / (GRID_RES - 1)) * (SECTOR_EXTENT * 2);
      const idx = iz * GRID_RES + ix;
      heights[idx] = getTerrainHeight(wx, wz);
      lakeDist[idx] = getLakeNormalizedDistance(wx, wz);
    }
  }

  // 2. Render parchment base + NW->SE hillshading + slate-blue lake + olive-pine forest shading
  const off = document.createElement('canvas');
  off.width = GRID_RES;
  off.height = GRID_RES;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(GRID_RES, GRID_RES);
  const data = img.data;

  const cellWorld = (SECTOR_EXTENT * 2) / (GRID_RES - 1);
  for (let iz = 0; iz < GRID_RES; iz++) {
    for (let ix = 0; ix < GRID_RES; ix++) {
      const idx = iz * GRID_RES + ix;
      const h = heights[idx];
      const ld = lakeDist[idx];

      // Subtle paper grain hash
      const grain = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
      const gFrac = (grain - Math.floor(grain)) - 0.5;

      // Hillshade gradient (NW sun angle)
      const hL = heights[iz * GRID_RES + Math.max(0, ix - 1)];
      const hR = heights[iz * GRID_RES + Math.min(GRID_RES - 1, ix + 1)];
      const hU = heights[Math.max(0, iz - 1) * GRID_RES + ix];
      const hD = heights[Math.min(GRID_RES - 1, iz + 1) * GRID_RES + ix];
      const dx = (hR - hL) / (2 * cellWorld);
      const dz = (hD - hU) / (2 * cellWorld);
      const shade = Math.max(-0.42, Math.min(0.42, (-dx * 0.72 - dz * 0.68) * 1.1));

      let r = 216;
      let g = 197;
      let b = 158;

      if (h < WATER_LEVEL || ld < 1.0) {
        // Painted slate-blue alpine lake with shallow shore depth ring
        const shallow = Math.max(0, Math.min(1, (ld - 0.78) / 0.22));
        r = 76 + shallow * 38;
        g = 112 + shallow * 36;
        b = 132 + shallow * 22;
      } else {
        // Olive-pine forest wash across gentle/mid elevations + warm parchment alpine peaks
        const forestBand =
          Math.max(0, Math.min(1, (h - 6) / 14)) *
          (1 - Math.max(0, Math.min(1, (h - 72) / 48)));
        const peakBand = Math.max(0, Math.min(1, (h - 86) / 70));
        r = 214 - forestBand * 44 - peakBand * 16 + shade * 68;
        g = 196 - forestBand * 28 - peakBand * 18 + shade * 62;
        b = 156 - forestBand * 48 - peakBand * 14 + shade * 48;

        // Hand-drawn elevation contour lines every 12m (bold index contours every 36m!)
        const cMinor = Math.abs(((h + 60) % 12) - 6);
        const cMajor = Math.abs(((h + 60) % 36) - 18);
        if (cMajor > 17.35) {
          r = r * 0.56 + 38 * 0.44;
          g = g * 0.56 + 26 * 0.44;
          b = b * 0.56 + 15 * 0.44;
        } else if (cMinor > 5.58) {
          r = r * 0.80 + 64 * 0.20;
          g = g * 0.80 + 48 * 0.20;
          b = b * 0.80 + 30 * 0.20;
        }
      }

      // Soft lake coastline ink ring
      if (ld >= 0.98 && ld <= 1.035) {
        r = 46;
        g = 62;
        b = 70;
      }

      const p = idx * 4;
      data[p] = Math.max(0, Math.min(255, r + gFrac * 12));
      data[p + 1] = Math.max(0, Math.min(255, g + gFrac * 11));
      data[p + 2] = Math.max(0, Math.min(255, b + gFrac * 9));
      data[p + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, MAP_SIZE, MAP_SIZE);

  // 3. Faint parchment fold creases + soft antique vignette border
  ctx.strokeStyle = 'rgba(72, 48, 26, 0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(MAP_SIZE * 0.5, 0);
  ctx.lineTo(MAP_SIZE * 0.5, MAP_SIZE);
  ctx.moveTo(0, MAP_SIZE * 0.5);
  ctx.lineTo(MAP_SIZE, MAP_SIZE * 0.5);
  ctx.stroke();

  const vig = ctx.createRadialGradient(MAP_SIZE * 0.5, MAP_SIZE * 0.5, MAP_SIZE * 0.34, MAP_SIZE * 0.5, MAP_SIZE * 0.5, MAP_SIZE * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(54, 34, 18, 0.38)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

  // 4. Crisp winding brown dirt trails (North, East, South)
  const drawTrail = (id: TrailId, width: number) => {
    const pts = getTrailPoints(id);
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle light halo behind ink line
    ctx.strokeStyle = 'rgba(238, 224, 192, 0.45)';
    ctx.lineWidth = width + 4;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [px, py] = worldToPx(p.x, p.y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    ctx.strokeStyle = id === 'south' ? '#6d4425' : '#7b4f2b';
    ctx.lineWidth = width;
    if (id !== 'south') ctx.setLineDash([10, 5]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [px, py] = worldToPx(p.x, p.y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();
  };
  drawTrail('south', 5.5);
  drawTrail('north', 4.2);
  drawTrail('east', 4.2);

  // 5. Subtle A1-D4 grid ticks & labels
  ctx.strokeStyle = 'rgba(60, 40, 22, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 8]);
  for (let i = 1; i < 4; i++) {
    const pos = (i / 4) * MAP_SIZE;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, MAP_SIZE);
    ctx.moveTo(0, pos);
    ctx.lineTo(MAP_SIZE, pos);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const rows = ['A', 'B', 'C', 'D'];
  ctx.fillStyle = 'rgba(72, 44, 22, 0.72)';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillText(`${rows[r]}${c + 1}`, c * (MAP_SIZE / 4) + 18, r * (MAP_SIZE / 4) + 16);
    }
  }

  // 6. Soft basin border frame (matches reachable ±545m world border!)
  const [bMinX, bMinY] = worldToPx(-545, -545);
  const [bMaxX, bMaxY] = worldToPx(545, 545);
  ctx.strokeStyle = 'rgba(62, 40, 20, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(bMinX, bMinY, bMaxX - bMinX, bMaxY - bMinY);

  // Outer inked decorative double border
  ctx.strokeStyle = '#3a2818';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, MAP_SIZE - 10, MAP_SIZE - 10);
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, MAP_SIZE - 32, MAP_SIZE - 32);

  // 7. Hand-inked landmarks & water title
  const [lx, ly] = worldToPx(0, -168);
  ctx.fillStyle = 'rgba(222, 238, 246, 0.85)';
  ctx.font = 'italic 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Central Lake', lx, ly);

  const drawLabel = (wx: number, wz: number, text: string, oy: number, color = '#2d1e12') => {
    const [px, py] = worldToPx(wx, wz);
    ctx.font = 'bold 17px Georgia, serif';
    ctx.fillStyle = 'rgba(235, 220, 190, 0.72)';
    ctx.fillText(text, px + 1, py + oy + 1);
    ctx.fillStyle = color;
    ctx.fillText(text, px, py + oy);
  };

  // North Cabin icon
  const [cabX, cabY] = worldToPx(LANDMARKS.cabin.x, LANDMARKS.cabin.z);
  ctx.fillStyle = '#6d3b1e';
  ctx.strokeStyle = '#26170c';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cabX - 14, cabY + 4);
  ctx.lineTo(cabX, cabY - 12);
  ctx.lineTo(cabX + 14, cabY + 4);
  ctx.lineTo(cabX + 10, cabY + 4);
  ctx.lineTo(cabX + 10, cabY + 14);
  ctx.lineTo(cabX - 10, cabY + 14);
  ctx.lineTo(cabX - 10, cabY + 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawLabel(LANDMARKS.cabin.x, LANDMARKS.cabin.z, 'North Cabin', -26);

  // East Radio Tower icon
  const [radX, radY] = worldToPx(LANDMARKS.radioTower.x, LANDMARKS.radioTower.z);
  ctx.strokeStyle = '#8b2419';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(radX, radY - 18);
  ctx.lineTo(radX - 11, radY + 14);
  ctx.lineTo(radX + 11, radY + 14);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#c93828';
  ctx.beginPath();
  ctx.arc(radX, radY - 18, 5, 0, Math.PI * 2);
  ctx.fill();
  drawLabel(LANDMARKS.radioTower.x, LANDMARKS.radioTower.z, 'East Radio', 30, '#6e1d14');

  // West Cliff icon
  const [clfX, clfY] = worldToPx(LANDMARKS.cliffOverhang.x, LANDMARKS.cliffOverhang.z);
  ctx.fillStyle = '#5c4b3b';
  ctx.beginPath();
  ctx.moveTo(clfX, clfY - 14);
  ctx.lineTo(clfX + 16, clfY + 12);
  ctx.lineTo(clfX - 16, clfY + 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawLabel(LANDMARKS.cliffOverhang.x, LANDMARKS.cliffOverhang.z, 'West Cliff', 28);

  // South Gate icon
  const [gtX, gtY] = worldToPx(0, 76);
  ctx.strokeStyle = '#6e2316';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(gtX - 14, gtY);
  ctx.lineTo(gtX + 14, gtY);
  ctx.stroke();
  drawLabel(0, 76, 'South Gate', 24);

  // Generator shed dot
  const [gnX, gnY] = worldToPx(COMPOUND_LAYOUT.generatorShed.x, COMPOUND_LAYOUT.generatorShed.z);
  ctx.fillStyle = '#4c574d';
  ctx.fillRect(gnX - 6, gnY - 6, 12, 12);
  ctx.strokeRect(gnX - 6, gnY - 6, 12, 12);

  // Ridge 9 Lookout Tower center emblem
  const [twX, twY] = worldToPx(TOWER_POS.x, TOWER_POS.z);
  ctx.fillStyle = '#c47b2b';
  ctx.strokeStyle = '#26170c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(twX, twY, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  drawLabel(TOWER_POS.x, TOWER_POS.z, 'RIDGE 9', -24, '#3d220d');

  // 8. Antique Compass Rose in SW corner
  drawCompassRose(ctx, 114, MAP_SIZE - 122, 56);

  // Title cartouche in SE corner (cleanly separated from compass rose!)
  ctx.fillStyle = 'rgba(42, 28, 16, 0.86)';
  ctx.font = 'bold 25px Georgia, serif';
  ctx.textAlign = 'right';
  ctx.fillText('RIDGE 9 BASIN', MAP_SIZE - 42, MAP_SIZE - 68);
  ctx.font = '13.5px monospace';
  ctx.fillStyle = 'rgba(72, 48, 26, 0.82)';
  ctx.fillText('USFS SECTOR CHART · 1:12000', MAP_SIZE - 42, MAP_SIZE - 44);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return {
    canvas,
    texture,
    dataUrl: canvas.toDataURL('image/png'),
    dispose() {
      texture.dispose();
    },
  };
}
