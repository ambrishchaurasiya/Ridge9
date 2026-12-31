# Ridge 9 — Steam & Windows Release Guide

This guide covers packaging **Ridge 9** for Windows via Electron, swapping in real recorded CC0 `.ogg` audio files, integrating Steamworks achievements, and preparing your Steam store launch.

---

## 1. Building & Testing the Windows `.exe`

First install Electron and `electron-builder` as dev dependencies on your packaging machine (Windows recommended for final NSIS/portable signing & testing):

```bash
npm install -D electron electron-builder
```

### Local Desktop Dev Test
Run the Vite dev server in one terminal and Electron in a second terminal:

```bash
npm run dev
# Terminal 2:
npm run electron:dev
```

### Production Builds
- **Unpacked test folder** (fastest smoke test):
  ```bash
  npm run dist:dir
  ```
- **Windows Installer (NSIS) + Portable `.exe`**:
  ```bash
  npm run dist:win
  ```
  Outputs are written to `release/`:
  - `release/Ridge 9 Setup 0.6.0.exe` (NSIS installer)
  - `release/Ridge9-0.6.0-Portable.exe` (single portable executable)

> **Icon tip for Windows:** `build/icon.svg` is included for reference and Linux/web favicon use. Before running final Windows NSIS builds, convert `build/icon.svg` to a multi-size `build/icon.ico` (`16×16` through `256×256`) and point `build.win.icon` to `"build/icon.ico"` so Explorer and taskbar icons render razor-sharp.

### Production Safety Verification
- In production builds (`npm run build` / Electron `.exe`), `import.meta.env.DEV` is `false`:
  - Mood jump keys `1`–`5` are **disabled**.
  - Debug event spawn key `G` is **disabled**.
  - `window.__RIDGE9_DEBUG__` is **not attached**.
  - DevTools are **disabled** in `electron/main.cjs`.

---

## 2. Optional Real Audio (`.ogg`) Drop-In Overrides

Ridge 9 ships with a complete procedural Web Audio soundscape and an empty `public/audio/manifest.json` (`{}`) so there are zero 404 console errors.

To upgrade any sound with a real CC0 / licensed recording, place the `.ogg` file inside `public/audio/` and list it in `public/audio/manifest.json`:

```json
{
  "wind_loop": "wind_loop.ogg",
  "rain_loop": "rain_loop.ogg",
  "crickets_loop": "crickets_loop.ogg",
  "thunder": "thunder.ogg",
  "footstep_wood": "footstep_wood.ogg",
  "breaker_switch": "breaker_switch.ogg",
  "radio_squelch": "radio_squelch.ogg",
  "menu_theme": "menu_theme.ogg",
  "dawn_theme": "dawn_theme.ogg"
}
```

| Key | Type | Notes |
| --- | --- | --- |
| `wind_loop` | Seamless loop | Alpine wind gusts (automatically scales with weather + indoor muffling). |
| `rain_loop` | Seamless loop | Heavy rain loop (scales with storm intensity). |
| `crickets_loop` | Seamless loop | Night crickets (automatically drops to **dead silence** during close stalker / 2+ anomalies). |
| `thunder` | One-shot | Delayed valley thunder roll triggered 1.2–3.0s after lightning flashes. |
| `footstep_wood` | One-shot | Soft hollow wood plank footstep. |
| `breaker_switch` | One-shot | Heavy mechanical breaker snap. |
| `radio_squelch` | One-shot | VHF radio open / transmit squelch hiss. |
| `menu_theme` | Seamless loop | Subtle atmospheric theme faded in on the Main Menu only. |
| `dawn_theme` | One-shot | Peaceful relief sting played on `06:00 AM` Shift Complete. |

All three audio sliders (**Master**, **Ambience**, **SFX**) and **Mute (`V`)** control both `.ogg` files and procedural synthesis.

---

## 3. Adding `steamworks.js` Achievements Later

1. Install `steamworks.js` inside your desktop build environment:
   ```bash
   npm install steamworks.js
   ```
2. Place `steam_appid.txt` (`480` for local Spacewar testing, your assigned AppID for SteamPipe) next to the app root in dev.
3. Initialize in `electron/main.cjs` behind a safe `try/catch` so non-Steam builds keep running:
   ```js
   const steamworks = require('steamworks.js');
   const client = steamworks.init(YOUR_APP_ID);
   ipcMain.on('ridge9:unlock-achievement', (_e, id) => {
     try { client.achievement.activate(id); } catch {}
   });
   ```
4. Suggested Achievement IDs:
   - `FIRST_WATCH` — Complete the Sunset Tutorial
   - `CLEAR_NIGHT_S` — Earn Grade S on Night 1 — Clear Watch
   - `STORM_SURVIVOR` — Survive Night 3 — Storm Watch until 06:00 AM
   - `STALKER_DENIED` — Pause the Stalking Figure with the searchlight
   - `POWER_TECH` — Restore the breaker panel during a Power Surge
   - `NO_FALSE_ALARMS` — Finish any night shift with 0 false alarms
   - `ENDLESS_VETERAN` — Report 10 threats in Endless Shift

---

## 4. Steam Store Page & Launch Checklist

### Valve AI-Tool Disclosure Note
- **Code assistance** (using AI coding assistants to write TypeScript/GLSL/build scripts) does not require player-facing AI content disclosure under current Valve guidelines.
- **Disclose accurately** if you ship any AI-generated player-facing assets (capsule art, textures, voiceovers, or `.ogg` music/audio). Right now, Ridge 9 uses **100% procedural code geometry, textures, shaders, and Web Audio synthesis**.

### Store Capsules & Assets Required
- Header Capsule (`460×215`), Small Capsule (`231×87`), Main Capsule (`616×353`), Vertical Capsule (`374×448`)
- Library Hero (`3840×1240`), Library Logo (transparent PNG), Library Capsule (`600×900`)
- At least 5 clean `1920×1080` in-game screenshots (Golden Sunset, Moonlit Night + Searchlight, Red Cabin Window / Submerged Lights, Thermal Scope on Campfire, Storm Overcast rain + desk).

### 60-Second Trailer Shot List
1. `0:00–0:08` — Calm Golden Sunset pan from inside Ridge 9 over the lake & pines. Title card fades: **WATCH THE VALLEY.**
2. `0:08–0:18` — Dusk deepens to Moonlit Night; cabin desk lamp flickers ON; slow wooden footsteps onto the catwalk.
3. `0:18–0:28` — Right-click **Binoculars** zoom onto the North cabin — the windows suddenly shift **crimson red**.
4. `0:28–0:38` — Quick **Thermal Scope (`T`)** sweep revealing a glowing white-hot campfire vs flickering dark anomaly; cut to **VHF Radio** transmit chirp.
5. `0:38–0:48` — **Storm Overcast** rainstorm, lightning flash illuminating West cliff ring, cabin breaker trips red, footsteps rushing inside to snap breaker `[E]`.
6. `0:48–0:55` — **Searchlight (`F`)** sweeping the dark ridge — brief freeze on the **Stalking Figure** — crickets cut to **dead silence**.
7. `0:55–1:00` — Smash cut to **RIDGE 9** logo + **Wishlist on Steam / Free Demo Available**.

### Free Demo Launch Strategy
- Ship **Sunset Tutorial + Night 1 — Clear Watch** as the free Steam Demo (ideal 15–25 min hook for horror/mystery streamers on YouTube & Twitch).
- Participate in **Steam Next Fest** once trailer, 5+ screenshots, and Steamworks achievements are locked.
- Include a subtle `Wishlist` button only on the Demo build's end screen.
