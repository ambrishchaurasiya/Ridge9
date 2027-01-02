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

export interface MainMenuController {
  setVisible: (visible: boolean) => void;
  refreshRecords: () => void;
  getSelectedSeed: () => string;
  dispose: () => void;
}

export interface MainMenuCallbacks {
  onStartShift: (shiftId: ShiftId, worldSeed: string) => void;
  onContinueShift?: () => void;
  onOpenSettings: () => void;
  onQuitDesktop?: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

/**
 * Editorial Steam-grade Main Menu (Firewatch / The Long Dark / Valheim minimalism):
 * Left-aligned typography resting lightly over the unobstructed live sunlit valley.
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

  nav.append(continueBtn, newShiftBtn, settingsBtn);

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

  // Sleek Shift Picker drawer + World Seed control
  const shiftDrawer = document.createElement('div');
  shiftDrawer.className = 'steam-shift-picker hidden';
  shiftDrawer.id = 'shift-select-panel';

  const seedBox = document.createElement('div');
  seedBox.className = 'steam-seed-row';
  seedBox.style.cssText = 'display:flex;gap:8px;align-items:center;margin:0 0 12px 0;';
  seedBox.innerHTML = `
    <label for="world-seed-input" style="font:500 10px 'IBM Plex Mono',monospace;letter-spacing:0.14em;color:rgba(240,224,196,0.72);white-space:nowrap;">WORLD SEED</label>
    <input id="world-seed-input" type="text" maxlength="18" value="${DEFAULT_WORLD_SEED}" spellcheck="false" autocomplete="off"
      style="flex:1;min-width:0;padding:6px 9px;background:rgba(12,17,22,0.72);border:1px solid rgba(235,208,166,0.32);border-radius:3px;color:#fff2d8;font:500 12px 'IBM Plex Mono',monospace;letter-spacing:0.08em;text-transform:uppercase;outline:none;" />
    <button type="button" id="world-seed-random-btn"
      style="padding:6px 10px;background:rgba(232,179,109,0.14);border:1px solid rgba(232,179,109,0.45);border-radius:3px;color:#ffdca8;font:500 10px 'IBM Plex Mono',monospace;letter-spacing:0.12em;cursor:pointer;">RANDOM</button>
  `;
  const seedInput = seedBox.querySelector('#world-seed-input') as HTMLInputElement;
  const seedRandBtn = seedBox.querySelector('#world-seed-random-btn') as HTMLButtonElement;
  seedInput.addEventListener('click', (e) => e.stopPropagation());
  seedInput.addEventListener('keydown', (e) => e.stopPropagation());
  bindAudio(seedRandBtn);
  seedRandBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    seedInput.value = generateRandomSeed();
  });

  const pickerHeader = document.createElement('div');
  pickerHeader.className = 'steam-picker-kicker';
  pickerHeader.textContent = 'SELECT WATCH SHIFT';
  shiftDrawer.append(seedBox, pickerHeader);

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
      const chosenSeed = normalizeSeed(seedInput.value);
      seedInput.value = chosenSeed;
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

  newShiftBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    nav.classList.add('hidden');
    shiftDrawer.classList.remove('hidden');
  });
  backBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    shiftDrawer.classList.add('hidden');
    nav.classList.remove('hidden');
  });

  const recordLine = document.createElement('div');
  recordLine.className = 'steam-footer-meta';

  leftRail.append(titleWrap, nav, shiftDrawer, recordLine);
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
      recordLine.textContent = 'AMBRISOFT · BUILD 0.11.0';
    }
  };
  refreshRecords();

  return {
    setVisible(visible: boolean) {
      if (visible) {
        refreshRecords();
        shiftDrawer.classList.add('hidden');
        nav.classList.remove('hidden');
      }
      overlay.classList.toggle('hidden', !visible);
    },
    refreshRecords,
    getSelectedSeed: () => normalizeSeed(seedInput.value),
    dispose() {
      overlay.remove();
    },
  };
}
