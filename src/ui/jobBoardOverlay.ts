import {
  CARGO_DEFS,
  CARGO_ORDER,
  buildContract,
  calculateContractPayout,
  generateContractBoard,
  getContractDestinations,
  type CargoTypeId,
  type ContractConditions,
  type ContractTimeMode,
  type ContractWeatherMode,
  type DeliveryContract,
} from '../gameplay/deliveryContracts';

export interface JobBoardController {
  isOpen: () => boolean;
  open: (worldSeed: string, cash: number, activeContract: DeliveryContract | null) => void;
  close: () => void;
  setCustomCondition: (patch: Partial<ContractConditions>) => void;
  refreshBoard: (worldSeed: string) => void;
  dispose: () => void;
}

const CARD_STYLE = `
  background: rgba(16, 22, 26, 0.95);
  border: 1px solid rgba(232, 179, 109, 0.36);
  border-radius: 6px;
  width: min(920px, 95vw);
  max-height: 94vh;
  overflow-y: auto;
  padding: 14px 18px;
  color: #f3e8d2;
  font-family: 'IBM Plex Mono', monospace;
  box-shadow: 0 24px 70px rgba(0,0,0,0.68);
`;

export function createJobBoardOverlay(
  container: HTMLElement,
  callbacks: {
    onAcceptContract: (contract: DeliveryContract) => void;
    onCancelContract: () => void;
    onClose: () => void;
    onUiClick?: () => void;
  },
): JobBoardController {
  const wrap = document.createElement('div');
  wrap.id = 'job-board-overlay';
  wrap.className = 'modal-overlay hidden';

  const card = document.createElement('div');
  card.style.cssText = CARD_STYLE;
  card.addEventListener('click', (e) => e.stopPropagation());
  wrap.appendChild(card);
  container.appendChild(wrap);

  let isOpenState = false;
  let boardSeed = 'RIDGE9';
  let refreshCount = 0;
  let contracts: DeliveryContract[] = [];
  let customDestIdx = 0;
  let customCargo: CargoTypeId = 'medicine_crate';
  let customCond: ContractConditions = {
    roadRoughness: 25,
    mudSnowSlip: 20,
    weather: 'clear',
    fogDensity: 20,
    timeOfDay: 'sunset',
  };
  let curCash = 0;
  let curActive: DeliveryContract | null = null;

  const stop = (el: HTMLElement) => {
    el.addEventListener('click', (e) => e.stopPropagation());
    el.addEventListener('keydown', (e) => e.stopPropagation());
  };

  const render = () => {
    const dests = getContractDestinations();
    if (customDestIdx >= dests.length) customDestIdx = 0;
    const selectedDest = dests[customDestIdx] ?? dests[0];
    const customPayout = calculateContractPayout(selectedDest.distanceM, customCargo, customCond);
    const previewContract = buildContract(selectedDest, customCargo, customCond, refreshCount + 99);

    const activeHtml = curActive
      ? `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;margin-bottom:9px;background:rgba(232,179,109,0.14);border:1px solid rgba(232,179,109,0.42);border-radius:4px;font-size:10px;">
           <span>ACTIVE: <strong>${CARGO_DEFS[curActive.cargoId].name}</strong> → ${curActive.destinationName} (${curActive.distanceM}m · Integrity ${Math.round(curActive.integrity)}%)</span>
           <button type="button" id="jb-cancel-active" style="padding:3px 8px;background:rgba(196,68,48,0.22);border:1px solid rgba(232,96,74,0.5);color:#ffd2c8;border-radius:3px;font:500 9px 'IBM Plex Mono',monospace;cursor:pointer;">CANCEL RUN</button>
         </div>`
      : '';

    const cardsHtml = contracts
      .map((c, idx) => {
        const cargo = CARGO_DEFS[c.cargoId];
        const tier = idx === 0 ? 'EASY' : idx === 1 ? 'STANDARD' : 'HIGH RISK';
        const tierCol = idx === 0 ? '#90d890' : idx === 1 ? '#f2c16b' : '#f27862';
        return `
          <div style="display:flex;flex-direction:column;justify-content:space-between;padding:9px 11px;background:rgba(255,245,225,0.04);border:1px solid rgba(232,179,109,0.24);border-radius:4px;">
            <div>
              <div style="display:flex;justify-content:space-between;font-size:9px;letter-spacing:0.12em;margin-bottom:3px;">
                <span style="color:${tierCol};font-weight:600;">${tier}</span>
                <span style="color:rgba(243,232,210,0.55);">${c.contractCode} · ${c.distanceM}m</span>
              </div>
              <div style="font-size:12px;font-weight:600;color:#fff2d6;margin-bottom:2px;">${c.destinationName}</div>
              <div style="font-size:10px;color:${cargo.accentHex};margin-bottom:5px;">■ ${cargo.name} <span style="color:rgba(243,232,210,0.5);">(${cargo.weightLabel})</span></div>
              <div style="font-size:9px;line-height:1.45;color:rgba(243,232,210,0.72);">
                ${c.conditions.timeOfDay.toUpperCase()} · ${c.conditions.weather.toUpperCase()} · FOG ${c.conditions.fogDensity}%<br/>
                ROUGH ${c.conditions.roadRoughness}% · SLIP ${c.conditions.mudSnowSlip}%
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;padding-top:6px;border-top:1px solid rgba(232,179,109,0.16);">
              <span style="font-size:15px;font-weight:700;color:#ffcb6b;">$${c.totalPayout}</span>
              <button type="button" class="jb-accept-card" data-idx="${idx}" style="padding:5px 10px;background:#d89744;border:none;border-radius:3px;color:#14110c;font:600 9px 'IBM Plex Mono',monospace;letter-spacing:0.1em;cursor:pointer;">ACCEPT JOB</button>
            </div>
          </div>`;
      })
      .join('');

    const destOptions = dests
      .map((d, i) => `<option value="${i}" ${i === customDestIdx ? 'selected' : ''}>${d.name} (${d.distanceM}m · ${d.regionLabel})</option>`)
      .join('');
    const cargoOptions = CARGO_ORDER
      .map((cid) => `<option value="${cid}" ${cid === customCargo ? 'selected' : ''}>${CARGO_DEFS[cid].name} (${CARGO_DEFS[cid].weightLabel})</option>`)
      .join('');

    const pillRow = (label: string, key: 'weather' | 'timeOfDay', values: string[], active: string) =>
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
         <span style="width:76px;font-size:9px;color:rgba(243,232,210,0.65);letter-spacing:0.08em;">${label}</span>
         ${values
           .map(
             (v) =>
               `<button type="button" class="jb-pill" data-k="${key}" data-v="${v}"
                 style="padding:3px 7px;border-radius:3px;cursor:pointer;font:500 9px 'IBM Plex Mono',monospace;
                 background:${v === active ? '#e8b36d' : 'rgba(255,255,255,0.06)'};
                 color:${v === active ? '#15120d' : '#efe3cc'};
                 border:1px solid ${v === active ? '#ffdca8' : 'rgba(232,179,109,0.25)'};">${v.toUpperCase()}</button>`,
           )
           .join('')}
       </div>`;

    const sliderRow = (id: string, label: string, val: number) =>
      `<div style="display:flex;align-items:center;gap:8px;">
         <span style="width:108px;font-size:9px;color:rgba(243,232,210,0.72);letter-spacing:0.06em;">${label}</span>
         <input id="${id}" type="range" min="0" max="100" step="5" value="${val}" style="flex:1;accent-color:#e8b36d;height:14px;" />
         <span style="width:32px;text-align:right;font-size:10px;color:#ffdca8;" id="${id}-val">${val}%</span>
       </div>`;

    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div>
          <div style="font-size:9px;letter-spacing:0.18em;color:#e8b36d;">RIDGE 9 DISPATCH · SEED ${boardSeed}</div>
          <div style="font-size:18px;font-weight:700;letter-spacing:0.06em;color:#fff4de;">DELIVERY JOB BOARD</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span style="padding:4px 9px;background:rgba(92,168,104,0.18);border:1px solid rgba(112,208,128,0.45);border-radius:3px;font-size:11px;color:#a8f0b0;font-weight:600;">$${curCash}</span>
          <button type="button" id="jb-reroll" style="padding:4px 9px;background:rgba(232,179,109,0.12);border:1px solid rgba(232,179,109,0.38);border-radius:3px;color:#ffdca8;font:500 9px 'IBM Plex Mono',monospace;cursor:pointer;">NEW JOBS</button>
          <button type="button" id="jb-close" class="modal-close-btn">ESC / J</button>
        </div>
      </div>

      ${activeHtml}

      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:10px;">
        ${cardsHtml}
      </div>

      <div style="padding:10px 13px;background:rgba(10,14,17,0.82);border:1px solid rgba(232,179,109,0.32);border-radius:5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;">
          <span style="font-size:10px;letter-spacing:0.14em;color:#ffdca8;font-weight:600;">CUSTOM CONTRACT BUILDER · ${previewContract.contractCode}</span>
          <span style="font-size:10px;color:rgba(243,232,210,0.6);">MULTIPLIER ×${customPayout.multiplier.toFixed(2)}</span>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
          <label style="font-size:9px;color:rgba(243,232,210,0.65);display:flex;flex-direction:column;gap:3px;">
            DESTINATION
            <select id="jb-custom-dest" style="padding:5px;background:#141b20;border:1px solid rgba(232,179,109,0.35);color:#fff2d6;border-radius:3px;font:500 10px 'IBM Plex Mono',monospace;">${destOptions}</select>
          </label>
          <label style="font-size:9px;color:rgba(243,232,210,0.65);display:flex;flex-direction:column;gap:3px;">
            CARGO TYPE
            <select id="jb-custom-cargo" style="padding:5px;background:#141b20;border:1px solid rgba(232,179,109,0.35);color:#fff2d6;border-radius:3px;font:500 10px 'IBM Plex Mono',monospace;">${cargoOptions}</select>
          </label>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px 14px;margin-bottom:8px;">
          ${sliderRow('jb-s-rough', 'ROAD ROUGHNESS', customCond.roadRoughness)}
          ${sliderRow('jb-s-slip', 'MUD / SNOW SLIP', customCond.mudSnowSlip)}
          ${sliderRow('jb-s-fog', 'FOG DENSITY', customCond.fogDensity)}
          <div></div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:6px 18px;margin-bottom:9px;">
          ${pillRow('WEATHER', 'weather', ['clear', 'mist', 'rain', 'thunderstorm'], customCond.weather)}
          ${pillRow('TIME', 'timeOfDay', ['dawn', 'sunset', 'twilight', 'night'], customCond.timeOfDay)}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid rgba(232,179,109,0.22);">
          <div>
            <span style="font-size:9px;color:rgba(243,232,210,0.6);display:block;">BASE $${customPayout.basePay} + RISK BONUS $${customPayout.riskBonus}</span>
            <span id="jb-custom-payout" style="font-size:18px;font-weight:700;color:#ffcb6b;">PAYOUT: $${customPayout.totalPayout}</span>
          </div>
          <button type="button" id="jb-accept-custom" style="padding:8px 18px;background:#e8a94a;border:none;border-radius:4px;color:#14110c;font:700 11px 'IBM Plex Mono',monospace;letter-spacing:0.12em;cursor:pointer;">ACCEPT JOB</button>
        </div>
      </div>
    `;

    card.querySelector('#jb-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      close();
      callbacks.onClose();
    });
    card.querySelector('#jb-reroll')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      refreshCount += 1;
      contracts = generateContractBoard(boardSeed, refreshCount);
      render();
    });
    card.querySelector('#jb-cancel-active')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      callbacks.onCancelContract();
      curActive = null;
      render();
    });
    card.querySelectorAll('.jb-accept-card').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onUiClick?.();
        const idx = Number((btn as HTMLElement).dataset.idx ?? '0');
        const chosen = contracts[idx];
        if (chosen) {
          close();
          callbacks.onAcceptContract(chosen);
        }
      });
    });

    const destSel = card.querySelector('#jb-custom-dest') as HTMLSelectElement | null;
    if (destSel) {
      stop(destSel);
      destSel.addEventListener('change', () => {
        customDestIdx = Number(destSel.value) || 0;
        render();
      });
    }
    const cargoSel = card.querySelector('#jb-custom-cargo') as HTMLSelectElement | null;
    if (cargoSel) {
      stop(cargoSel);
      cargoSel.addEventListener('change', () => {
        customCargo = cargoSel.value as CargoTypeId;
        render();
      });
    }

    const bindSlider = (id: string, key: 'roadRoughness' | 'mudSnowSlip' | 'fogDensity') => {
      const inp = card.querySelector(`#${id}`) as HTMLInputElement | null;
      const valEl = card.querySelector(`#${id}-val`) as HTMLElement | null;
      if (!inp) return;
      stop(inp);
      inp.addEventListener('input', () => {
        customCond[key] = Number(inp.value);
        if (valEl) valEl.textContent = `${customCond[key]}%`;
        const p = calculateContractPayout(selectedDest.distanceM, customCargo, customCond);
        const poEl = card.querySelector('#jb-custom-payout') as HTMLElement | null;
        if (poEl) poEl.textContent = `PAYOUT: $${p.totalPayout}`;
      });
    };
    bindSlider('jb-s-rough', 'roadRoughness');
    bindSlider('jb-s-slip', 'mudSnowSlip');
    bindSlider('jb-s-fog', 'fogDensity');

    card.querySelectorAll('.jb-pill').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onUiClick?.();
        const k = (btn as HTMLElement).dataset.k;
        const v = (btn as HTMLElement).dataset.v;
        if (k === 'weather' && v) customCond.weather = v as ContractWeatherMode;
        if (k === 'timeOfDay' && v) customCond.timeOfDay = v as ContractTimeMode;
        render();
      });
    });

    card.querySelector('#jb-accept-custom')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      const contract = buildContract(selectedDest, customCargo, customCond, refreshCount + 99);
      close();
      callbacks.onAcceptContract(contract);
    });
  };

  const close = () => {
    isOpenState = false;
    wrap.classList.add('hidden');
  };

  return {
    isOpen: () => isOpenState,
    open(worldSeed, cash, activeContract) {
      boardSeed = worldSeed;
      curCash = cash;
      curActive = activeContract;
      if (contracts.length === 0) contracts = generateContractBoard(boardSeed, refreshCount);
      isOpenState = true;
      render();
      wrap.classList.remove('hidden');
    },
    close,
    refreshBoard(worldSeed) {
      boardSeed = worldSeed;
      contracts = generateContractBoard(boardSeed, refreshCount);
      if (isOpenState) render();
    },
    setCustomCondition(patch) {
      customCond = { ...customCond, ...patch };
      if (isOpenState) render();
    },
    dispose() {
      wrap.remove();
    },
  };
}
