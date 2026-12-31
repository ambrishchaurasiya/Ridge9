import {
  ANISOTROPY_ORDER,
  DRAW_DISTANCE_ORDER,
  QUALITY_ORDER,
  QUALITY_PRESET_SPECS,
  type AnisotropyLevel,
  type DrawDistanceTier,
  type Ridge9Settings,
} from '../engine/settings';
import type { QualityTier } from '../engine/postProcessing';

export interface SettingsOverlayController {
  isOpen: () => boolean;
  open: (current: Ridge9Settings) => void;
  close: () => void;
  syncValues: (current: Ridge9Settings) => void;
  dispose: () => void;
}

export interface SettingsOverlayCallbacks {
  onChange: (next: Ridge9Settings) => void;
  onReset: () => Ridge9Settings;
  onToggleFullscreen: () => void;
  onClose: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

/**
 * Clean Steam-grade Settings & Controls modal accessible from both Main Menu and Pause Menu.
 * Groups Graphics Quality, Draw Distance, Anisotropic Filtering, Audio Mix, Controls & Display.
 */
export function createSettingsOverlay(
  container: HTMLElement,
  initial: Ridge9Settings,
  callbacks: SettingsOverlayCallbacks,
): SettingsOverlayController {
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay hidden';
  wrap.id = 'settings-overlay';

  let openState = false;
  let state: Ridge9Settings = { ...initial };

  const card = document.createElement('div');
  card.className = 'settings-card';
  card.innerHTML = `
    <div class="modal-header">
      <div>
        <div class="modal-kicker">RIDGE 9 • SYSTEM PREFERENCES</div>
        <div class="modal-title">SETTINGS</div>
      </div>
      <button type="button" class="modal-close-btn" id="settings-close-btn">ESC</button>
    </div>

    <div class="settings-grid">
      <div class="settings-col">
        <div class="settings-section-label">GRAPHICS QUALITY</div>
        <div class="quality-row" id="settings-quality-row"></div>

        <div class="settings-section-label" style="margin-top:6px;">DRAW DISTANCE</div>
        <div class="quality-row" id="settings-drawdist-row"></div>

        <div class="settings-section-label" style="margin-top:6px;">ANISOTROPIC FILTERING</div>
        <div class="quality-row" id="settings-aniso-row"></div>

        <div class="settings-section-label" style="margin-top:8px;">AUDIO MIX</div>
        <div class="settings-slider-row">
          <span class="settings-lbl">Master</span>
          <input type="range" min="0" max="100" step="1" id="set-master" class="settings-range"/>
          <span class="settings-val" id="val-master">72%</span>
        </div>
        <div class="settings-slider-row">
          <span class="settings-lbl">Ambience</span>
          <input type="range" min="0" max="100" step="1" id="set-ambience" class="settings-range"/>
          <span class="settings-val" id="val-ambience">85%</span>
        </div>
        <div class="settings-slider-row">
          <span class="settings-lbl">SFX</span>
          <input type="range" min="0" max="100" step="1" id="set-sfx" class="settings-range"/>
          <span class="settings-val" id="val-sfx">90%</span>
        </div>
        <div class="settings-toggle-row">
          <span class="settings-lbl">Mute Audio (V)</span>
          <button type="button" class="toggle-chip" id="set-mute-btn">OFF</button>
        </div>
      </div>

      <div class="settings-col">
        <div class="settings-section-label">CONTROLS &amp; DISPLAY</div>
        <div class="settings-slider-row">
          <span class="settings-lbl">Sensitivity</span>
          <input type="range" min="0.4" max="2.2" step="0.05" id="set-sens" class="settings-range"/>
          <span class="settings-val" id="val-sens">1.00×</span>
        </div>
        <div class="settings-slider-row">
          <span class="settings-lbl">Brightness</span>
          <input type="range" min="0.8" max="1.3" step="0.02" id="set-bright" class="settings-range"/>
          <span class="settings-val" id="val-bright">1.00</span>
        </div>
        <div class="settings-toggle-row">
          <span class="settings-lbl">Invert Y-Axis</span>
          <button type="button" class="toggle-chip" id="set-inverty-btn">OFF</button>
        </div>
        <div class="settings-toggle-row">
          <span class="settings-lbl">Display Mode</span>
          <button type="button" class="toggle-chip" id="set-fullscreen-btn">FULLSCREEN (F11)</button>
        </div>

        <div class="settings-section-label" style="margin-top:8px;">KEYBINDS</div>
        <div class="controls-ref-grid">
          <div><span>WASD</span> Move</div>
          <div><span>RMB</span> Binoculars</div>
          <div><span>F</span> Searchlight</div>
          <div><span>T</span> Thermal / NV</div>
          <div><span>R</span> VHF Radio</div>
          <div><span>M</span> Topo Map</div>
          <div><span>E</span> Interact / Jeep</div>
          <div><span>V</span> Mute Audio</div>
          <div><span>F11</span> Fullscreen</div>
          <div><span>ESC</span> Pause / Close</div>
        </div>
      </div>
    </div>

    <div class="settings-footer">
      <button type="button" class="secondary-btn settings-foot-btn" id="settings-reset-btn">Reset Defaults</button>
      <button type="button" class="entry-btn settings-foot-btn" id="settings-done-btn">Done</button>
    </div>
  `;

  wrap.appendChild(card);
  container.appendChild(wrap);

  const bindAudio = (el: HTMLElement) => {
    el.addEventListener('mouseenter', () => callbacks.onUiHover?.());
    el.addEventListener('click', () => callbacks.onUiClick?.());
  };

  const qualityRow = card.querySelector('#settings-quality-row') as HTMLElement;
  const qualityButtons = new Map<QualityTier, HTMLButtonElement>();
  for (const tier of QUALITY_ORDER) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quality-chip';
    b.id = `quality-chip-${tier}`;
    b.textContent = QUALITY_PRESET_SPECS[tier].label;
    bindAudio(b);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      state = { ...state, qualityTier: tier };
      syncUI();
      callbacks.onChange({ ...state });
    });
    qualityButtons.set(tier, b);
    qualityRow.appendChild(b);
  }

  const drawDistRow = card.querySelector('#settings-drawdist-row') as HTMLElement;
  const drawDistButtons = new Map<DrawDistanceTier, HTMLButtonElement>();
  for (const dd of DRAW_DISTANCE_ORDER) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quality-chip';
    b.id = `drawdist-chip-${dd}`;
    b.textContent = dd.toUpperCase();
    bindAudio(b);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      state = { ...state, drawDistance: dd };
      syncUI();
      callbacks.onChange({ ...state });
    });
    drawDistButtons.set(dd, b);
    drawDistRow.appendChild(b);
  }

  const anisoRow = card.querySelector('#settings-aniso-row') as HTMLElement;
  const anisoButtons = new Map<AnisotropyLevel, HTMLButtonElement>();
  for (const lv of ANISOTROPY_ORDER) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quality-chip';
    b.id = `aniso-chip-${lv}`;
    b.textContent = lv === 0 ? 'OFF' : `${lv}×`;
    bindAudio(b);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      state = { ...state, anisotropy: lv };
      syncUI();
      callbacks.onChange({ ...state });
    });
    anisoButtons.set(lv, b);
    anisoRow.appendChild(b);
  }

  const masterEl = card.querySelector('#set-master') as HTMLInputElement;
  const ambienceEl = card.querySelector('#set-ambience') as HTMLInputElement;
  const sfxEl = card.querySelector('#set-sfx') as HTMLInputElement;
  const sensEl = card.querySelector('#set-sens') as HTMLInputElement;
  const brightEl = card.querySelector('#set-bright') as HTMLInputElement;

  const valMaster = card.querySelector('#val-master') as HTMLElement;
  const valAmbience = card.querySelector('#val-ambience') as HTMLElement;
  const valSfx = card.querySelector('#val-sfx') as HTMLElement;
  const valSens = card.querySelector('#val-sens') as HTMLElement;
  const valBright = card.querySelector('#val-bright') as HTMLElement;

  const muteBtn = card.querySelector('#set-mute-btn') as HTMLButtonElement;
  const invertBtn = card.querySelector('#set-inverty-btn') as HTMLButtonElement;
  const fsBtn = card.querySelector('#set-fullscreen-btn') as HTMLButtonElement;
  bindAudio(muteBtn);
  bindAudio(invertBtn);
  bindAudio(fsBtn);

  const syncUI = () => {
    qualityButtons.forEach((btn, tier) => {
      btn.classList.toggle('active', tier === state.qualityTier);
    });
    drawDistButtons.forEach((btn, dd) => {
      btn.classList.toggle('active', dd === state.drawDistance);
    });
    anisoButtons.forEach((btn, lv) => {
      btn.classList.toggle('active', lv === state.anisotropy);
    });
    masterEl.value = String(Math.round(state.masterVolume * 100));
    ambienceEl.value = String(Math.round(state.ambienceVolume * 100));
    sfxEl.value = String(Math.round(state.sfxVolume * 100));
    sensEl.value = state.mouseSensitivity.toFixed(2);
    brightEl.value = state.brightness.toFixed(2);

    valMaster.textContent = `${Math.round(state.masterVolume * 100)}%`;
    valAmbience.textContent = `${Math.round(state.ambienceVolume * 100)}%`;
    valSfx.textContent = `${Math.round(state.sfxVolume * 100)}%`;
    valSens.textContent = `${state.mouseSensitivity.toFixed(2)}×`;
    valBright.textContent = state.brightness.toFixed(2);

    muteBtn.textContent = state.muted ? 'MUTED' : 'ON';
    muteBtn.classList.toggle('active', state.muted);
    invertBtn.textContent = state.invertY ? 'ON' : 'OFF';
    invertBtn.classList.toggle('active', state.invertY);
  };

  masterEl.addEventListener('input', () => {
    state = { ...state, masterVolume: Number(masterEl.value) / 100 };
    syncUI();
    callbacks.onChange({ ...state });
  });
  ambienceEl.addEventListener('input', () => {
    state = { ...state, ambienceVolume: Number(ambienceEl.value) / 100 };
    syncUI();
    callbacks.onChange({ ...state });
  });
  sfxEl.addEventListener('input', () => {
    state = { ...state, sfxVolume: Number(sfxEl.value) / 100 };
    syncUI();
    callbacks.onChange({ ...state });
  });
  sensEl.addEventListener('input', () => {
    state = { ...state, mouseSensitivity: Number(sensEl.value) };
    syncUI();
    callbacks.onChange({ ...state });
  });
  brightEl.addEventListener('input', () => {
    state = { ...state, brightness: Number(brightEl.value) };
    syncUI();
    callbacks.onChange({ ...state });
  });

  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state = { ...state, muted: !state.muted };
    syncUI();
    callbacks.onChange({ ...state });
  });
  invertBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state = { ...state, invertY: !state.invertY };
    syncUI();
    callbacks.onChange({ ...state });
  });
  fsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onToggleFullscreen();
  });

  const close = () => {
    openState = false;
    wrap.classList.add('hidden');
  };

  const handleClose = (e: Event) => {
    e.stopPropagation();
    callbacks.onUiClick?.();
    close();
    callbacks.onClose();
  };

  const closeBtn = card.querySelector('#settings-close-btn') as HTMLElement | null;
  const doneBtn = card.querySelector('#settings-done-btn') as HTMLElement | null;
  const resetBtn = card.querySelector('#settings-reset-btn') as HTMLElement | null;
  if (closeBtn) {
    closeBtn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
    closeBtn.addEventListener('click', handleClose);
  }
  if (doneBtn) {
    doneBtn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
    doneBtn.addEventListener('click', handleClose);
  }
  if (resetBtn) {
    bindAudio(resetBtn);
    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state = { ...callbacks.onReset() };
      syncUI();
    });
  }

  card.addEventListener('click', (e) => e.stopPropagation());
  syncUI();

  return {
    isOpen: () => openState,
    open(current: Ridge9Settings) {
      state = { ...current };
      syncUI();
      openState = true;
      wrap.classList.remove('hidden');
    },
    close,
    syncValues(current: Ridge9Settings) {
      state = { ...current };
      syncUI();
    },
    dispose() {
      wrap.remove();
    },
  };
}
