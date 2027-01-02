import { loadSavedGame } from '../gameplay/saveSystem';
import { DEFAULT_WORLD_SEED, generateRandomSeed, normalizeSeed } from '../world/seed';
import type { ExploreSpawnId, ExploreStartOptions } from './sandboxHud';

export interface MainMenuController {
  setVisible: (visible: boolean) => void;
  openExploreDrawer: () => void;
  openCareerDrawer: () => void;
  refreshRecords: () => void;
  getSelectedSeed: () => string;
  dispose: () => void;
}

export interface MainMenuCallbacks {
  onStartCareer: (worldSeed: string) => void;
  onStartExplore: (opts: ExploreStartOptions) => void;
  onContinue?: () => void;
  onOpenSettings: () => void;
  onQuitDesktop?: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

/**
 * Editorial Steam-grade Main Menu (Wilderness Delivery × SnowRunner):
 * Clean frameless navigation: CONTINUE · CAREER · EXPLORE (Sandbox) · SETTINGS · QUIT.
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
    <div class="steam-eyebrow">SECTOR 9 DISPATCH &amp; HAULING</div>
    <h1 class="steam-title">RIDGE 9</h1>
    <div class="steam-subtitle">WILDERNESS DELIVERY</div>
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
    callbacks.onContinue?.();
  });

  const careerBtn = document.createElement('button');
  careerBtn.type = 'button';
  careerBtn.id = 'menu-career-btn';
  careerBtn.className = 'steam-nav-btn steam-nav-accent';
  careerBtn.innerHTML = `<span class="steam-nav-label">CAREER</span><span class="steam-nav-meta">CONTRACTS · UPGRADES · SECRETS</span>`;
  bindAudio(careerBtn);

  const exploreBtn = document.createElement('button');
  exploreBtn.type = 'button';
  exploreBtn.id = 'menu-explore-btn';
  exploreBtn.className = 'steam-nav-btn';
  exploreBtn.innerHTML = `<span class="steam-nav-label">EXPLORE</span><span class="steam-nav-meta">SANDBOX · NO GOALS</span>`;
  bindAudio(exploreBtn);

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

  nav.append(continueBtn, careerBtn, exploreBtn, settingsBtn);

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

  // Helper to build a sleek seed row shared across Career & Explore drawers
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

  // --- CAREER Setup Drawer ---
  const careerDrawer = document.createElement('div');
  careerDrawer.className = 'steam-shift-picker hidden';
  careerDrawer.id = 'career-setup-panel';
  const careerSeed = makeSeedRow('world-seed-input', 'world-seed-random-btn');

  const careerKicker = document.createElement('div');
  careerKicker.className = 'steam-picker-kicker';
  careerKicker.textContent = 'START NEW DELIVERY CAREER';

  const careerSummary = document.createElement('div');
  careerSummary.style.cssText = 'font:400 11px/1.55 "IBM Plex Mono",monospace;color:rgba(240,224,196,0.78);margin-bottom:14px;padding:10px 12px;background:rgba(12,17,22,0.56);border:1px solid rgba(235,208,166,0.18);border-radius:4px;';
  careerSummary.innerHTML = `
    Haul cargo across the 4km wilderness to power up distant outposts.<br/>
    <span style="color:#ffdca8;">[J]</span> Job Board &nbsp;·&nbsp; <span style="color:#ffdca8;">[U]</span> 4×4 Garage &nbsp;·&nbsp; <span style="color:#ffdca8;">[M]</span> World Atlas
  `;

  const startCareerBtn = document.createElement('button');
  startCareerBtn.type = 'button';
  startCareerBtn.id = 'career-start-btn';
  startCareerBtn.className = 'steam-shift-item accent';
  startCareerBtn.style.cssText = 'width:100%;text-align:center;margin-bottom:8px;padding:11px 14px;background:rgba(232,179,109,0.24);border-color:rgba(232,179,109,0.78);';
  startCareerBtn.innerHTML = `<span class="steam-shift-title" style="letter-spacing:0.16em;">START CAREER</span><span class="steam-shift-sub">STARTER TRUCK · $100 · FREE GARAGE FUEL</span>`;
  bindAudio(startCareerBtn);
  startCareerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const chosenSeed = normalizeSeed(careerSeed.input.value);
    careerSeed.input.value = chosenSeed;
    callbacks.onStartCareer(chosenSeed);
  });

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.id = 'menu-back-btn';
  backBtn.className = 'steam-back-btn';
  backBtn.textContent = '← BACK';
  bindAudio(backBtn);

  careerDrawer.append(careerSeed.box, careerKicker, careerSummary, startCareerBtn, backBtn);

  // --- EXPLORE Free-Roam Setup Drawer ---
  const exploreDrawer = document.createElement('div');
  exploreDrawer.className = 'steam-shift-picker hidden';
  exploreDrawer.id = 'explore-setup-panel';
  const exploreSeed = makeSeedRow('explore-seed-input', 'explore-seed-random-btn');

  const expKicker = document.createElement('div');
  expKicker.className = 'steam-picker-kicker';
  expKicker.textContent = 'SANDBOX · NO GOALS (+ 4×4 JEEP)';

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
  hazardText.textContent = 'SURVIVAL HAZARDS (WARMTH)';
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
  enterExploreBtn.innerHTML = `<span class="steam-shift-title" style="letter-spacing:0.16em;">ENTER EXPLORE WORLD</span><span class="steam-shift-sub">NO JOBS · UNLIMITED FUEL · PRESS [X] FOR TIME &amp; WEATHER</span>`;
  bindAudio(enterExploreBtn);
  enterExploreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const chosenSeed = normalizeSeed(exploreSeed.input.value);
    exploreSeed.input.value = chosenSeed;
    careerSeed.input.value = chosenSeed;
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
    careerDrawer.classList.add('hidden');
    exploreDrawer.classList.add('hidden');
    nav.classList.remove('hidden');
  };
  const showCareer = () => {
    nav.classList.add('hidden');
    exploreDrawer.classList.add('hidden');
    careerSeed.input.value = normalizeSeed(careerSeed.input.value);
    careerDrawer.classList.remove('hidden');
  };
  const showExplore = () => {
    nav.classList.add('hidden');
    careerDrawer.classList.add('hidden');
    exploreSeed.input.value = normalizeSeed(careerSeed.input.value);
    exploreDrawer.classList.remove('hidden');
  };
  careerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showCareer();
  });
  exploreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showExplore();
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

  leftRail.append(titleWrap, nav, careerDrawer, exploreDrawer, recordLine);
  overlay.appendChild(leftRail);
  container.appendChild(overlay);

  const continueMeta = continueBtn.querySelector('#menu-continue-meta') as HTMLElement;

  const refreshRecords = () => {
    const save = loadSavedGame();
    if (save && callbacks.onContinue) {
      const seedTag = save.worldSeed ? ` · ${save.worldSeed}` : '';
      if (save.mode === 'explore') {
        continueMeta.textContent = `EXPLORE SANDBOX${seedTag}`;
      } else {
        const cash = save.career?.cash ?? 0;
        const deliv = save.career?.deliveriesCompleted ?? 0;
        continueMeta.textContent = `CAREER · $${cash} · ${deliv} DELIV${seedTag}`;
      }
      continueBtn.classList.remove('hidden');
    } else {
      continueBtn.classList.add('hidden');
    }

    recordLine.textContent = 'AMBRISOFT · BUILD 0.15.0';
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
    openCareerDrawer: showCareer,
    refreshRecords,
    getSelectedSeed: () => normalizeSeed(careerSeed.input.value),
    dispose() {
      overlay.remove();
    },
  };
}
