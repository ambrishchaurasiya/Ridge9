# Ridge 9 — Drop-In Actor & Vehicle Pipeline

This folder supports **zero-code drop-in `.glb` overrides** for wildlife, vehicles, and the Stalker entity — loaded automatically via `src/engine/actorLoader.ts` without touching code, while falling back cleanly to the bundled MIT Rocketbox characters and procedural vehicles when omitted (zero 404 console spam!).

## Supported Keys (`actors-manifest.json`)
Add any downloaded `.glb` inside this folder and register it under `"overrides"`:

```json
{
  "overrides": {
    "jeep_4x4": "./models/actors/jeep_4x4.glb",
    "deer": "./models/actors/deer.glb",
    "wolf": "./models/actors/wolf.glb",
    "crow": "./models/actors/crow.glb",
    "owl": "./models/actors/owl.glb",
    "stalker_override": "./models/actors/stalker.glb"
  }
}
```

## Recommended Download Filters (Steam-Safe Human-Made Assets)
- **Sketchfab:** Filter by `Downloadable` + `CC0` or `CC-BY` (always record attribution in `public/ASSETS_CREDITS.md`!).
- **Mixamo:** Free rigged character/animation `.fbx` → export to `.glb` (`< 50k` tris).
- **Format:** Single binary `.glb` with embedded PBR textures (`1K–2K`), target `< 50,000` triangles per actor.
- **Note:** Avoid `NC` (Non-Commercial) licenses and avoid unverified AI-generated meshes for Steam release compliance.
