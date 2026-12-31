import {
  SHIFT_DEFINITIONS,
  SHIFT_ORDER,
  formatClockFromMinutes,
  formatDuration,
  loadEndlessRecord,
  type ShiftId,
} from '../gameplay/shiftClock';
import { loadSavedGame } from '../gameplay/saveSystem';

export interface MainMenuController {
  setVisible: (visible: boolean) => void;
  refreshRecords: () => void;
  dispose: () => void;
}

export interface MainMenuCallbacks {
  onStartShift: (shiftId: ShiftId) => void;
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

  // Sleek Shift Picker drawer (swaps cleanly in place of main nav)
  const shiftDrawer = document.createElement('div');
  shiftDrawer.className = 'steam-shift-picker hidden';
  shiftDrawer.id = 'shift-select-panel';

  const pickerHeader = document.createElement('div');
  pickerHeader.className = 'steam-picker-kicker';
  pickerHeader.textContent = 'SELECT WATCH SHIFT';
  shiftDrawer.appendChild(pickerHeader);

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
      callbacks.onStartShift(id);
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
      continueMeta.textContent = `${def.title.toUpperCase()} · ${timeLabel}`;
      continueBtn.classList.remove('hidden');
    } else {
      continueBtn.classList.add('hidden');
    }

    const rec = loadEndlessRecord();
    if (rec.bestSeconds > 0 || rec.bestReports > 0) {
      recordLine.textContent = `ENDLESS RECORD · ${formatDuration(rec.bestSeconds)} · ${rec.bestReports} REPORTS`;
    } else {
      recordLine.textContent = 'AMBRISOFT · BUILD 0.8.0';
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
    dispose() {
      overlay.remove();
    },
  };
}
