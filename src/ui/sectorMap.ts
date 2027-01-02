import { OUTER_WORLD_HALF } from '../world/biomes';
import { SECTOR_EXTENT } from '../world/constants';
import { STORY_NOTES } from '../world/storyNotes';

export interface SectorMapLiveState {
  playerX: number;
  playerZ: number;
  headingDeg: number;
  sector: string;
  jeepX?: number;
  jeepZ?: number;
  collectedNoteIds?: string[];
  objectiveX?: number;
  objectiveZ?: number;
  objectiveLabel?: string;
  poweredOutposts?: Array<{ id: string; x: number; z: number; name: string }>;
}

export interface SectorMapController {
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  setViewMode: (mode: 'valley' | 'world') => void;
  refreshWorldMap: (worldMapDataUrl: string, seedLabel: string) => void;
  updateHeading: (headingDeg: number, sector: string) => void;
  updateState: (state: SectorMapLiveState) => void;
  dispose: () => void;
}

/**
 * Dual-Zoom Valheim-style Topographic & World Atlas Map (M):
 * - VALLEY VIEW: Core Ridge 9 ±600m A1–D4 chart (matches cabin desk!)
 * - WORLD VIEW: Full 4km × 4km live seed-generated biome & POI atlas!
 */
export function createSectorMap(
  container: HTMLElement,
  onClose: () => void,
  topoMapDataUrl = '',
): SectorMapController {
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay hidden';
  wrap.id = 'sector-map-overlay';

  let openState = false;
  let viewMode: 'valley' | 'world' = 'valley';
  let activeSeed = 'RIDGE9';
  let worldDataUrl = '';

  const card = document.createElement('div');
  card.className = 'map-card topo-map-card';

  const header = document.createElement('div');
  header.className = 'modal-header';
  header.innerHTML = `
    <div>
      <div class="modal-kicker" id="map-kicker">RIDGE 9 • FOREST SERVICE SURVEY · SEED RIDGE9</div>
      <div class="modal-title">BASIN TOPOGRAPHY &amp; WORLD ATLAS</div>
    </div>
  `;

  const modeBar = document.createElement('div');
  modeBar.style.display = 'flex';
  modeBar.style.gap = '6px';
  modeBar.style.alignItems = 'center';

  const valleyBtn = document.createElement('button');
  valleyBtn.type = 'button';
  valleyBtn.id = 'map-mode-valley';
  valleyBtn.className = 'modal-close-btn';
  valleyBtn.textContent = 'VALLEY VIEW';
  valleyBtn.style.borderColor = '#e8b36d';
  valleyBtn.style.color = '#ffe5ba';

  const worldBtn = document.createElement('button');
  worldBtn.type = 'button';
  worldBtn.id = 'map-mode-world';
  worldBtn.className = 'modal-close-btn';
  worldBtn.textContent = 'WORLD VIEW';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.textContent = 'ESC / M';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
    onClose();
  });
  modeBar.append(valleyBtn, worldBtn, closeBtn);
  header.appendChild(modeBar);

  const mapFrame = document.createElement('div');
  mapFrame.className = 'topo-map-frame';

  const valleyImg = document.createElement('img');
  valleyImg.src = topoMapDataUrl;
  valleyImg.alt = 'Ridge 9 Valley Topographic Map';
  valleyImg.className = 'topo-map-img';
  valleyImg.draggable = false;

  const worldImg = document.createElement('img');
  worldImg.alt = 'Ridge 9 4km Seeded World Atlas';
  worldImg.className = 'topo-map-img';
  worldImg.draggable = false;
  worldImg.style.display = 'none';

  const svgWrap = document.createElement('div');
  svgWrap.style.position = 'absolute';
  svgWrap.style.inset = '0';
  svgWrap.innerHTML = `
    <svg viewBox="0 0 400 400" class="topo-map-overlay-svg" aria-label="Live Map Markers">
      <line id="map-route-line" x1="200" y1="200" x2="200" y2="200"
        stroke="#ffcb6b" stroke-width="2.2" stroke-dasharray="6 4" stroke-linecap="round" opacity="0.88" style="display:none;" />
      <g id="map-powered-layer"></g>
      <g id="map-obj-marker" style="display:none;">
        <circle cx="0" cy="0" r="14" fill="rgba(255,190,72,0.22)" stroke="#ffcb6b" stroke-width="2" class="map-obj-pulse" />
        <circle cx="0" cy="0" r="4.5" fill="#ffb83e" stroke="#fff3e0" stroke-width="1.2" />
        <text id="map-obj-label" y="-17" text-anchor="middle" fill="#ffe5ba" font-size="9" font-weight="bold" font-family="IBM Plex Mono, monospace" paint-order="stroke" stroke="#111619" stroke-width="3"></text>
      </g>
      <g id="map-notes-layer"></g>
      <g id="map-jeep-marker" transform="translate(200, 200)">
        <rect x="-5.5" y="-4" width="11" height="8" rx="1.8" fill="#5e7c4f" stroke="#1e1710" stroke-width="1.4"/>
        <circle cx="-3" cy="4.2" r="1.4" fill="#1e1710"/>
        <circle cx="3" cy="4.2" r="1.4" fill="#1e1710"/>
      </g>
      <g id="map-player-marker" transform="translate(200, 200) rotate(0)">
        <path d="M 0 0 L -22 -64 A 68 68 0 0 1 22 -64 Z" fill="rgba(242,180,109,0.28)" stroke="rgba(242,180,109,0.8)" stroke-width="1"/>
        <polygon points="0,-11 6,7 0,3.5 -6,7" fill="#fff3dc" stroke="#5b2814" stroke-width="1.5"/>
      </g>
    </svg>
  `;
  mapFrame.append(valleyImg, worldImg, svgWrap);

  const legend = document.createElement('div');
  legend.className = 'topo-map-legend';
  legend.innerHTML = `
    <span><i class="lg-dot lg-player"></i>YOU</span>
    <span><i class="lg-dot lg-jeep"></i>4×4</span>
    <span><i class="lg-dot lg-obj" style="background:#ffcb6b;"></i>DEST</span>
    <span><i class="lg-dot" style="background:#66e08a;border-radius:50%;"></i>POWER ON</span>
    <span><i class="lg-dot lg-note"></i>NOTE</span>
  `;

  const footer = document.createElement('div');
  footer.className = 'map-footer';
  footer.textContent = 'BEARING: 000° • SECTOR A3 • SEED RIDGE9';

  card.append(header, mapFrame, legend, footer);
  card.addEventListener('click', (e) => e.stopPropagation());
  wrap.appendChild(card);
  container.appendChild(wrap);

  const kickerEl = header.querySelector('#map-kicker') as HTMLElement | null;
  const playerEl = svgWrap.querySelector('#map-player-marker') as SVGGElement | null;
  const jeepEl = svgWrap.querySelector('#map-jeep-marker') as SVGGElement | null;
  const routeLine = svgWrap.querySelector('#map-route-line') as SVGLineElement | null;
  const poweredLayer = svgWrap.querySelector('#map-powered-layer') as SVGGElement | null;
  const notesLayer = svgWrap.querySelector('#map-notes-layer') as SVGGElement | null;
  const objEl = svgWrap.querySelector('#map-obj-marker') as SVGGElement | null;
  const objLabelEl = svgWrap.querySelector('#map-obj-label') as SVGTextElement | null;

  let lastNoteKey = '';
  let lastPoweredKey = '';
  let lastState: SectorMapLiveState = { playerX: 0, playerZ: 0, headingDeg: 0, sector: 'A3' };

  const toSvg = (wx: number, wz: number): [number, number] => {
    const ext = viewMode === 'world' ? OUTER_WORLD_HALF : SECTOR_EXTENT;
    return [
      ((wx + ext) / (ext * 2)) * 400,
      ((wz + ext) / (ext * 2)) * 400,
    ];
  };

  const renderMarkers = (st: SectorMapLiveState) => {
    lastState = st;
    const [px, py] = toSvg(st.playerX, st.playerZ);
    if (playerEl) {
      playerEl.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${st.headingDeg.toFixed(1)})`);
    }
    if (jeepEl && st.jeepX !== undefined && st.jeepZ !== undefined) {
      const [jx, jy] = toSvg(st.jeepX, st.jeepZ);
      jeepEl.setAttribute('transform', `translate(${jx.toFixed(1)}, ${jy.toFixed(1)})`);
    }
    if (objEl) {
      if (st.objectiveX !== undefined && st.objectiveZ !== undefined) {
        const [ox, oy] = toSvg(st.objectiveX, st.objectiveZ);
        objEl.style.display = 'inline';
        objEl.setAttribute('transform', `translate(${ox.toFixed(1)}, ${oy.toFixed(1)})`);
        if (objLabelEl) {
          objLabelEl.textContent = st.objectiveLabel ? st.objectiveLabel.toUpperCase() : '';
        }
        if (routeLine) {
          routeLine.style.display = 'inline';
          routeLine.setAttribute('x1', px.toFixed(1));
          routeLine.setAttribute('y1', py.toFixed(1));
          routeLine.setAttribute('x2', ox.toFixed(1));
          routeLine.setAttribute('y2', oy.toFixed(1));
        }
      } else {
        objEl.style.display = 'none';
        if (routeLine) routeLine.style.display = 'none';
      }
    }
    if (poweredLayer) {
      const list = st.poweredOutposts ?? [];
      const pKey = `${viewMode}:${list.map((o) => o.id).join(',')}`;
      if (pKey !== lastPoweredKey) {
        lastPoweredKey = pKey;
        const ext = viewMode === 'world' ? OUTER_WORLD_HALF : SECTOR_EXTENT;
        poweredLayer.innerHTML = list
          .filter((o) => viewMode === 'world' || (Math.abs(o.x) <= ext && Math.abs(o.z) <= ext))
          .map((o) => {
            const [ox, oy] = toSvg(o.x, o.z);
            return `<g transform="translate(${ox.toFixed(1)}, ${oy.toFixed(1)})">
              <circle r="7.5" fill="rgba(102,224,138,0.24)" stroke="#66e08a" stroke-width="1.6"/>
              <circle r="2.8" fill="#a8f0b0"/>
            </g>`;
          })
          .join('');
      }
    }
    if (notesLayer && st.collectedNoteIds) {
      const key = `${viewMode}:${st.collectedNoteIds.join(',')}`;
      if (key !== lastNoteKey) {
        lastNoteKey = key;
        const collected = new Set(st.collectedNoteIds);
        notesLayer.innerHTML = viewMode === 'valley'
          ? STORY_NOTES.filter((n) => collected.has(n.id))
              .map((n) => {
                const [nx, ny] = toSvg(n.position.x, n.position.z);
                return `<g transform="translate(${nx.toFixed(1)}, ${ny.toFixed(1)})">
                  <circle r="5" fill="#9c2c1f" stroke="#f7e6c4" stroke-width="1.3"/>
                  <text y="2.5" text-anchor="middle" fill="#fff2d6" font-size="6.5" font-family="Georgia, serif">!</text>
                </g>`;
              })
              .join('')
          : '';
      }
    }
    const degPadded = String(Math.round(st.headingDeg) % 360).padStart(3, '0');
    const modeTag = viewMode === 'world' ? '4KM WORLD ATLAS' : `SECTOR ${st.sector}`;
    footer.textContent = `BEARING: ${degPadded}° • ${modeTag} • SEED ${activeSeed}`;
  };

  const setViewMode = (mode: 'valley' | 'world') => {
    viewMode = mode;
    const isWorld = mode === 'world';
    valleyImg.style.display = isWorld ? 'none' : 'block';
    worldImg.style.display = isWorld ? 'block' : 'none';
    valleyBtn.style.borderColor = isWorld ? '' : '#e8b36d';
    valleyBtn.style.color = isWorld ? '' : '#ffe5ba';
    worldBtn.style.borderColor = isWorld ? '#e8b36d' : '';
    worldBtn.style.color = isWorld ? '#ffe5ba' : '';
    if (isWorld && worldDataUrl) worldImg.src = worldDataUrl;
    lastNoteKey = '';
    lastPoweredKey = '';
    renderMarkers(lastState);
  };

  valleyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setViewMode('valley');
  });
  worldBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setViewMode('world');
  });

  const open = () => {
    openState = true;
    wrap.classList.remove('hidden');
  };
  const close = () => {
    openState = false;
    wrap.classList.add('hidden');
  };

  return {
    isOpen: () => openState,
    open,
    close,
    setViewMode,
    refreshWorldMap(url: string, seedLabel: string) {
      worldDataUrl = url;
      activeSeed = seedLabel;
      worldImg.src = url;
      if (kickerEl) kickerEl.textContent = `RIDGE 9 • FOREST SERVICE SURVEY · SEED ${seedLabel}`;
      renderMarkers(lastState);
    },
    updateHeading(headingDeg: number, sector: string) {
      renderMarkers({ ...lastState, headingDeg, sector });
    },
    updateState: renderMarkers,
    dispose() {
      wrap.remove();
    },
  };
}
