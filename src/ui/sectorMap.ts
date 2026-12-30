import { LANDMARKS, LAKE_CENTER, SECTOR_EXTENT } from '../world/constants';
import { getRoadPoints } from '../world/terrain';

export interface SectorMapController {
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  updateHeading: (headingDeg: number, sector: string) => void;
  dispose: () => void;
}

/**
 * Clean top-down schematic valley map (M or E at desk map) showing:
 * - A1-D4 grid coordinates
 * - Lake contour & South logging road spline
 * - Key compass landmarks (Cabin, Radio Tower, Road Gate, West Cliff)
 * - Live rotating player look-direction cone from Ridge 9
 */
export function createSectorMap(
  container: HTMLElement,
  onClose: () => void,
): SectorMapController {
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay hidden';
  wrap.id = 'sector-map-overlay';

  let openState = false;

  const card = document.createElement('div');
  card.className = 'map-card';

  const header = document.createElement('div');
  header.className = 'modal-header';
  header.innerHTML = `
    <div>
      <div class="modal-kicker">RIDGE 9 • TOPOGRAPHIC SECTOR CHART</div>
      <div class="modal-title">VALLEY SECTORS A1–D4</div>
    </div>
  `;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.textContent = 'ESC / M';
  closeBtn.addEventListener('click', () => {
    close();
    onClose();
  });
  header.appendChild(closeBtn);

  // Convert world XZ (-600..600) to SVG 0..400
  const toSvg = (wx: number, wz: number): [number, number] => [
    ((wx + SECTOR_EXTENT) / (SECTOR_EXTENT * 2)) * 400,
    ((wz + SECTOR_EXTENT) / (SECTOR_EXTENT * 2)) * 400,
  ];

  const [lakeX, lakeY] = toSvg(LAKE_CENTER.x, LAKE_CENTER.z);
  const [cabX, cabY] = toSvg(LANDMARKS.cabin.x, LANDMARKS.cabin.z);
  const [radX, radY] = toSvg(LANDMARKS.radioTower.x, LANDMARKS.radioTower.z);
  const [clfX, clfY] = toSvg(LANDMARKS.cliffOverhang.x, LANDMARKS.cliffOverhang.z);
  const [towX, towY] = toSvg(0, 0);

  const roadPts = getRoadPoints()
    .map((p) => {
      const [rx, ry] = toSvg(p.x, p.y);
      return `${rx.toFixed(1)},${ry.toFixed(1)}`;
    })
    .join(' ');

  const gridLines: string[] = [];
  for (let i = 1; i < 4; i++) {
    const pos = i * 100;
    gridLines.push(`<line x1="${pos}" y1="0" x2="${pos}" y2="400" stroke="rgba(250,241,224,0.18)" stroke-dasharray="4 4"/>`);
    gridLines.push(`<line x1="0" y1="${pos}" x2="400" y2="${pos}" stroke="rgba(250,241,224,0.18)" stroke-dasharray="4 4"/>`);
  }

  const labels: string[] = [];
  const rows = ['A', 'B', 'C', 'D'];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      labels.push(
        `<text x="${c * 100 + 8}" y="${r * 100 + 18}" fill="rgba(242,180,109,0.72)" font-family="IBM Plex Mono, monospace" font-size="11">${rows[r]}${c + 1}</text>`,
      );
    }
  }

  const svgWrap = document.createElement('div');
  svgWrap.className = 'map-svg-wrap';
  svgWrap.innerHTML = `
    <svg viewBox="0 0 400 400" class="map-svg" aria-label="Ridge 9 Sector Map">
      <rect width="400" height="400" rx="8" fill="#18211d" stroke="rgba(250,241,224,0.22)" />
      <!-- Subtle elevation contour rings -->
      <ellipse cx="200" cy="195" rx="182" ry="176" fill="none" stroke="rgba(165,188,150,0.12)" stroke-width="1.5"/>
      <ellipse cx="200" cy="195" rx="145" ry="138" fill="none" stroke="rgba(165,188,150,0.14)" stroke-width="1.5"/>
      <ellipse cx="200" cy="195" rx="105" ry="96" fill="none" stroke="rgba(165,188,150,0.12)" stroke-width="1.2"/>

      <!-- Lake -->
      <ellipse cx="${lakeX}" cy="${lakeY}" rx="77" ry="41" fill="rgba(68,125,152,0.52)" stroke="rgba(142,202,226,0.55)" stroke-width="1.5"/>
      <text x="${lakeX}" y="${lakeY + 4}" text-anchor="middle" fill="rgba(205,232,245,0.7)" font-family="IBM Plex Mono, monospace" font-size="9">CENTRAL LAKE</text>

      <!-- Winding South logging road -->
      <polyline points="${roadPts}" fill="none" stroke="#c99562" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>

      <!-- A1-D4 grid -->
      ${gridLines.join('')}
      ${labels.join('')}

      <!-- Live player look-direction cone -->
      <g id="map-look-cone" transform="translate(${towX}, ${towY}) rotate(0)">
        <path d="M 0 0 L -24 -78 A 82 82 0 0 1 24 -78 Z" fill="rgba(242,180,109,0.22)" stroke="rgba(242,180,109,0.65)" stroke-width="1"/>
      </g>

      <!-- Landmarks -->
      <g>
        <rect x="${cabX - 5}" y="${cabY - 4}" width="10" height="8" fill="#e6b87c" stroke="#18211d" stroke-width="1.2"/>
        <text x="${cabX + 9}" y="${cabY + 3}" fill="#faf1e0" font-family="IBM Plex Mono, monospace" font-size="9">CABIN</text>

        <circle cx="${radX}" cy="${radY}" r="5" fill="#e64a3b" stroke="#faf1e0" stroke-width="1.2"/>
        <text x="${radX - 6}" y="${radY - 9}" text-anchor="middle" fill="#faf1e0" font-family="IBM Plex Mono, monospace" font-size="9">RADIO</text>

        <polygon points="${clfX},${clfY - 6} ${clfX + 7},${clfY + 5} ${clfX - 7},${clfY + 5}" fill="#b3a190" stroke="#18211d" stroke-width="1"/>
        <text x="${clfX}" y="${clfY + 17}" text-anchor="middle" fill="#faf1e0" font-family="IBM Plex Mono, monospace" font-size="9">CLIFF</text>

        <!-- Ridge 9 central lookout -->
        <circle cx="${towX}" cy="${towY}" r="6" fill="#f2b46d" stroke="#141816" stroke-width="2"/>
        <text x="${towX}" y="${towY + 18}" text-anchor="middle" fill="#f2b46d" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="600">RIDGE 9</text>
      </g>

      <!-- Compass markings -->
      <text x="200" y="14" text-anchor="middle" fill="#faf1e0" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600">N</text>
      <text x="200" y="394" text-anchor="middle" fill="rgba(250,241,224,0.65)" font-family="IBM Plex Mono, monospace" font-size="10">S</text>
      <text x="12" y="204" fill="rgba(250,241,224,0.65)" font-family="IBM Plex Mono, monospace" font-size="10">W</text>
      <text x="388" y="204" text-anchor="end" fill="rgba(250,241,224,0.65)" font-family="IBM Plex Mono, monospace" font-size="10">E</text>
    </svg>
  `;

  const footer = document.createElement('div');
  footer.className = 'map-footer';
  footer.textContent = 'LOOKING: 000° • SECTOR A3';

  card.append(header, svgWrap, footer);
  wrap.appendChild(card);
  container.appendChild(wrap);

  const coneEl = svgWrap.querySelector('#map-look-cone') as SVGGElement | null;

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
    updateHeading(headingDeg: number, sector: string) {
      if (coneEl) {
        coneEl.setAttribute('transform', `translate(${towX}, ${towY}) rotate(${headingDeg.toFixed(1)})`);
      }
      footer.textContent = `LOOKING: ${String(Math.round(headingDeg) % 360).padStart(3, '0')}° • SECTOR ${sector}`;
    },
    dispose() {
      wrap.remove();
    },
  };
}
