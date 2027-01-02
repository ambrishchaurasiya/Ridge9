export type ExploreSpawnId =
  | 'random'
  | 'watchtower'
  | 'snow'
  | 'swamp'
  | 'lighthouse'
  | 'town';

export type ExploreWeatherMode = 'auto' | 'clear' | 'mist' | 'rain' | 'thunderstorm';

export interface ExploreStartOptions {
  seed: string;
  spawn: ExploreSpawnId;
  survivalHazards: boolean;
}

export interface SandboxHudCallbacks {
  onTimeMinutesChange: (minutes: number) => void;
  onFreezeTimeChange: (frozen: boolean) => void;
  onSelectMood: (moodId: 1 | 2 | 3 | 4 | 5) => void;
  onWeatherChange: (mode: ExploreWeatherMode) => void;
  onTravel: (spawn: ExploreSpawnId) => void;
  onNewRandomSeed: () => void;
  onToggleOpen?: (open: boolean) => void;
}

export interface SandboxHudController {
  setActive: (active: boolean) => void;
  setOpen: (open: boolean) => void;
  isOpen: () => boolean;
  toggle: () => boolean;
  syncTimeMinutes: (minutes: number) => void;
  syncWeather: (mode: ExploreWeatherMode) => void;
  dispose: () => void;
}

function formatHHMM(minutes: number): string {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Collapsible live Sandbox Control Panel for EXPLORE Free-Roam Mode (press X).
 * Styled to match Ridge 9's editorial warm-slate glass aesthetic.
 */
export function createSandboxHud(
  container: HTMLElement,
  callbacks: SandboxHudCallbacks,
): SandboxHudController {
  const root = document.createElement('div');
  root.id = 'explore-sandbox-root';
  root.className = 'hidden';
  root.style.cssText = 'position:fixed;top:18px;right:18px;z-index:42;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none;font-family:"IBM Plex Mono",monospace;';

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = 'explore-toggle-pill';
  pill.style.cssText = [
    'pointer-events:auto',
    'display:flex',
    'align-items:center',
    'gap:8px',
    'padding:7px 12px',
    'background:rgba(12,17,22,0.72)',
    'border:1px solid rgba(232,196,142,0.34)',
    'border-radius:4px',
    'color:#f6e8cf',
    'font:600 10px "IBM Plex Mono",monospace',
    'letter-spacing:0.14em',
    'backdrop-filter:blur(8px)',
    'cursor:pointer',
  ].join(';');
  pill.innerHTML = `<span style="color:#e8b36d;">[X]</span><span>EXPLORE CONTROLS</span>`;

  const panel = document.createElement('div');
  panel.id = 'explore-sandbox-panel';
  panel.className = 'hidden';
  panel.style.cssText = [
    'pointer-events:auto',
    'width:278px',
    'padding:14px 15px',
    'background:rgba(11,16,22,0.88)',
    'border:1px solid rgba(232,196,142,0.30)',
    'border-radius:5px',
    'color:#f4e6cc',
    'backdrop-filter:blur(12px)',
    'box-shadow:0 14px 36px rgba(0,0,0,0.48)',
    'display:flex',
    'flex-direction:column',
    'gap:12px',
  ].join(';');

  const sectionLabel = (text: string) => {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = 'font-size:9px;letter-spacing:0.16em;color:rgba(232,196,142,0.72);margin-bottom:5px;';
    return el;
  };

  const makeChipRow = (cols: number) => {
    const r = document.createElement('div');
    r.style.cssText = `display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:5px;`;
    return r;
  };

  const makeChip = (label: string, id?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    if (id) b.id = id;
    b.textContent = label;
    b.style.cssText = [
      'padding:5px 4px',
      'background:rgba(255,255,255,0.05)',
      'border:1px solid rgba(235,208,166,0.22)',
      'border-radius:3px',
      'color:#f0dfc4',
      'font:600 9px "IBM Plex Mono",monospace',
      'letter-spacing:0.08em',
      'cursor:pointer',
      'white-space:nowrap',
      'overflow:hidden',
      'text-overflow:ellipsis',
    ].join(';');
    return b;
  };

  const setActiveStyle = (btn: HTMLButtonElement, active: boolean) => {
    btn.style.background = active ? 'rgba(232,179,109,0.26)' : 'rgba(255,255,255,0.05)';
    btn.style.borderColor = active ? 'rgba(232,179,109,0.85)' : 'rgba(235,208,166,0.22)';
    btn.style.color = active ? '#fff4dd' : '#f0dfc4';
  };

  // --- Time of Day ---
  const timeWrap = document.createElement('div');
  const timeHeader = document.createElement('div');
  timeHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;';
  const timeLbl = document.createElement('span');
  timeLbl.textContent = 'TIME OF DAY';
  timeLbl.style.cssText = 'font-size:9px;letter-spacing:0.16em;color:rgba(232,196,142,0.72);';
  const timeVal = document.createElement('span');
  timeVal.id = 'explore-time-readout';
  timeVal.textContent = '19:00';
  timeVal.style.cssText = 'font-size:11px;font-weight:600;color:#fff0d4;';
  timeHeader.append(timeLbl, timeVal);

  const timeSlider = document.createElement('input');
  timeSlider.type = 'range';
  timeSlider.id = 'explore-time-slider';
  timeSlider.min = '0';
  timeSlider.max = '1439';
  timeSlider.value = '1140';
  timeSlider.style.cssText = 'width:100%;accent-color:#e8b36d;cursor:pointer;';
  timeSlider.addEventListener('input', (e) => {
    e.stopPropagation();
    const v = Number(timeSlider.value);
    timeVal.textContent = formatHHMM(v);
    callbacks.onTimeMinutesChange(v);
  });

  const freezeRow = document.createElement('label');
  freezeRow.style.cssText = 'display:flex;align-items:center;gap:7px;margin-top:5px;font-size:10px;color:#ead9bc;cursor:pointer;';
  const freezeChk = document.createElement('input');
  freezeChk.type = 'checkbox';
  freezeChk.id = 'explore-freeze-time';
  freezeChk.style.accentColor = '#e8b36d';
  freezeChk.addEventListener('change', (e) => {
    e.stopPropagation();
    callbacks.onFreezeTimeChange(freezeChk.checked);
  });
  freezeRow.append(freezeChk, document.createTextNode('Freeze Time'));

  const moodRow = makeChipRow(5);
  const moods: Array<{ label: string; id: 1 | 2 | 3 | 4 | 5 }> = [
    { label: 'SUN', id: 1 },
    { label: 'DUSK', id: 2 },
    { label: 'NGHT', id: 3 },
    { label: 'DAWN', id: 4 },
    { label: 'STRM', id: 5 },
  ];
  const moodBtns: Array<{ id: 1 | 2 | 3 | 4 | 5; btn: HTMLButtonElement }> = [];
  for (const m of moods) {
    const btn = makeChip(m.label, `explore-mood-${m.id}`);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      moodBtns.forEach((x) => setActiveStyle(x.btn, x.id === m.id));
      callbacks.onSelectMood(m.id);
    });
    moodBtns.push({ id: m.id, btn });
    moodRow.appendChild(btn);
  }
  setActiveStyle(moodBtns[0].btn, true);
  moodRow.style.marginTop = '6px';
  timeWrap.append(timeHeader, timeSlider, freezeRow, moodRow);

  // --- Weather ---
  const weatherWrap = document.createElement('div');
  weatherWrap.appendChild(sectionLabel('WEATHER OVERRIDE'));
  const weatherRow = makeChipRow(3);
  const weathers: Array<{ label: string; mode: ExploreWeatherMode }> = [
    { label: 'AUTO', mode: 'auto' },
    { label: 'CLEAR', mode: 'clear' },
    { label: 'MIST', mode: 'mist' },
    { label: 'RAIN', mode: 'rain' },
    { label: 'STORM', mode: 'thunderstorm' },
  ];
  const weatherBtns = new Map<ExploreWeatherMode, HTMLButtonElement>();
  for (const w of weathers) {
    const btn = makeChip(w.label, `explore-weather-${w.mode}`);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      weatherBtns.forEach((b, k) => setActiveStyle(b, k === w.mode));
      callbacks.onWeatherChange(w.mode);
    });
    weatherBtns.set(w.mode, btn);
    weatherRow.appendChild(btn);
  }
  setActiveStyle(weatherBtns.get('auto')!, true);
  weatherWrap.appendChild(weatherRow);

  // --- Instant Travel ---
  const travelWrap = document.createElement('div');
  travelWrap.appendChild(sectionLabel('INSTANT TRAVEL (+ 4×4 JEEP)'));
  const travelRow = makeChipRow(3);
  const spots: Array<{ label: string; id: ExploreSpawnId }> = [
    { label: 'TOWER', id: 'watchtower' },
    { label: 'SNOW', id: 'snow' },
    { label: 'SWAMP', id: 'swamp' },
    { label: 'COAST', id: 'lighthouse' },
    { label: 'TOWN', id: 'town' },
    { label: 'RANDOM', id: 'random' },
  ];
  for (const s of spots) {
    const btn = makeChip(s.label, `explore-travel-${s.id}`);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onTravel(s.id);
    });
    travelRow.appendChild(btn);
  }
  travelWrap.appendChild(travelRow);

  // --- New Random Seed ---
  const seedBtn = makeChip('↻ NEW RANDOM SEED', 'explore-new-seed-btn');
  seedBtn.style.padding = '8px 10px';
  seedBtn.style.background = 'rgba(232,179,109,0.16)';
  seedBtn.style.borderColor = 'rgba(232,179,109,0.52)';
  seedBtn.style.color = '#ffe1b0';
  seedBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onNewRandomSeed();
  });

  panel.append(timeWrap, weatherWrap, travelWrap, seedBtn);
  panel.addEventListener('click', (e) => e.stopPropagation());
  panel.addEventListener('keydown', (e) => e.stopPropagation());
  root.append(pill, panel);
  container.appendChild(root);

  let active = false;
  let open = false;
  const setOpen = (next: boolean) => {
    open = next;
    panel.classList.toggle('hidden', !open);
    callbacks.onToggleOpen?.(open);
  };
  pill.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!open);
  });

  return {
    setActive(next: boolean) {
      active = next;
      root.classList.toggle('hidden', !active);
      if (!active) setOpen(false);
    },
    setOpen,
    isOpen: () => open,
    toggle() {
      if (!active) return false;
      setOpen(!open);
      return open;
    },
    syncTimeMinutes(minutes: number) {
      const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
      timeSlider.value = String(m);
      timeVal.textContent = formatHHMM(m);
    },
    syncWeather(mode: ExploreWeatherMode) {
      weatherBtns.forEach((b, k) => setActiveStyle(b, k === mode));
    },
    dispose() {
      root.remove();
    },
  };
}
