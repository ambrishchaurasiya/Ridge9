import { REPORT_DETAIL_OPTIONS } from '../gameplay/anomalyManager';

export interface RadioOverlayController {
  isOpen: () => boolean;
  open: (suggestedSector?: string) => void;
  close: () => void;
  setPowerOnline: (online: boolean) => void;
  setTransmitting: (active: boolean, statusText?: string) => void;
  dispose: () => void;
}

const SECTORS = [
  'A1', 'A2', 'A3', 'A4',
  'B1', 'B2', 'B3', 'B4',
  'C1', 'C2', 'C3', 'C4',
  'D1', 'D2', 'D3', 'D4',
];

export function createRadioOverlay(
  container: HTMLElement,
  callbacks: {
    onSubmit: (sector: string, category: 'hazard' | 'anomaly', detailId: string) => void;
    onClose: () => void;
  },
): RadioOverlayController {
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay hidden';
  wrap.id = 'radio-overlay';

  let openState = false;
  let powerOnline = true;
  let transmitting = false;
  let selectedSector = 'A3';
  let selectedCategory: 'hazard' | 'anomaly' = 'hazard';
  let selectedDetail = REPORT_DETAIL_OPTIONS.hazard[0].id;

  const card = document.createElement('div');
  card.className = 'radio-card';

  const header = document.createElement('div');
  header.className = 'modal-header';
  header.innerHTML = `
    <div>
      <div class="modal-kicker">USFS • 168.55 MHz • CH-09</div>
      <div class="modal-title">DISPATCH REPORT</div>
    </div>
  `;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.textContent = 'ESC';
  closeBtn.addEventListener('click', () => {
    close();
    callbacks.onClose();
  });
  header.appendChild(closeBtn);

  const offlineBanner = document.createElement('div');
  offlineBanner.className = 'radio-offline hidden';
  offlineBanner.textContent = 'NO POWER — RESET BREAKER PANEL INSIDE CABIN [E]';

  const body = document.createElement('div');
  body.className = 'radio-body';

  // Left: Sector grid A1-D4
  const secCol = document.createElement('div');
  secCol.className = 'radio-col';
  const secLabel = document.createElement('div');
  secLabel.className = 'radio-label';
  secLabel.textContent = '1. SECTOR';
  const secGrid = document.createElement('div');
  secGrid.className = 'radio-sector-grid';
  const secButtons = new Map<string, HTMLButtonElement>();
  for (const s of SECTORS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'radio-chip';
    b.textContent = s;
    b.dataset.sector = s;
    b.addEventListener('click', () => {
      selectedSector = s;
      syncSelections();
    });
    secButtons.set(s, b);
    secGrid.appendChild(b);
  }
  secCol.append(secLabel, secGrid);

  // Right: Category + Detail + Transmit
  const rightCol = document.createElement('div');
  rightCol.className = 'radio-col';

  const catLabel = document.createElement('div');
  catLabel.className = 'radio-label';
  catLabel.textContent = '2. REPORT TYPE';
  const catRow = document.createElement('div');
  catRow.className = 'radio-cat-row';

  const hazBtn = document.createElement('button');
  hazBtn.type = 'button';
  hazBtn.className = 'radio-cat-btn';
  hazBtn.textContent = 'HAZARD';
  hazBtn.addEventListener('click', () => {
    selectedCategory = 'hazard';
    selectedDetail = REPORT_DETAIL_OPTIONS.hazard[0].id;
    rebuildDetails();
    syncSelections();
  });

  const anomBtn = document.createElement('button');
  anomBtn.type = 'button';
  anomBtn.className = 'radio-cat-btn';
  anomBtn.textContent = 'ANOMALY';
  anomBtn.addEventListener('click', () => {
    selectedCategory = 'anomaly';
    selectedDetail = REPORT_DETAIL_OPTIONS.anomaly[0].id;
    rebuildDetails();
    syncSelections();
  });
  catRow.append(hazBtn, anomBtn);

  const detLabel = document.createElement('div');
  detLabel.className = 'radio-label';
  detLabel.textContent = '3. DETAIL';
  const detailList = document.createElement('div');
  detailList.className = 'radio-detail-list';

  const statusLine = document.createElement('div');
  statusLine.className = 'radio-status';
  statusLine.textContent = 'Standby — select sector and transmit.';

  const transmitBtn = document.createElement('button');
  transmitBtn.type = 'button';
  transmitBtn.className = 'radio-transmit-btn';
  transmitBtn.id = 'radio-transmit-btn';
  transmitBtn.textContent = 'TRANSMIT REPORT';
  transmitBtn.addEventListener('click', () => {
    if (!powerOnline || transmitting) return;
    callbacks.onSubmit(selectedSector, selectedCategory, selectedDetail);
  });

  rightCol.append(catLabel, catRow, detLabel, detailList, statusLine, transmitBtn);
  body.append(secCol, rightCol);
  card.append(header, offlineBanner, body);
  wrap.appendChild(card);
  container.appendChild(wrap);

  const rebuildDetails = () => {
    detailList.innerHTML = '';
    const opts = REPORT_DETAIL_OPTIONS[selectedCategory];
    for (const opt of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `radio-detail-btn${opt.id === selectedDetail ? ' active' : ''}`;
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        selectedDetail = opt.id;
        syncSelections();
      });
      detailList.appendChild(b);
    }
  };

  const syncSelections = () => {
    secButtons.forEach((btn, key) => {
      btn.classList.toggle('active', key === selectedSector);
    });
    hazBtn.classList.toggle('active-hazard', selectedCategory === 'hazard');
    anomBtn.classList.toggle('active-anomaly', selectedCategory === 'anomaly');
    Array.from(detailList.children).forEach((el, idx) => {
      const opt = REPORT_DETAIL_OPTIONS[selectedCategory][idx];
      el.classList.toggle('active', opt?.id === selectedDetail);
    });
    transmitBtn.disabled = !powerOnline || transmitting;
    offlineBanner.classList.toggle('hidden', powerOnline);
    body.classList.toggle('dimmed', !powerOnline);
  };

  const open = (suggestedSector?: string) => {
    if (suggestedSector && SECTORS.includes(suggestedSector)) {
      selectedSector = suggestedSector;
    }
    openState = true;
    rebuildDetails();
    syncSelections();
    wrap.classList.remove('hidden');
  };

  const close = () => {
    openState = false;
    wrap.classList.add('hidden');
  };

  rebuildDetails();
  syncSelections();

  return {
    isOpen: () => openState,
    open,
    close,
    setPowerOnline(online: boolean) {
      powerOnline = online;
      syncSelections();
    },
    setTransmitting(active: boolean, statusText?: string) {
      transmitting = active;
      transmitBtn.disabled = !powerOnline || transmitting;
      transmitBtn.textContent = active ? 'TRANSMITTING...' : 'TRANSMIT REPORT';
      if (statusText !== undefined) {
        statusLine.textContent = statusText;
      }
    },
    dispose() {
      wrap.remove();
    },
  };
}
