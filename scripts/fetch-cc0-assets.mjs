#!/usr/bin/env node
/**
 * Ridge 9 — Milestone 10 CC0 Scanned Asset Fetcher (Poly Haven Official Public API)
 *
 * Downloads compact 1K JPG PBR textures, 1K HDR environments, and low/mid-poly .gltf models
 * strictly under CC0 license, preserving relative paths for Vite `base: './'` & Electron `file://`.
 * Auto-generates `public/ASSETS_CREDITS.md` with exact ID, source URL, authors, resolution & size.
 *
 * Usage: node scripts/fetch-cc0-assets.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const UA = 'Ridge9-Game/0.10.0 (https://github.com/ambrishchaurasiya/Ridge9)';

const TEXTURE_SLOTS = [
  // Upgraded 2K core textures (16x AF sharp!)
  { slot: 'forest_floor', id: 'forest_ground_04', res: '2k' },
  { slot: 'cliff_rock', id: 'rock_face_03', res: '2k' },
  { slot: 'dirt_trail', id: 'brown_mud_leaves_01', res: '2k' },
  { slot: 'wood_planks', id: 'weathered_brown_planks', res: '2k' },
  { slot: 'cabin_siding', id: 'dark_wooden_planks', res: '2k' },
  { slot: 'pine_bark', id: 'pine_bark', res: '2k' },
  // 1K utility textures
  { slot: 'corrugated_metal', id: 'worn_corrugated_iron', res: '1k' },
  { slot: 'concrete_stone', id: 'concrete_layers_02', res: '1k' },
  { slot: 'wool_fabric', id: 'curly_teddy_checkered', res: '1k' },
  // Milestone 11 Biome PBR textures (2K JPG!)
  { slot: 'snow_ground', id: 'snow_02', res: '2k' },
  { slot: 'swamp_mud', id: 'brown_mud_02', res: '2k' },
  { slot: 'desert_sand', id: 'coast_sand_rocks_02', res: '2k' },
];

const HDRI_SLOTS = [
  { slot: 'sunset', id: 'belfast_sunset_puresky', res: '1k' },
  { slot: 'twilight', id: 'qwantani_dusk_2_puresky', res: '1k' },
  { slot: 'night', id: 'dikhololo_night', res: '1k' },
  { slot: 'overcast', id: 'kloofendal_overcast_puresky', res: '1k' },
];

const MODEL_SLOTS = [
  // Nature clutter (low/mid-poly, game-ready)
  { slot: 'rock_boulder_a', id: 'rock_09', res: '1k', role: 'nature' },
  { slot: 'rock_boulder_b', id: 'rock_face_01', res: '1k', role: 'nature' },
  { slot: 'fallen_branches', id: 'dry_branches_medium_01', res: '1k', role: 'nature' },
  { slot: 'forest_fern', id: 'fern_02', res: '1k', role: 'nature' },
  { slot: 'forest_shrub', id: 'shrub_sorrel_01', res: '1k', role: 'nature' },
  { slot: 'dead_branch', id: 'dead_quiver_branch_02', res: '1k', role: 'nature' },
  { slot: 'desert_shrub', id: 'shrub_03', res: '1k', role: 'nature' },
  // Cabin interior, compound, town, lighthouse & camp hero props
  { slot: 'wooden_lantern', id: 'wooden_lantern_01', res: '1k', role: 'prop' },
  { slot: 'wooden_crate', id: 'wooden_crate_01', res: '1k', role: 'prop' },
  { slot: 'wooden_crate_b', id: 'wooden_crate_02', res: '1k', role: 'prop' },
  { slot: 'barrel', id: 'Barrel_01', res: '1k', role: 'prop' },
  { slot: 'barrel_b', id: 'Barrel_02', res: '1k', role: 'prop' },
  { slot: 'wooden_stool', id: 'wooden_stool_01', res: '1k', role: 'prop' },
  { slot: 'wooden_bucket', id: 'wooden_bucket_01', res: '1k', role: 'prop' },
  { slot: 'metal_toolbox', id: 'metal_toolbox', res: '1k', role: 'prop' },
  { slot: 'hatchet', id: 'hatchet', res: '1k', role: 'prop' },
  { slot: 'painted_bench', id: 'painted_wooden_bench', res: '1k', role: 'prop' },
  { slot: 'picnic_table', id: 'wooden_picnic_table', res: '1k', role: 'prop' },
  { slot: 'wooden_table', id: 'WoodenTable_01', res: '1k', role: 'prop' },
  { slot: 'wooden_chair', id: 'GreenChair_01', res: '1k', role: 'prop' },
  { slot: 'barrel_stove', id: 'barrel_stove', res: '1k', role: 'prop' },
];

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function downloadFile(url, destPath, force = false) {
  if (!force) {
    try {
      const st = await fs.stat(destPath);
      if (st.size > 0) return st.size;
    } catch {
      // file doesn't exist yet
    }
  }
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, buf);
  return buf.length;
}

function formatAuthors(info) {
  const authors = info?.authors;
  if (!authors || typeof authors !== 'object') return 'Poly Haven contributors';
  return Object.keys(authors).join(', ') || 'Poly Haven contributors';
}

function mb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function run() {
  const credits = {
    textures: [],
    hdris: [],
    models: [],
    totals: { textures: 0, hdris: 0, models: 0 },
  };
  const manifest = {
    version: '0.10.0',
    textures: {},
    hdris: {},
    models: {},
  };

  console.log('Fetching Poly Haven CC0 metadata catalog...');
  const [texMeta, hdriMeta, modelMeta] = await Promise.all([
    fetchJson('https://api.polyhaven.com/assets?t=textures'),
    fetchJson('https://api.polyhaven.com/assets?t=hdris'),
    fetchJson('https://api.polyhaven.com/assets?t=models'),
  ]);

  // 1. Textures (2K core & biome JPG + 1K utility: diff, nor_gl, rough, ao)
  console.log('\n[1/3] Downloading PBR Textures (2K/1K JPG)...');
  for (const item of TEXTURE_SLOTS) {
    const info = texMeta[item.id];
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const outDir = path.join(PUBLIC_DIR, 'textures', item.slot);
    await fs.mkdir(outDir, { recursive: true });

    const mapKeys = [
      { api: 'Diffuse', file: 'diff.jpg', outKey: 'map' },
      { api: 'nor_gl', file: 'nor_gl.jpg', outKey: 'normalMap' },
      { api: 'Rough', file: 'rough.jpg', outKey: 'roughnessMap' },
      { api: 'AO', file: 'ao.jpg', outKey: 'aoMap' },
    ];
    let assetBytes = 0;
    const saved = {};
    for (const mk of mapKeys) {
      const entry = files?.[mk.api]?.[item.res]?.jpg;
      if (!entry?.url) continue;
      const dest = path.join(outDir, mk.file);
      let needDownload = false;
      try {
        const st = await fs.stat(dest);
        if (entry.size && Math.abs(st.size - entry.size) > 1024) needDownload = true;
      } catch {
        needDownload = true;
      }
      const sz = await downloadFile(entry.url, dest, needDownload);
      assetBytes += sz;
      saved[mk.outKey] = `./textures/${item.slot}/${mk.file}`;
    }
    manifest.textures[item.slot] = saved;
    credits.totals.textures += assetBytes;
    credits.textures.push({
      slot: item.slot,
      id: item.id,
      name: info?.name ?? item.id,
      authors: formatAuthors(info),
      res: item.res.toUpperCase() + ' JPG',
      bytes: assetBytes,
      url: `https://polyhaven.com/a/${item.id}`,
      maps: Object.keys(saved).join(', '),
    });
    console.log(`  ✓ ${item.slot.padEnd(18)} <- ${item.id} (${mb(assetBytes)})`);
  }

  // 2. HDRIs (1K .hdr)
  console.log('\n[2/3] Downloading HDR Environments (1K .hdr)...');
  for (const item of HDRI_SLOTS) {
    const info = hdriMeta[item.id];
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const entry = files?.hdri?.[item.res]?.hdr;
    if (!entry?.url) {
      console.warn(`  ! Missing 1k hdr for ${item.id}`);
      continue;
    }
    const dest = path.join(PUBLIC_DIR, 'hdri', `${item.slot}.hdr`);
    const sz = await downloadFile(entry.url, dest);
    manifest.hdris[item.slot] = `./hdri/${item.slot}.hdr`;
    credits.totals.hdris += sz;
    credits.hdris.push({
      slot: item.slot,
      id: item.id,
      name: info?.name ?? item.id,
      authors: formatAuthors(info),
      res: item.res.toUpperCase() + ' HDR',
      bytes: sz,
      url: `https://polyhaven.com/a/${item.id}`,
    });
    console.log(`  ✓ ${item.slot.padEnd(18)} <- ${item.id} (${mb(sz)})`);
  }

  // 3. Models (1K .gltf + included .bin & textures/)
  console.log('\n[3/3] Downloading Photoscanned Models (1K glTF)...');
  for (const item of MODEL_SLOTS) {
    const info = modelMeta[item.id];
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const gltfEntry = files?.gltf?.[item.res]?.gltf;
    if (!gltfEntry?.url) {
      console.warn(`  ! Missing 1k gltf for ${item.id}`);
      continue;
    }
    const modelDir = path.join(PUBLIC_DIR, 'models', item.slot);
    await fs.mkdir(modelDir, { recursive: true });

    const gltfName = `${item.id}_${item.res}.gltf`;
    let assetBytes = 0;
    assetBytes += await downloadFile(gltfEntry.url, path.join(modelDir, gltfName));

    const includes = gltfEntry.include ?? {};
    for (const [relPath, incInfo] of Object.entries(includes)) {
      if (!incInfo?.url) continue;
      // Normalize path safely inside modelDir
      const safeRel = relPath.replace(/^(\.\.[/\\])+/, '');
      const dest = path.join(modelDir, safeRel);
      assetBytes += await downloadFile(incInfo.url, dest);
    }

    manifest.models[item.slot] = {
      url: `./models/${item.slot}/${gltfName}`,
      role: item.role,
      id: item.id,
    };
    credits.totals.models += assetBytes;
    credits.models.push({
      slot: item.slot,
      id: item.id,
      name: info?.name ?? item.id,
      authors: formatAuthors(info),
      tris: info?.polycount ?? 0,
      res: item.res.toUpperCase() + ' glTF',
      bytes: assetBytes,
      url: `https://polyhaven.com/a/${item.id}`,
      role: item.role,
    });
    console.log(`  ✓ ${item.slot.padEnd(18)} <- ${item.id} (${info?.polycount ?? '?'} tris, ${mb(assetBytes)})`);
  }

  // Write runtime asset manifest (used by loader with zero 404 console spam!)
  await fs.writeFile(
    path.join(PUBLIC_DIR, 'assets-manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8',
  );

  // Generate public/ASSETS_CREDITS.md
  const totalBytes = credits.totals.textures + credits.totals.hdris + credits.totals.models;
  const md = [
    '# Ridge 9 — CC0 Asset Credits',
    '',
    'All scanned textures, HDR environments, and 3D prop models bundled with Ridge 9 are sourced from **Poly Haven** under the **Creative Commons Zero (CC0 1.0 Universal)** public domain dedication.',
    '',
    `- **Total Asset Size:** ${mb(totalBytes)}`,
    `  - Textures (\`public/textures/\`): ${mb(credits.totals.textures)}`,
    `  - HDRIs (\`public/hdri/\`): ${mb(credits.totals.hdris)}`,
    `  - Models (\`public/models/\`): ${mb(credits.totals.models)}`,
    '- **Re-fetch Command:** `node scripts/fetch-cc0-assets.mjs`',
    '',
    '## Scanned PBR Textures',
    '',
    '| Slot | Asset ID | Name | Maps | Resolution | Size | Author(s) | License | Source |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...credits.textures.map(
      (t) => `| \`${t.slot}\` | \`${t.id}\` | ${t.name} | ${t.maps} | ${t.res} | ${mb(t.bytes)} | ${t.authors} | CC0 | [Poly Haven](${t.url}) |`,
    ),
    '',
    '## HDR Environments',
    '',
    '| Preset Slot | Asset ID | Name | Resolution | Size | Author(s) | License | Source |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...credits.hdris.map(
      (h) => `| \`${h.slot}\` | \`${h.id}\` | ${h.name} | ${h.res} | ${mb(h.bytes)} | ${h.authors} | CC0 | [Poly Haven](${h.url}) |`,
    ),
    '',
    '## Photoscanned 3D Props (glTF)',
    '',
    '| Slot | Role | Asset ID | Name | Triangles | Resolution | Size | Author(s) | License | Source |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...credits.models.map(
      (m) => `| \`${m.slot}\` | ${m.role} | \`${m.id}\` | ${m.name} | ${m.tris.toLocaleString()} | ${m.res} | ${mb(m.bytes)} | ${m.authors} | CC0 | [Poly Haven](${m.url}) |`,
    ),
    '',
  ].join('\n');

  await fs.writeFile(path.join(PUBLIC_DIR, 'ASSETS_CREDITS.md'), md, 'utf8');
  console.log(`\nDONE! Total CC0 assets downloaded: ${mb(totalBytes)}`);
  console.log(`  Textures: ${mb(credits.totals.textures)}`);
  console.log(`  HDRIs:    ${mb(credits.totals.hdris)}`);
  console.log(`  Models:   ${mb(credits.totals.models)}`);
  console.log('Generated public/assets-manifest.json and public/ASSETS_CREDITS.md');
}

run().catch((err) => {
  console.error('Asset fetch failed:', err);
  process.exit(1);
});
