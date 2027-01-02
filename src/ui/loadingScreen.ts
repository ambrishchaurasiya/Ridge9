export interface LoadingScreenController {
  setProgress: (progress01: number, label: string) => void;
  hide: () => void;
  dispose: () => void;
}

/**
 * Sleek minimal editorial loading screen matching Milestone 9's Steam UI.
 * Displays while CC0 scanned textures, 1K HDRIs, and glTF props initialize,
 * then fades cleanly into the sunlit live Main Menu.
 */
export function createLoadingScreen(container: HTMLElement): LoadingScreenController {
  const wrap = document.createElement('div');
  wrap.className = 'r9-loading-screen';
  wrap.id = 'r9-loading-screen';
  wrap.innerHTML = `
    <div class="r9-loading-inner">
      <div class="r9-loading-eyebrow">SECTOR 9 LOOKOUT STATION</div>
      <div class="r9-loading-title">RIDGE 9</div>
      <div class="r9-loading-track">
        <div class="r9-loading-fill" id="r9-loading-fill"></div>
      </div>
      <div class="r9-loading-label" id="r9-loading-label">Loading PBR Surfaces…</div>
    </div>
  `;
  container.appendChild(wrap);

  const fillEl = wrap.querySelector('#r9-loading-fill') as HTMLElement;
  const labelEl = wrap.querySelector('#r9-loading-label') as HTMLElement;

  return {
    setProgress(progress01: number, label: string) {
      const pct = Math.max(0, Math.min(100, progress01 * 100));
      fillEl.style.width = `${pct.toFixed(1)}%`;
      labelEl.textContent = `${label} (${Math.round(pct)}%)`;
    },
    hide() {
      wrap.classList.add('fade-out');
      window.setTimeout(() => {
        wrap.classList.add('hidden');
      }, 420);
    },
    dispose() {
      wrap.remove();
    },
  };
}
