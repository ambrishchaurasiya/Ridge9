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
  setSeedLabel: (seed: string) => void;
  setPauseMode: (mode: 'career' | 'explore', hasActiveJob: boolean) => void;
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
    onUnstuck?: () => void;
    onCancelJob?: () => void;
    onOpenSettings: () => void;
    onRestart: () => void;
    onNextShift: () => void;
    onReturnMenu: () => void;
    onQuitDesktop?: () => void;
    onUiHover?: () => void;
    onUiClick?: () => void;
  },
): GameOverlaysController {
  const showQuit = Boolean(window.ridge9Desktop?.isElectron && callbacks.onQuitDesktop);

  // 1. Pause Menu (Esc)
  const pauseWrap = document.createElement('div');
  pauseWrap.className = 'modal-overlay hidden';
  pauseWrap.id = 'pause-overlay';
  pauseWrap.innerHTML = `
    <div class="status-card">
      <div class="modal-kicker">RIDGE 9 • <span id="pause-mode-badge">CAREER PAUSED</span> · <span id="pause-seed-badge">SEED: RIDGE9</span></div>
      <div class="modal-title" style="margin-bottom:14px;">PAUSED</div>
      <div class="pause-controls-list">
        <span>WASD</span> Move/Drive &nbsp;·&nbsp; <span>SHIFT</span> Sprint &nbsp;·&nbsp; <span>C</span> Crouch &nbsp;·&nbsp; <span>SPACE</span> Jump<br/>
        <span>J</span> Job Board &nbsp;·&nbsp; <span>U</span> Garage &nbsp;·&nbsp; <span>M</span> World Atlas<br/>
        <span>F</span> Light &nbsp;·&nbsp; <span>RMB</span> Binoculars &nbsp;·&nbsp; <span>E</span> Interact
      </div>
      <div class="status-btn-stack">
        <button type="button" class="entry-btn" id="pause-resume-btn">Resume</button>
        <button type="button" class="secondary-btn pause-save-btn" id="pause-save-btn">Save Game</button>
        <button type="button" class="secondary-btn hidden" id="pause-cancel-job-btn">Cancel Job / Return to Garage</button>
        <button type="button" class="secondary-btn" id="pause-unstuck-btn">Unstuck — Return to Tower</button>
        <button type="button" class="secondary-btn" id="pause-settings-btn">Settings</button>
        <button type="button" class="secondary-btn" id="pause-restart-btn">Restart</button>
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

  const wirePauseBtn = (sel: string, fn: () => void) => {
    const el = pauseWrap.querySelector(sel);
    if (!el) return;
    el.addEventListener('mouseenter', () => callbacks.onUiHover?.());
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      fn();
    });
  };
  wirePauseBtn('#pause-resume-btn', callbacks.onResume);
  wirePauseBtn('#pause-save-btn', callbacks.onSaveGame);
  wirePauseBtn('#pause-cancel-job-btn', () => callbacks.onCancelJob?.());
  wirePauseBtn('#pause-unstuck-btn', () => callbacks.onUnstuck?.());
  wirePauseBtn('#pause-settings-btn', callbacks.onOpenSettings);
  wirePauseBtn('#pause-restart-btn', callbacks.onRestart);
  wirePauseBtn('#pause-menu-btn', callbacks.onReturnMenu);
  wirePauseBtn('#pause-quit-btn', () => callbacks.onQuitDesktop?.());
  const pauseSeedBadge = pauseWrap.querySelector('#pause-seed-badge') as HTMLElement | null;
  const pauseModeBadge = pauseWrap.querySelector('#pause-mode-badge') as HTMLElement | null;
  const cancelJobBtn = pauseWrap.querySelector('#pause-cancel-job-btn') as HTMLButtonElement | null;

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
    setSeedLabel(seed: string) {
      if (pauseSeedBadge) pauseSeedBadge.textContent = `SEED: ${seed}`;
    },
    setPauseMode(mode: 'career' | 'explore', hasActiveJob: boolean) {
      if (pauseModeBadge) pauseModeBadge.textContent = mode === 'explore' ? 'EXPLORE SANDBOX' : 'CAREER PAUSED';
      if (cancelJobBtn) cancelJobBtn.classList.toggle('hidden', !(mode === 'career' && hasActiveJob));
    },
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
