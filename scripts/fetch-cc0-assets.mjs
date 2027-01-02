#!/usr/bin/env node
/**
 * Ridge 9 — Milestone 12 Maximum Free Human-Made Asset Fetcher
 *
 * Downloads ONLY 100% CC0 assets from Poly Haven Official Public API (4K/2K JPG PBR
 * textures, 2K .hdr sky environments, 1K glTF props) and documents all bundled MIT
 * Microsoft Rocketbox rigged human/animal avatars + shared animations inside
 * `public/ASSETS_CREDITS.md` and `public/assets-manifest.json`.
 *
 * Usage: node scripts/fetch-cc0-assets.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const UA = 'Ridge9-Game/0.11.0 (https://github.com/ambrishchaurasiya/Ridge9)';

const TEXTURE_SLOTS = [
  // Hero 4K JPG PBR surfaces (razor-sharp close-ups with 16x AF!)
  { slot: 'forest_floor', id: 'forest_ground_04', res: '4k' },
  { slot: 'cliff_rock', id: 'rock_face_03', res: '4k' },
  { slot: 'wood_planks', id: 'weathered_brown_planks', res: '4k' },
  { slot: 'cabin_siding', id: 'dark_wooden_planks', res: '4k' },
  // Core & Biome 2K JPG PBR surfaces
  { slot: 'dirt_trail', id: 'brown_mud_leaves_01', res: '2k' },
  { slot: 'pine_bark', id: 'pine_bark', res: '2k' },
  { slot: 'corrugated_metal', id: 'worn_corrugated_iron', res: '2k' },
  { slot: 'concrete_stone', id: 'concrete_layers_02', res: '2k' },
  { slot: 'wool_fabric', id: 'curly_teddy_checkered', res: '2k' },
  { slot: 'snow_ground', id: 'snow_02', res: '2k' },
  { slot: 'swamp_mud', id: 'brown_mud_02', res: '2k' },
  { slot: 'desert_sand', id: 'coast_sand_rocks_02', res: '2k' },
  // Milestone 12: 8 NEW cohesive 2K CC0 PBR sets
  { slot: 'roof_shingles', id: 'grey_roof_01', res: '2k' },
  { slot: 'shore_pebbles', id: 'clean_pebbles', res: '2k' },
  { slot: 'mossy_bark', id: 'bark_brown_02', res: '2k' },
  { slot: 'gravel_road', id: 'bicolour_gravel', res: '2k' },
  { slot: 'rusted_steel', id: 'rusty_metal_02', res: '2k' },
  { slot: 'red_rock_strata', id: 'cliff_side', res: '2k' },
  { slot: 'worn_leather', id: 'brown_leather', res: '2k' },
  { slot: 'aged_plaster', id: 'damaged_plaster', res: '2k' },
];

const HDRI_SLOTS = [
  { slot: 'sunset', id: 'belfast_sunset_puresky', res: '2k' },
  { slot: 'twilight', id: 'qwantani_dusk_2_puresky', res: '2k' },
  { slot: 'night', id: 'dikhololo_night', res: '2k' },
  { slot: 'overcast', id: 'kloofendal_overcast_puresky', res: '2k' },
  { slot: 'dawn', id: 'bell_park_dawn', res: '2k' },
  { slot: 'desert_dusk', id: 'cedar_bridge_sunset_1', res: '2k' },
];

const MODEL_SLOTS = [
  // Nature & Biomes
  { slot: 'rock_boulder_a', id: 'rock_09', res: '1k', role: 'nature' },
  { slot: 'rock_boulder_b', id: 'rock_face_01', res: '1k', role: 'nature' },
  { slot: 'rock_boulder_c', id: 'rock_07', res: '1k', role: 'nature' },
  { slot: 'rock_cliff_tall', id: 'rock_face_02', res: '1k', role: 'nature' },
  { slot: 'rock_moss_a', id: 'rock_moss_set_01', res: '1k', role: 'nature' },
  { slot: 'rock_moss_b', id: 'rock_moss_set_02', res: '1k', role: 'nature' },
  { slot: 'tree_stump_a', id: 'tree_stump_01', res: '1k', role: 'nature' },
  { slot: 'tree_stump_b', id: 'tree_stump_02', res: '1k', role: 'nature' },
  { slot: 'fallen_branches', id: 'dry_branches_medium_01', res: '1k', role: 'nature' },
  { slot: 'forest_fern', id: 'fern_02', res: '1k', role: 'nature' },
  { slot: 'forest_shrub', id: 'shrub_sorrel_01', res: '1k', role: 'nature' },
  { slot: 'dead_branch', id: 'dead_quiver_branch_02', res: '1k', role: 'nature' },
  { slot: 'desert_shrub', id: 'shrub_03', res: '1k', role: 'nature' },
  // Cabin, Compound, Frontier Town, Lighthouse & Camp Hero Props
  { slot: 'wooden_lantern', id: 'wooden_lantern_01', res: '1k', role: 'prop' },
  { slot: 'lantern_iron', id: 'Lantern_01', res: '1k', role: 'prop' },
  { slot: 'vintage_oil_lamp', id: 'vintage_oil_lamp', res: '1k', role: 'prop' },
  { slot: 'candlestick', id: 'wooden_candlestick', res: '1k', role: 'prop' },
  { slot: 'wooden_crate', id: 'wooden_crate_01', res: '1k', role: 'prop' },
  { slot: 'wooden_crate_b', id: 'wooden_crate_02', res: '1k', role: 'prop' },
  { slot: 'barrel', id: 'Barrel_01', res: '1k', role: 'prop' },
  { slot: 'barrel_b', id: 'Barrel_02', res: '1k', role: 'prop' },
  { slot: 'wooden_stool', id: 'wooden_stool_01', res: '1k', role: 'prop' },
  { slot: 'wooden_bucket', id: 'wooden_bucket_01', res: '1k', role: 'prop' },
  { slot: 'metal_toolbox', id: 'metal_toolbox', res: '1k', role: 'prop' },
  { slot: 'hatchet', id: 'hatchet', res: '1k', role: 'prop' },
  { slot: 'wooden_axe', id: 'wooden_axe', res: '1k', role: 'prop' },
  { slot: 'sledgehammer', id: 'sledgehammer_01', res: '1k', role: 'prop' },
  { slot: 'oil_can', id: 'small_oil_can_01', res: '1k', role: 'prop' },
  { slot: 'ammo_box', id: 'ammo_box', res: '1k', role: 'prop' },
  { slot: 'food_cans', id: 'russian_food_cans_01', res: '1k', role: 'prop' },
  { slot: 'enamel_pot', id: 'pot_enamel_01', res: '1k', role: 'prop' },
  { slot: 'painted_bench', id: 'painted_wooden_bench', res: '1k', role: 'prop' },
  { slot: 'picnic_table', id: 'wooden_picnic_table', res: '1k', role: 'prop' },
  { slot: 'wooden_table', id: 'WoodenTable_01', res: '1k', role: 'prop' },
  { slot: 'wooden_chair', id: 'GreenChair_01', res: '1k', role: 'prop' },
  { slot: 'wooden_bookshelf', id: 'wooden_bookshelf_worn', res: '1k', role: 'prop' },
  { slot: 'barrel_stove', id: 'barrel_stove', res: '1k', role: 'prop' },
  { slot: 'wall_clock_prop', id: 'wall_clock', res: '1k', role: 'prop' },
  { slot: 'street_lamp', id: 'street_lamp_01', res: '1k', role: 'prop' },
];

const ROCKETBOX_CHARACTERS = [
  { slot: 'ranger_fire', file: 'ranger_fire.glb', id: 'fire-male-01', role: 'Player First-Person Ranger Avatar', source: 'https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb/resolve/main/objects/fire-male-01/fire-male-01.glb' },
  { slot: 'stalker_dark', file: 'stalker_dark.glb', id: 'police-male-02', role: 'Creepy Stalker / Missing Ranger Entity', source: 'https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb/resolve/main/objects/police-male-02/police-male-02.glb' },
  { slot: 'deer_roe', file: 'deer_roe.glb', id: 'deer-roe-tabby-01', role: 'Forest Deer Prop / Cameo', source: 'https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb/resolve/main/objects/deer-roe-tabby-01/deer-roe-tabby-01.glb' },
  { slot: 'bird_sparrow', file: 'bird_sparrow.glb', id: 'bird-sparrow-01', role: 'Bird Wildlife Model', source: 'https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb/resolve/main/objects/bird-sparrow-01/bird-sparrow-01.glb' },
  { slot: 'anims_male', file: 'rocketbox-anims-male.glb', id: 'rocketbox-threejs-animations', role: '25 Shared Bip01 Human Animations', source: 'https://github.com/ch-bas/rocketbox-threejs/releases/latest/download/rocketbox-threejs-animations.zip' },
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
      // file missing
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
    characters: [],
    totals: { textures: 0, hdris: 0, models: 0, characters: 0 },
  };
  const manifest = {
    version: '0.11.0',
    textures: {},
    hdris: {},
    models: {},
    characters: {},
  };

  console.log('Fetching Poly Haven CC0 metadata catalog...');
  const [texMeta, hdriMeta, modelMeta] = await Promise.all([
    fetchJson('https://api.polyhaven.com/assets?t=textures'),
    fetchJson('https://api.polyhaven.com/assets?t=hdris'),
    fetchJson('https://api.polyhaven.com/assets?t=models'),
  ]);

  // 1. Textures (4K hero + 2K core/biome JPG)
  console.log('\n[1/4] Downloading PBR Textures (4K/2K JPG)...');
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
      const entry = files?.[mk.api]?.[item.res]?.jpg ?? files?.[mk.api]?.['2k']?.jpg ?? files?.[mk.api]?.['1k']?.jpg;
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
    console.log(`  ✓ ${item.slot.padEnd(18)} <- ${item.id} (${item.res.toUpperCase()}, ${mb(assetBytes)})`);
  }

  // 2. HDRIs (2K .hdr)
  console.log('\n[2/4] Downloading HDR Environments (2K .hdr)...');
  for (const item of HDRI_SLOTS) {
    const info = hdriMeta[item.id];
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const entry = files?.hdri?.[item.res]?.hdr ?? files?.hdri?.['1k']?.hdr;
    if (!entry?.url) {
      console.warn(`  ! Missing hdr for ${item.id}`);
      continue;
    }
    const dest = path.join(PUBLIC_DIR, 'hdri', `${item.slot}.hdr`);
    let needDownload = false;
    try {
      const st = await fs.stat(dest);
      if (entry.size && Math.abs(st.size - entry.size) > 1024) needDownload = true;
    } catch {
      needDownload = true;
    }
    const sz = await downloadFile(entry.url, dest, needDownload);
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
  console.log('\n[3/4] Downloading Photoscanned Models (1K glTF)...');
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

  // 4. Register MIT Rocketbox characters already downloaded into public/models/characters/
  console.log('\n[4/4] Auditing MIT Rocketbox Characters...');
  for (const ch of ROCKETBOX_CHARACTERS) {
    const dest = path.join(PUBLIC_DIR, 'models', 'characters', ch.file);
    try {
      const st = await fs.stat(dest);
      manifest.characters[ch.slot] = `./models/characters/${ch.file}`;
      credits.totals.characters += st.size;
      credits.characters.push({ ...ch, bytes: st.size });
      console.log(`  ✓ ${ch.slot.padEnd(18)} <- ${ch.file} (${mb(st.size)})`);
    } catch {
      console.warn(`  ! Missing ${ch.file}`);
    }
  }

  await fs.writeFile(
    path.join(PUBLIC_DIR, 'assets-manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8',
  );

  const totalBytes = credits.totals.textures + credits.totals.hdris + credits.totals.models + credits.totals.characters;
  const md = [
    '# Ridge 9 — Human-Made Asset Credits (CC0 & MIT)',
    '',
    'All environment textures, HDRIs, and static props are sourced from **Poly Haven** (**CC0 1.0 Universal**). Rigged human/animal avatars and shared Bip01 animations are sourced from **Microsoft Rocketbox** (**MIT License**, Copyright © 2020 Microsoft; Gonzalez-Franco et al., *Frontiers in Virtual Reality* 2020, doi:10.3389/frvir.2020.561558).',
    '',
    `- **Total Asset Size:** ${mb(totalBytes)}`,
    `  - Textures (\`public/textures/\`): ${mb(credits.totals.textures)}`,
    `  - HDRIs (\`public/hdri/\`): ${mb(credits.totals.hdris)}`,
    `  - Models (\`public/models/\` static props): ${mb(credits.totals.models)}`,
    `  - Characters (\`public/models/characters/\` rigged GLBs + animations): ${mb(credits.totals.characters)}`,
    '- **Re-fetch Command:** `node scripts/fetch-cc0-assets.mjs`',
    '',
    '## Rigged Characters & Animations (MIT License)',
    '',
    '| Slot | Asset ID | Role | Size | License | Source |',
    '| --- | --- | --- | --- | --- | --- |',
    ...credits.characters.map(
      (c) => `| \`${c.slot}\` | \`${c.id}\` | ${c.role} | ${mb(c.bytes)} | MIT (Copyright 2020 Microsoft) | [Link](${c.source}) |`,
    ),
    '',
    '## Scanned PBR Textures (CC0)',
    '',
    '| Slot | Asset ID | Name | Maps | Resolution | Size | Author(s) | License | Source |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...credits.textures.map(
      (t) => `| \`${t.slot}\` | \`${t.id}\` | ${t.name} | ${t.maps} | ${t.res} | ${mb(t.bytes)} | ${t.authors} | CC0 | [Poly Haven](${t.url}) |`,
    ),
    '',
    '## HDR Environments (CC0)',
    '',
    '| Preset Slot | Asset ID | Name | Resolution | Size | Author(s) | License | Source |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...credits.hdris.map(
      (h) => `| \`${h.slot}\` | \`${h.id}\` | ${h.name} | ${h.res} | ${mb(h.bytes)} | ${h.authors} | CC0 | [Poly Haven](${h.url}) |`,
    ),
    '',
    '## Photoscanned 3D Props (CC0 glTF)',
    '',
    '| Slot | Role | Asset ID | Name | Triangles | Resolution | Size | Author(s) | License | Source |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...credits.models.map(
      (m) => `| \`${m.slot}\` | ${m.role} | \`${m.id}\` | ${m.name} | ${m.tris.toLocaleString()} | ${m.res} | ${mb(m.bytes)} | ${m.authors} | CC0 | [Poly Haven](${m.url}) |`,
    ),
    '',
  ].join('\n');

  await fs.writeFile(path.join(PUBLIC_DIR, 'ASSETS_CREDITS.md'), md, 'utf8');
  console.log(`\nDONE! Total assets: ${mb(totalBytes)}`);
  console.log(`  Textures:   ${mb(credits.totals.textures)}`);
  console.log(`  HDRIs:      ${mb(credits.totals.hdris)}`);
  console.log(`  Models:     ${mb(credits.totals.models)}`);
  console.log(`  Characters: ${mb(credits.totals.characters)}`);
}

run().catch((err) => {
  console.error('Asset fetch failed:', err);
  process.exit(1);
});
