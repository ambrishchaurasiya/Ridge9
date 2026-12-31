export interface SummaryStats {
  shiftTitle: string;
  correct: number;
  missed: number;
  falseAlarms: number;
  grade: 'S' | 'A' | 'B' | 'C';
  hasNextShift: boolean;
  notesFound?: number;
  totalNotes?: number;
  isTrueEnding?: boolean;
  dawnSubtitle?: string;
}

export interface GameOverlaysController {
  isAnyOpen: () => boolean;
  isPauseOpen: () => boolean;
  showPause: () => void;
  hidePause: () => void;
  showSummary: (stats: SummaryStats) => void;
  showFail: (reason: string, correct: number, survivalStr: string, replacedEntry?: string) => void;
  hideEndScreens: () => void;
  dispose: () => void;
}

export function createGameOverlays(
  container: HTMLElement,
  callbacks: {
    onResume: () => void;
    onSaveGame: () => void;
    onOpenSettings: () => void;
    onRestart: () => void;
    onNextShift: () => void;
    onReturnMenu: () => void;
    onQuitDesktop?: () => void;
  },
): GameOverlaysController {
  const showQuit = Boolean(window.ridge9Desktop?.isElectron && callbacks.onQuitDesktop);

  // 1. Pause Menu (Esc)
  const pauseWrap = document.createElement('div');
  pauseWrap.className = 'modal-overlay hidden';
  pauseWrap.id = 'pause-overlay';
  pauseWrap.innerHTML = `
    <div class="status-card">
      <div class="modal-kicker">RIDGE 9 • SHIFT PAUSED</div>
      <div class="modal-title" style="margin-bottom:14px;">PAUSED</div>
      <div class="pause-controls-list">
        <span>WASD</span> Move &nbsp;·&nbsp; <span>SHIFT</span> Sprint &nbsp;·&nbsp; <span>C</span> Crouch &nbsp;·&nbsp; <span>SPACE</span> Jump<br/>
        <span>RMB</span> Binoculars &nbsp;·&nbsp; <span>T</span> Thermal &nbsp;·&nbsp; <span>F</span> Searchlight<br/>
        <span>R</span> Radio &nbsp;·&nbsp; <span>M</span> Sector Map &nbsp;·&nbsp; <span>E</span> Interact
      </div>
      <div class="status-btn-stack">
        <button type="button" class="entry-btn" id="pause-resume-btn">Resume</button>
        <button type="button" class="secondary-btn pause-save-btn" id="pause-save-btn">Save Game</button>
        <button type="button" class="secondary-btn" id="pause-settings-btn">Settings</button>
        <button type="button" class="secondary-btn" id="pause-restart-btn">Restart Shift</button>
        <button type="button" class="secondary-btn" id="pause-menu-btn">Main Menu</button>
        ${showQuit ? '<button type="button" class="secondary-btn menu-quit-btn" id="pause-quit-btn">Quit to Desktop</button>' : ''}
      </div>
    </div>
  `;

  // 2. Shift Complete Summary (06:00 AM Dawn!)
  const summaryWrap = document.createElement('div');
  summaryWrap.className = 'modal-overlay hidden';
  summaryWrap.id = 'summary-overlay';

  // 3. Fail / Blackout Screen
  const failWrap = document.createElement('div');
  failWrap.className = 'modal-overlay fail-blackout hidden';
  failWrap.id = 'fail-overlay';

  container.append(pauseWrap, summaryWrap, failWrap);

  pauseWrap.querySelector('#pause-resume-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onResume();
  });
  pauseWrap.querySelector('#pause-save-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onSaveGame();
  });
  pauseWrap.querySelector('#pause-settings-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onOpenSettings();
  });
  pauseWrap.querySelector('#pause-restart-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onRestart();
  });
  pauseWrap.querySelector('#pause-menu-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onReturnMenu();
  });
  pauseWrap.querySelector('#pause-quit-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onQuitDesktop?.();
  });

  let pauseOpen = false;
  let endOpen = false;

  const showPause = () => {
    pauseOpen = true;
    pauseWrap.classList.remove('hidden');
  };
  const hidePause = () => {
    pauseOpen = false;
    pauseWrap.classList.add('hidden');
  };

  const hideEndScreens = () => {
    endOpen = false;
    summaryWrap.classList.add('hidden');
    failWrap.classList.add('hidden');
  };

  const showSummary = (stats: SummaryStats) => {
    pauseOpen = false;
    endOpen = true;
    pauseWrap.classList.add('hidden');
    failWrap.classList.add('hidden');
    const notesTotal = stats.totalNotes ?? 4;
    const notesFound = stats.notesFound ?? 0;
    const trueBanner = stats.isTrueEnding
      ? '<div class="ending-true-badge">★ TRUE ENDING — THE WHOLE TRUTH ★</div>'
      : '';
    const dawnLine = stats.dawnSubtitle
      ? `<p class="ending-quote">"${stats.dawnSubtitle}"</p>`
      : '';
    summaryWrap.innerHTML = `
      <div class="status-card${stats.isTrueEnding ? ' true-ending-card' : ''}">
        <div class="modal-kicker">06:00 AM • DAWN RELIEF ARRIVED</div>
        <div class="modal-title">${stats.shiftTitle}</div>
        ${trueBanner}
        <div class="grade-badge grade-${stats.grade.toLowerCase()}">${stats.grade}</div>
        ${dawnLine}
        <div class="summary-stats-grid" style="grid-template-columns:repeat(4,1fr);">
          <div><span class="stat-val">${stats.correct}</span><span class="stat-lbl">CORRECT</span></div>
          <div><span class="stat-val">${stats.missed}</span><span class="stat-lbl">MISSED</span></div>
          <div><span class="stat-val">${stats.falseAlarms}</span><span class="stat-lbl">FALSE</span></div>
          <div><span class="stat-val">${notesFound}/${notesTotal}</span><span class="stat-lbl">NOTES</span></div>
        </div>
        <div class="status-btn-stack">
          ${stats.hasNextShift ? '<button type="button" class="entry-btn" id="summary-next-btn">Next Shift</button>' : ''}
          <button type="button" class="secondary-btn" id="summary-retry-btn">Replay Shift</button>
          <button type="button" class="secondary-btn" id="summary-menu-btn">Main Menu</button>
        </div>
      </div>
    `;
    summaryWrap.querySelector('#summary-next-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onNextShift();
    });
    summaryWrap.querySelector('#summary-retry-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onRestart();
    });
    summaryWrap.querySelector('#summary-menu-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onReturnMenu();
    });
    summaryWrap.classList.remove('hidden');
  };

  const showFail = (reason: string, correct: number, survivalStr: string, replacedEntry?: string) => {
    pauseOpen = false;
    endOpen = true;
    pauseWrap.classList.add('hidden');
    summaryWrap.classList.add('hidden');
    const replacedHtml = replacedEntry
      ? `<div class="replaced-note-scrap"><div class="replaced-scrap-lbl">NOTE 1 — NEW ENTRY FOUND ON DESK</div>${replacedEntry}</div>`
      : '';
    failWrap.innerHTML = `
      <div class="status-card fail-card">
        <div class="modal-kicker fail-kicker">SHIFT LOST • REPLACED ENDING</div>
        <div class="modal-title fail-title">${replacedEntry ? 'CONTACT REPLACED' : 'CONTACT TERMINATED'}</div>
        <p class="fail-reason">${reason}</p>
        ${replacedHtml}
        <div class="summary-stats-grid" style="grid-template-columns:1fr 1fr;">
          <div><span class="stat-val">${correct}</span><span class="stat-lbl">CONFIRMED</span></div>
          <div><span class="stat-val">${survivalStr}</span><span class="stat-lbl">DURATION</span></div>
        </div>
        <div class="status-btn-stack">
          <button type="button" class="entry-btn" id="fail-retry-btn">Retry Shift</button>
          <button type="button" class="secondary-btn" id="fail-menu-btn">Return to Menu</button>
        </div>
      </div>
    `;
    failWrap.querySelector('#fail-retry-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onRestart();
    });
    failWrap.querySelector('#fail-menu-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onReturnMenu();
    });
    failWrap.classList.remove('hidden');
  };

  return {
    isAnyOpen: () => pauseOpen || endOpen,
    isPauseOpen: () => pauseOpen,
    showPause,
    hidePause,
    showSummary,
    showFail,
    hideEndScreens,
    dispose() {
      pauseWrap.remove();
      summaryWrap.remove();
      failWrap.remove();
    },
  };
}
