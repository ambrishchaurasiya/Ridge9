import {
  SHIFT_DEFINITIONS,
  SHIFT_ORDER,
  formatClockFromMinutes,
  formatDuration,
  loadEndlessRecord,
  type ShiftId,
} from '../gameplay/shiftClock';
import { loadSavedGame } from '../gameplay/saveSystem';
import { DEFAULT_WORLD_SEED, generateRandomSeed, normalizeSeed } from '../world/seed';
import type { ExploreSpawnId, ExploreStartOptions } from './sandboxHud';

export interface MainMenuController {
  setVisible: (visible: boolean) => void;
  openExploreDrawer: () => void;
  refreshRecords: () => void;
  getSelectedSeed: () => string;
  dispose: () => void;
}

export interface MainMenuCallbacks {
  onStartShift: (shiftId: ShiftId, worldSeed: string) => void;
  onStartExplore: (opts: ExploreStartOptions) => void;
  onContinueShift?: () => void;
  onOpenSettings: () => void;
  onQuitDesktop?: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

/**
 * Editorial Steam-grade Main Menu (Firewatch / The Long Dark / Valheim minimalism):
 * Left-aligned frameless navigation resting lightly over the live sunlit valley,
 * with a prominent EXPLORE free-roam sandbox button right beside NEW SHIFT.
 */
export function createMainMenu(
  container: HTMLElement,
  callbacks: MainMenuCallbacks,
): MainMenuController {
  const overlay = document.createElement('div');
  overlay.className = 'entry-overlay steam-menu';
  overlay.id = 'entry-overlay';

  const leftRail = document.createElement('div');
  leftRail.className = 'steam-menu-rail';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'steam-title-wrap';
  titleWrap.innerHTML = `
    <div class="steam-eyebrow">SECTOR 9 LOOKOUT STATION</div>
    <h1 class="steam-title">RIDGE 9</h1>
    <div class="steam-subtitle">LAST SHIFT OF THE SEASON</div>
  `;

  // Primary frameless navigation buttons
  const nav = document.createElement('nav');
  nav.className = 'steam-nav';
  nav.id = 'steam-main-nav';

  const bindAudio = (el: HTMLElement) => {
    el.addEventListener('mouseenter', () => callbacks.onUiHover?.());
    el.addEventListener('click', () => callbacks.onUiClick?.());
  };

  const continueBtn = document.createElement('button');
  continueBtn.type = 'button';
  continueBtn.id = 'menu-continue-btn';
  continueBtn.className = 'steam-nav-btn steam-nav-accent hidden';
  continueBtn.innerHTML = `<span class="steam-nav-label">CONTINUE</span><span class="steam-nav-meta" id="menu-continue-meta"></span>`;
  bindAudio(continueBtn);
  continueBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onContinueShift?.();
  });

  const exploreBtn = document.createElement('button');
  exploreBtn.type = 'button';
  exploreBtn.id = 'menu-explore-btn';
  exploreBtn.className = 'steam-nav-btn steam-nav-accent';
  exploreBtn.innerHTML = `<span class="steam-nav-label">EXPLORE</span><span class="steam-nav-meta">FREE-ROAM SANDBOX</span>`;
  bindAudio(exploreBtn);

  const newShiftBtn = document.createElement('button');
  newShiftBtn.type = 'button';
  newShiftBtn.id = 'menu-newshift-btn';
  newShiftBtn.className = 'steam-nav-btn';
  newShiftBtn.innerHTML = `<span class="steam-nav-label">NEW SHIFT</span>`;
  bindAudio(newShiftBtn);

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.id = 'menu-settings-btn';
  settingsBtn.className = 'steam-nav-btn';
  settingsBtn.innerHTML = `<span class="steam-nav-label">SETTINGS</span>`;
  bindAudio(settingsBtn);
  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onOpenSettings();
  });

  nav.append(continueBtn, exploreBtn, newShiftBtn, settingsBtn);

  if (window.ridge9Desktop?.isElectron && callbacks.onQuitDesktop) {
    const quitBtn = document.createElement('button');
    quitBtn.type = 'button';
    quitBtn.id = 'menu-quit-btn';
    quitBtn.className = 'steam-nav-btn steam-nav-quit';
    quitBtn.innerHTML = `<span class="steam-nav-label">QUIT</span>`;
    bindAudio(quitBtn);
    quitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onQuitDesktop?.();
    });
    nav.appendChild(quitBtn);
  }

  // Helper to build a sleek seed row shared across Shift & Explore drawers
  const makeSeedRow = (inputId: string, randId: string) => {
    const box = document.createElement('div');
    box.className = 'steam-seed-row';
    box.style.cssText = 'display:flex;gap:8px;align-items:center;margin:0 0 12px 0;';
    box.innerHTML = `
      <label for="${inputId}" style="font:500 10px 'IBM Plex Mono',monospace;letter-spacing:0.14em;color:rgba(240,224,196,0.72);white-space:nowrap;">WORLD SEED</label>
      <input id="${inputId}" type="text" maxlength="18" value="${DEFAULT_WORLD_SEED}" spellcheck="false" autocomplete="off"
        style="flex:1;min-width:0;padding:6px 9px;background:rgba(12,17,22,0.72);border:1px solid rgba(235,208,166,0.32);border-radius:3px;color:#fff2d8;font:500 12px 'IBM Plex Mono',monospace;letter-spacing:0.08em;text-transform:uppercase;outline:none;" />
      <button type="button" id="${randId}"
        style="padding:6px 10px;background:rgba(232,179,109,0.14);border:1px solid rgba(232,179,109,0.45);border-radius:3px;color:#ffdca8;font:500 10px 'IBM Plex Mono',monospace;letter-spacing:0.12em;cursor:pointer;">RANDOM</button>
    `;
    const input = box.querySelector(`#${inputId}`) as HTMLInputElement;
    const rand = box.querySelector(`#${randId}`) as HTMLButtonElement;
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => e.stopPropagation());
    bindAudio(rand);
    rand.addEventListener('click', (e) => {
      e.stopPropagation();
      input.value = generateRandomSeed();
    });
    return { box, input };
  };

  // --- Shift Picker Drawer ---
  const shiftDrawer = document.createElement('div');
  shiftDrawer.className = 'steam-shift-picker hidden';
  shiftDrawer.id = 'shift-select-panel';
  const shiftSeed = makeSeedRow('world-seed-input', 'world-seed-random-btn');

  const pickerHeader = document.createElement('div');
  pickerHeader.className = 'steam-picker-kicker';
  pickerHeader.textContent = 'SELECT WATCH SHIFT';
  shiftDrawer.append(shiftSeed.box, pickerHeader);

  const listWrap = document.createElement('div');
  listWrap.className = 'steam-shift-list';
  for (const id of SHIFT_ORDER) {
    const def = SHIFT_DEFINITIONS[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `shift-btn-${id}`;
    btn.className = `steam-shift-item${id === 'tutorial' ? ' accent' : ''}`;
    btn.innerHTML = `
      <span class="steam-shift-title">${def.title}</span>
      <span class="steam-shift-sub">${def.subtitle}</span>
    `;
    bindAudio(btn);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const chosenSeed = normalizeSeed(shiftSeed.input.value);
      shiftSeed.input.value = chosenSeed;
      callbacks.onStartShift(id, chosenSeed);
    });
    listWrap.appendChild(btn);
  }
  shiftDrawer.appendChild(listWrap);

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.id = 'menu-back-btn';
  backBtn.className = 'steam-back-btn';
  backBtn.textContent = '← BACK';
  bindAudio(backBtn);
  shiftDrawer.appendChild(backBtn);

  // --- EXPLORE Free-Roam Setup Drawer ---
  const exploreDrawer = document.createElement('div');
  exploreDrawer.className = 'steam-shift-picker hidden';
  exploreDrawer.id = 'explore-setup-panel';
  const exploreSeed = makeSeedRow('explore-seed-input', 'explore-seed-random-btn');

  const expKicker = document.createElement('div');
  expKicker.className = 'steam-picker-kicker';
  expKicker.textContent = 'SPAWN LOCATION (+ 4×4 JEEP)';

  const spawnGrid = document.createElement('div');
  spawnGrid.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-bottom:12px;';
  let selectedSpawn: ExploreSpawnId = 'random';
  const spawnOptions: Array<{ id: ExploreSpawnId; title: string; sub: string }> = [
    { id: 'random', title: 'RANDOM SPOT', sub: 'Dry land + Jeep' },
    { id: 'watchtower', title: 'RIDGE 9 TOWER', sub: 'Classic core hub' },
    { id: 'snow', title: 'SNOW PEAKS', sub: 'High alpine ridge' },
    { id: 'swamp', title: 'SWAMP BOG', sub: 'Misty dead snags' },
    { id: 'lighthouse', title: 'LIGHTHOUSE', sub: 'Coastal headland' },
    { id: 'town', title: 'DESERT TOWN', sub: 'Abandoned street' },
  ];
  const spawnBtns = new Map<ExploreSpawnId, HTMLButtonElement>();
  const refreshSpawnStyles = () => {
    spawnBtns.forEach((btn, id) => {
      const act = id === selectedSpawn;
      btn.style.background = act ? 'rgba(232,179,109,0.22)' : 'rgba(12,17,22,0.58)';
      btn.style.borderColor = act ? 'rgba(232,179,109,0.85)' : 'rgba(235,208,166,0.20)';
    });
  };
  for (const sp of spawnOptions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = `explore-spawn-${sp.id}`;
    b.style.cssText = 'text-align:left;padding:8px 10px;border:1px solid rgba(235,208,166,0.20);border-radius:4px;background:rgba(12,17,22,0.58);color:#f4e6cc;cursor:pointer;font-family:"IBM Plex Mono",monospace;';
    b.innerHTML = `<div style="font-size:11px;font-weight:600;letter-spacing:0.06em;">${sp.title}</div><div style="font-size:9px;color:rgba(240,224,196,0.62);margin-top:2px;">${sp.sub}</div>`;
    bindAudio(b);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      selectedSpawn = sp.id;
      refreshSpawnStyles();
    });
    spawnBtns.set(sp.id, b);
    spawnGrid.appendChild(b);
  }
  refreshSpawnStyles();

  const hazardLabel = document.createElement('label');
  hazardLabel.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 10px;margin-bottom:12px;border:1px solid rgba(235,208,166,0.20);border-radius:4px;background:rgba(12,17,22,0.5);font:500 10px "IBM Plex Mono",monospace;letter-spacing:0.12em;color:#e8d7b9;cursor:pointer;';
  const hazardText = document.createElement('span');
  hazardText.textContent = 'SURVIVAL HAZARDS (WARMTH / FUEL)';
  const hazardChk = document.createElement('input');
  hazardChk.type = 'checkbox';
  hazardChk.id = 'explore-hazards-toggle';
  hazardChk.checked = false;
  hazardChk.style.accentColor = '#e8b36d';
  hazardChk.addEventListener('click', (e) => e.stopPropagation());
  hazardLabel.append(hazardText, hazardChk);

  const enterExploreBtn = document.createElement('button');
  enterExploreBtn.type = 'button';
  enterExploreBtn.id = 'explore-enter-btn';
  enterExploreBtn.className = 'steam-shift-item accent';
  enterExploreBtn.style.cssText = 'width:100%;text-align:center;margin-bottom:8px;padding:11px 14px;background:rgba(232,179,109,0.24);border-color:rgba(232,179,109,0.78);';
  enterExploreBtn.innerHTML = `<span class="steam-shift-title" style="letter-spacing:0.16em;">ENTER EXPLORE WORLD</span><span class="steam-shift-sub">NO STORY · NO TIMER · PRESS [X] FOR TIME & WEATHER</span>`;
  bindAudio(enterExploreBtn);
  enterExploreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const chosenSeed = normalizeSeed(exploreSeed.input.value);
    exploreSeed.input.value = chosenSeed;
    shiftSeed.input.value = chosenSeed;
    callbacks.onStartExplore({
      seed: chosenSeed,
      spawn: selectedSpawn,
      survivalHazards: hazardChk.checked,
    });
  });

  const exploreBackBtn = document.createElement('button');
  exploreBackBtn.type = 'button';
  exploreBackBtn.id = 'explore-back-btn';
  exploreBackBtn.className = 'steam-back-btn';
  exploreBackBtn.textContent = '← BACK';
  bindAudio(exploreBackBtn);

  exploreDrawer.append(exploreSeed.box, expKicker, spawnGrid, hazardLabel, enterExploreBtn, exploreBackBtn);

  const showNav = () => {
    shiftDrawer.classList.add('hidden');
    exploreDrawer.classList.add('hidden');
    nav.classList.remove('hidden');
  };
  const showExplore = () => {
    nav.classList.add('hidden');
    shiftDrawer.classList.add('hidden');
    exploreSeed.input.value = normalizeSeed(shiftSeed.input.value);
    exploreDrawer.classList.remove('hidden');
  };
  exploreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showExplore();
  });
  newShiftBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    nav.classList.add('hidden');
    exploreDrawer.classList.add('hidden');
    shiftDrawer.classList.remove('hidden');
  });
  backBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showNav();
  });
  exploreBackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showNav();
  });

  const recordLine = document.createElement('div');
  recordLine.className = 'steam-footer-meta';

  leftRail.append(titleWrap, nav, shiftDrawer, exploreDrawer, recordLine);
  overlay.appendChild(leftRail);
  container.appendChild(overlay);

  const continueMeta = continueBtn.querySelector('#menu-continue-meta') as HTMLElement;

  const refreshRecords = () => {
    const save = loadSavedGame();
    if (save && callbacks.onContinueShift) {
      const def = SHIFT_DEFINITIONS[save.shiftId];
      const timeLabel = formatClockFromMinutes(save.inGameMinutes);
      const seedTag = save.worldSeed ? ` · ${save.worldSeed}` : '';
      continueMeta.textContent = `${def.title.toUpperCase()} · ${timeLabel}${seedTag}`;
      continueBtn.classList.remove('hidden');
    } else {
      continueBtn.classList.add('hidden');
    }

    const rec = loadEndlessRecord();
    if (rec.bestSeconds > 0 || rec.bestReports > 0) {
      recordLine.textContent = `ENDLESS RECORD · ${formatDuration(rec.bestSeconds)} · ${rec.bestReports} REPORTS`;
    } else {
      recordLine.textContent = 'AMBRISOFT · BUILD 0.14.0';
    }
  };
  refreshRecords();

  return {
    setVisible(visible: boolean) {
      if (visible) {
        refreshRecords();
        showNav();
      }
      overlay.classList.toggle('hidden', !visible);
    },
    openExploreDrawer: showExplore,
    refreshRecords,
    getSelectedSeed: () => normalizeSeed(shiftSeed.input.value),
    dispose() {
      overlay.remove();
    },
  };
}
