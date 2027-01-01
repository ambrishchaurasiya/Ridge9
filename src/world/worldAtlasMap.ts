/**
 * Ridge 9 — 4km x 4km Live Seeded World Map Renderer
 *
 * Samples the real deterministic biomes, ocean coastlines, elevation relief,
 * 4 carved mountain passes, core Ridge 9 basin, and generated POIs (Towns,
 * Lighthouses, Ranger Camps) directly into a parchment-styled atlas chart!
 */

import {
  CORE_HUB_RADIUS,
  OUTER_WORLD_HALF,
  SEA_LEVEL,
  getBiomeAt,
  getCorePasses,
  getWorldHeight,
  getWorldPois,
} from './biomes';
import { getWorldSeed } from './seed';

export function createSeededWorldMapDataUrl(size = 512): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const worldSpan = OUTER_WORLD_HALF * 2;

  for (let py = 0; py < size; py++) {
    const wz = -OUTER_WORLD_HALF + (py / (size - 1)) * worldSpan;
    for (let px = 0; px < size; px++) {
      const wx = -OUTER_WORLD_HALF + (px / (size - 1)) * worldSpan;
      const h = getWorldHeight(wx, wz);
      const hR = getWorldHeight(wx + 12, wz);
      const hD = getWorldHeight(wx, wz + 12);
      const hillShade = Math.max(0.68, Math.min(1.26, 1.0 + ((h - hR) + (h - hD)) * 0.018));

      let r = 82;
      let g = 98;
      let b = 74;

      if (h < SEA_LEVEL + 0.05) {
        const depthT = Math.min(1, Math.max(0, (SEA_LEVEL - h) / 16));
        r = 56 - depthT * 26;
        g = 96 - depthT * 36;
        b = 122 - depthT * 28;
        // Subtle coastal foam line right along shore
        if (SEA_LEVEL - h < 0.75) {
          r += 42; g += 44; b += 38;
        }
      } else {
        const biome = getBiomeAt(wx, wz);
        if (biome === 'snow') {
          r = 212; g = 222; b = 232;
        } else if (biome === 'swamp') {
          r = 68; g = 88; b = 76;
        } else if (biome === 'desert') {
          const mesa = Math.min(1, Math.max(0, (h - 24) / 36));
          r = 186 - mesa * 22;
          g = 148 - mesa * 34;
          b = 102 - mesa * 26;
        } else if (biome === 'coast') {
          r = 158; g = 144; b = 118;
        } else {
          // Pine / alpine meadow
          const alt = Math.min(1, Math.max(0, h / 115));
          r = 74 + alt * 44;
          g = 102 + alt * 26;
          b = 64 + alt * 22;
        }
        // Subtle contour line bands every 20m
        if (Math.abs((h % 20) - 10) < 0.55) {
          r *= 0.82; g *= 0.82; b *= 0.82;
        }
        r *= hillShade;
        g *= hillShade;
        b *= hillShade;
      }

      // Warm parchment aging blend + edge vignette
      const nx = (px / (size - 1)) * 2 - 1;
      const ny = (py / (size - 1)) * 2 - 1;
      const vig = Math.max(0, Math.hypot(nx, ny) - 0.72) * 0.65;
      r = Math.max(0, Math.min(255, r * (1 - vig * 0.45) + 18));
      g = Math.max(0, Math.min(255, g * (1 - vig * 0.48) + 12));
      b = Math.max(0, Math.min(255, b * (1 - vig * 0.55) + 4));

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const toPx = (wx: number, wz: number): [number, number] => [
    ((wx + OUTER_WORLD_HALF) / worldSpan) * size,
    ((wz + OUTER_WORLD_HALF) / worldSpan) * size,
  ];

  // Subtle 1km atlas grid lines
  ctx.strokeStyle = 'rgba(24, 20, 14, 0.22)';
  ctx.lineWidth = 1;
  for (let g = -1024; g <= 1024; g += 1024) {
    const [gx] = toPx(g, 0);
    const [, gz] = toPx(0, g);
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, gz); ctx.lineTo(size, gz); ctx.stroke();
  }

  // Highlight core ±545m Ridge 9 Watchtower basin
  const [cx, cz] = toPx(0, 0);
  const coreRpx = (CORE_HUB_RADIUS / worldSpan) * size;
  ctx.strokeStyle = 'rgba(244, 194, 118, 0.85)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cz, coreRpx, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 4 carved drivable mountain passes
  ctx.strokeStyle = 'rgba(218, 178, 118, 0.72)';
  ctx.lineWidth = 2.2;
  for (const pass of getCorePasses()) {
    const [p1x, p1y] = toPx(pass.dirX * 360, pass.dirZ * 360);
    const [p2x, p2y] = toPx(pass.dirX * 760, pass.dirZ * 760);
    ctx.beginPath();
    ctx.moveTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.stroke();
  }

  // Draw deterministic POIs (Towns, Lighthouses, Ranger Camps)
  ctx.textAlign = 'center';
  ctx.font = 'bold 9px "IBM Plex Mono", monospace';
  for (const poi of getWorldPois()) {
    const [px, py] = toPx(poi.x, poi.z);
    if (poi.kind === 'town') {
      ctx.fillStyle = '#d98f45';
      ctx.strokeStyle = '#1b140d';
      ctx.lineWidth = 1.5;
      ctx.fillRect(px - 5, py - 5, 10, 10);
      ctx.strokeRect(px - 5, py - 5, 10, 10);
      ctx.fillStyle = '#fff1d6';
      ctx.fillText(poi.name.toUpperCase(), px, py - 8);
    } else if (poi.kind === 'lighthouse') {
      ctx.fillStyle = '#d84b3a';
      ctx.strokeStyle = '#fff4e0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe5ba';
      ctx.fillText('LIGHTHOUSE', px, py - 9);
    } else {
      ctx.fillStyle = '#f2c178';
      ctx.strokeStyle = '#1f1812';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 3.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Ridge 9 center label
  ctx.fillStyle = '#fff3d4';
  ctx.font = 'bold 10px "IBM Plex Mono", monospace';
  ctx.fillText('RIDGE 9', cx, cz + 14);

  // Atlas border & bottom-right seed stamp
  ctx.strokeStyle = 'rgba(22, 18, 13, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(18, 14, 10, 0.70)';
  ctx.fillRect(10, size - 28, 178, 18);
  ctx.fillStyle = '#f2d39c';
  ctx.font = 'bold 10px "IBM Plex Mono", monospace';
  ctx.fillText(`4KM ATLAS · SEED ${getWorldSeed()}`, 16, size - 15);

  // Compass N arrow top-right
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff2d8';
  ctx.font = 'bold 12px Georgia, serif';
  ctx.fillText('N', size - 24, 24);
  ctx.strokeStyle = '#fff2d8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(size - 24, 28);
  ctx.lineTo(size - 24, 48);
  ctx.stroke();

  return canvas.toDataURL('image/png');
}
