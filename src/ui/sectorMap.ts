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
}

export interface SectorMapController {
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  updateHeading: (headingDeg: number, sector: string) => void;
  updateState: (state: SectorMapLiveState) => void;
  dispose: () => void;
}

/**
 * Full-screen Valheim-style Topographic Map (M or E at desk map):
 * Displays the exact 1024x1024 procedural parchment chart shared with the cabin desk,
 * overlaid with live player position + look-direction arrow, parked 4x4 jeep icon,
 * collected story note pins, and active objective pulse.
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

  const card = document.createElement('div');
  card.className = 'map-card topo-map-card';

  const header = document.createElement('div');
  header.className = 'modal-header';
  header.innerHTML = `
    <div>
      <div class="modal-kicker">RIDGE 9 • FOREST SERVICE SURVEY CHART</div>
      <div class="modal-title">BASIN TOPOGRAPHY &amp; SECTORS</div>
    </div>
  `;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.textContent = 'ESC / M';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
    onClose();
  });
  header.appendChild(closeBtn);

  // Convert world XZ (-SECTOR_EXTENT..SECTOR_EXTENT) to SVG 0..400
  const toSvg = (wx: number, wz: number): [number, number] => [
    ((wx + SECTOR_EXTENT) / (SECTOR_EXTENT * 2)) * 400,
    ((wz + SECTOR_EXTENT) / (SECTOR_EXTENT * 2)) * 400,
  ];

  const mapFrame = document.createElement('div');
  mapFrame.className = 'topo-map-frame';

  const imgHtml = topoMapDataUrl
    ? `<img src="${topoMapDataUrl}" alt="Ridge 9 Topographic Map" class="topo-map-img" draggable="false" />`
    : '';

  mapFrame.innerHTML = `
    ${imgHtml}
    <svg viewBox="0 0 400 400" class="topo-map-overlay-svg" aria-label="Live Map Markers">
      <!-- Optional active objective pulse -->
      <g id="map-obj-marker" style="display:none;">
        <circle cx="0" cy="0" r="14" fill="rgba(232,75,58,0.18)" stroke="#e84b3a" stroke-width="1.8" class="map-obj-pulse" />
        <circle cx="0" cy="0" r="4" fill="#ff6a54" stroke="#fff3e0" stroke-width="1" />
      </g>

      <!-- Collected Story Note wax pins -->
      <g id="map-notes-layer"></g>

      <!-- Parked Forestry 4x4 Jeep icon -->
      <g id="map-jeep-marker" transform="translate(200, 200)">
        <rect x="-5.5" y="-4" width="11" height="8" rx="1.8" fill="#5e7c4f" stroke="#1e1710" stroke-width="1.4"/>
        <circle cx="-3" cy="4.2" r="1.4" fill="#1e1710"/>
        <circle cx="3" cy="4.2" r="1.4" fill="#1e1710"/>
      </g>

      <!-- Live player look-direction cone + directional arrow -->
      <g id="map-player-marker" transform="translate(200, 200) rotate(0)">
        <path d="M 0 0 L -22 -64 A 68 68 0 0 1 22 -64 Z" fill="rgba(242,180,109,0.28)" stroke="rgba(242,180,109,0.8)" stroke-width="1"/>
        <polygon points="0,-11 6,7 0,3.5 -6,7" fill="#fff3dc" stroke="#5b2814" stroke-width="1.5"/>
      </g>
    </svg>
  `;

  const legend = document.createElement('div');
  legend.className = 'topo-map-legend';
  legend.innerHTML = `
    <span><i class="lg-dot lg-player"></i>YOU</span>
    <span><i class="lg-dot lg-jeep"></i>4×4</span>
    <span><i class="lg-dot lg-note"></i>NOTE</span>
    <span><i class="lg-dot lg-obj"></i>ALERT</span>
  `;

  const footer = document.createElement('div');
  footer.className = 'map-footer';
  footer.textContent = 'BEARING: 000° • SECTOR A3';

  card.append(header, mapFrame, legend, footer);
  card.addEventListener('click', (e) => e.stopPropagation());
  wrap.appendChild(card);
  container.appendChild(wrap);

  const playerEl = mapFrame.querySelector('#map-player-marker') as SVGGElement | null;
  const jeepEl = mapFrame.querySelector('#map-jeep-marker') as SVGGElement | null;
  const notesLayer = mapFrame.querySelector('#map-notes-layer') as SVGGElement | null;
  const objEl = mapFrame.querySelector('#map-obj-marker') as SVGGElement | null;

  let lastNoteKey = '';

  const open = () => {
    openState = true;
    wrap.classList.remove('hidden');
  };

  const close = () => {
    openState = false;
    wrap.classList.add('hidden');
  };

  const updateState = (st: SectorMapLiveState) => {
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
      } else {
        objEl.style.display = 'none';
      }
    }
    if (notesLayer && st.collectedNoteIds) {
      const key = st.collectedNoteIds.join(',');
      if (key !== lastNoteKey) {
        lastNoteKey = key;
        const collected = new Set(st.collectedNoteIds);
        notesLayer.innerHTML = STORY_NOTES.filter((n) => collected.has(n.id))
          .map((n) => {
            const [nx, ny] = toSvg(n.position.x, n.position.z);
            return `<g transform="translate(${nx.toFixed(1)}, ${ny.toFixed(1)})">
              <circle r="5" fill="#9c2c1f" stroke="#f7e6c4" stroke-width="1.3"/>
              <text y="2.5" text-anchor="middle" fill="#fff2d6" font-size="6.5" font-family="Georgia, serif">!</text>
            </g>`;
          })
          .join('');
      }
    }
    const degPadded = String(Math.round(st.headingDeg) % 360).padStart(3, '0');
    footer.textContent = `BEARING: ${degPadded}° • SECTOR ${st.sector}`;
  };

  return {
    isOpen: () => openState,
    open,
    close,
    updateHeading(headingDeg: number, sector: string) {
      updateState({ playerX: 0, playerZ: 0, headingDeg, sector });
    },
    updateState,
    dispose() {
      wrap.remove();
    },
  };
}
