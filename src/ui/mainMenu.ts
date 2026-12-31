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
}

export function createMainMenu(
  container: HTMLElement,
  callbacks: MainMenuCallbacks,
): MainMenuController {
  const overlay = document.createElement('div');
  overlay.className = 'entry-overlay';
  overlay.id = 'entry-overlay';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'entry-title-wrap';
  const title = document.createElement('h1');
  title.className = 'entry-title';
  title.textContent = 'RIDGE 9';
  const tagline = document.createElement('div');
  tagline.className = 'entry-tagline';
  tagline.textContent = 'FIRE LOOKOUT • SECTOR WATCH';
  titleWrap.append(title, tagline);

  const shiftPanel = document.createElement('div');
  shiftPanel.className = 'shift-select-panel';
  shiftPanel.id = 'shift-select-panel';

  const continueBtn = document.createElement('button');
  continueBtn.type = 'button';
  continueBtn.id = 'menu-continue-btn';
  continueBtn.className = 'entry-btn menu-continue-btn hidden';
  continueBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onContinueShift?.();
  });

  const recordLine = document.createElement('div');
  recordLine.className = 'shift-record-line';

  const buttonsWrap = document.createElement('div');
  buttonsWrap.className = 'shift-grid';

  for (const id of SHIFT_ORDER) {
    const def = SHIFT_DEFINITIONS[id];
    const btn = document.createElement('button');
    btn.className = `shift-card${id === 'tutorial' ? ' shift-card-accent' : ''}`;
    btn.id = `shift-btn-${id}`;
    btn.type = 'button';
    btn.innerHTML = `
      <span class="shift-card-title">${def.title}</span>
      <span class="shift-card-sub">${def.subtitle}</span>
    `;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onStartShift(id);
    });
    buttonsWrap.appendChild(btn);
  }

  const actionsRow = document.createElement('div');
  actionsRow.className = 'menu-utility-row';

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.id = 'menu-settings-btn';
  settingsBtn.className = 'menu-util-btn';
  settingsBtn.textContent = 'SETTINGS';
  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onOpenSettings();
  });
  actionsRow.appendChild(settingsBtn);

  // Only show QUIT on Electron desktop builds
  if (window.ridge9Desktop?.isElectron && callbacks.onQuitDesktop) {
    const quitBtn = document.createElement('button');
    quitBtn.type = 'button';
    quitBtn.id = 'menu-quit-btn';
    quitBtn.className = 'menu-util-btn menu-quit-btn';
    quitBtn.textContent = 'QUIT';
    quitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onQuitDesktop?.();
    });
    actionsRow.appendChild(quitBtn);
  }

  const hints = document.createElement('div');
  hints.className = 'entry-controls';
  hints.innerHTML =
    '<span>WASD</span> Move &nbsp;·&nbsp; <span>SHIFT</span> Sprint &nbsp;·&nbsp; <span>C</span> Crouch &nbsp;·&nbsp; <span>RMB</span> Binoculars &nbsp;·&nbsp; <span>R</span> Radio &nbsp;·&nbsp; <span>E</span> Interact';

  shiftPanel.append(continueBtn, buttonsWrap, actionsRow, recordLine, hints);
  overlay.append(titleWrap, shiftPanel);
  container.appendChild(overlay);

  const refreshRecords = () => {
    const save = loadSavedGame();
    if (save && callbacks.onContinueShift) {
      const def = SHIFT_DEFINITIONS[save.shiftId];
      const timeLabel = formatClockFromMinutes(save.inGameMinutes);
      continueBtn.textContent = `CONTINUE SHIFT — ${def.title.toUpperCase()} (${timeLabel})`;
      continueBtn.classList.remove('hidden');
    } else {
      continueBtn.classList.add('hidden');
    }

    const rec = loadEndlessRecord();
    if (rec.bestSeconds > 0 || rec.bestReports > 0) {
      recordLine.textContent = `ENDLESS BEST: ${formatDuration(rec.bestSeconds)} • ${rec.bestReports} REPORTS`;
    } else {
      recordLine.textContent = 'SELECT A SHIFT TO BEGIN WATCH';
    }
  };
  refreshRecords();

  return {
    setVisible(visible: boolean) {
      if (visible) refreshRecords();
      overlay.classList.toggle('hidden', !visible);
    },
    refreshRecords,
    dispose() {
      overlay.remove();
    },
  };
}
