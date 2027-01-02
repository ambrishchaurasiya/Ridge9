import {
  UPGRADE_DEFS,
  UPGRADE_ORDER,
  getNextUpgradeCost,
  type UpgradeId,
  type UpgradeLevels,
} from '../gameplay/upgrades';

export interface GarageController {
  isOpen: () => boolean;
  open: (cash: number, upgrades: UpgradeLevels, jeepFuelPct: number, nearGarage: boolean) => void;
  close: () => void;
  sync: (cash: number, upgrades: UpgradeLevels, jeepFuelPct: number, nearGarage: boolean) => void;
  dispose: () => void;
}

export function createGarageOverlay(
  container: HTMLElement,
  callbacks: {
    onBuyUpgrade: (id: UpgradeId) => boolean;
    onRefuelFree: () => void;
    onClose: () => void;
    onUiClick?: () => void;
  },
): GarageController {
  const wrap = document.createElement('div');
  wrap.id = 'garage-overlay';
  wrap.className = 'modal-overlay hidden';

  const card = document.createElement('div');
  card.style.cssText = `
    background: rgba(16, 22, 26, 0.94);
    border: 1px solid rgba(232, 179, 109, 0.36);
    border-radius: 6px;
    width: min(880px, 95vw);
    max-height: 94vh;
    overflow-y: auto;
    padding: 16px 20px;
    color: #f3e8d2;
    font-family: 'IBM Plex Mono', monospace;
    box-shadow: 0 24px 70px rgba(0,0,0,0.68);
  `;
  card.addEventListener('click', (e) => e.stopPropagation());
  wrap.appendChild(card);
  container.appendChild(wrap);

  let isOpenState = false;
  let curCash = 0;
  let curUpgrades: UpgradeLevels = {
    fuelTank: 0,
    lightbar: 0,
    tires: 0,
    heatedCab: 0,
    turboEngine: 0,
    suspension: 0,
  };
  let curFuel = 100;
  let canRefuel = true;

  const render = () => {
    const itemsHtml = UPGRADE_ORDER.map((id) => {
      const def = UPGRADE_DEFS[id];
      const lv = curUpgrades[id];
      const cost = getNextUpgradeCost(id, lv);
      const affordable = cost !== null && curCash >= cost;
      const pips = [0, 1, 2]
        .map(
          (i) =>
            `<span style="display:inline-block;width:14px;height:6px;border-radius:2px;margin-right:3px;background:${i < lv ? '#e8b36d' : 'rgba(255,255,255,0.12)'};"></span>`,
        )
        .join('');
      const nextLabel = cost === null ? 'MAXED' : def.levelLabels[lv + 1];
      return `
        <div style="display:flex;flex-direction:column;justify-content:space-between;gap:8px;padding:10px 12px;background:rgba(255,245,225,0.04);border:1px solid rgba(232,179,109,0.22);border-radius:4px;">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px;">
              <span style="font-size:11px;font-weight:700;color:#fff2d6;">${def.name}</span>
              <span style="font-size:8px;letter-spacing:0.12em;padding:2px 5px;background:rgba(232,179,109,0.14);color:#ffdca8;border-radius:2px;white-space:nowrap;">${def.shortTag}</span>
            </div>
            <div style="font-size:9.5px;color:rgba(243,232,210,0.68);line-height:1.4;margin-bottom:6px;">${def.desc}</div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:6px;border-top:1px solid rgba(232,179,109,0.14);">
            <div style="display:flex;flex-direction:column;gap:2px;">
              <div style="display:flex;align-items:center;gap:4px;">${pips}</div>
              <span style="font-size:9px;color:#ffdca8;">LV ${lv}/3 · ${nextLabel}</span>
            </div>
            <button type="button" class="garage-buy-btn" id="garage-buy-${id}" data-id="${id}" ${!affordable ? 'disabled' : ''}
              style="padding:6px 12px;border-radius:3px;border:1px solid ${cost === null ? 'rgba(112,208,128,0.4)' : affordable ? '#ffdca8' : 'rgba(255,255,255,0.14)'};
              background:${cost === null ? 'rgba(92,168,104,0.18)' : affordable ? '#e8a94a' : 'rgba(255,255,255,0.06)'};
              color:${cost === null ? '#a8f0b0' : affordable ? '#14110c' : 'rgba(255,255,255,0.35)'};
              font:700 10px 'IBM Plex Mono',monospace;cursor:${affordable ? 'pointer' : 'default'};white-space:nowrap;">
              ${cost === null ? 'MAXED' : `BUY · $${cost}`}
            </button>
          </div>
        </div>
      `;
    }).join('');

    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div>
          <div style="font-size:9px;letter-spacing:0.18em;color:#e8b36d;">RIDGE 9 MAINTENANCE BAY</div>
          <div style="font-size:18px;font-weight:700;letter-spacing:0.06em;color:#fff4de;">4×4 GARAGE &amp; UPGRADES</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span id="garage-cash" style="padding:4px 11px;background:rgba(92,168,104,0.18);border:1px solid rgba(112,208,128,0.45);border-radius:3px;font-size:13px;color:#a8f0b0;font-weight:700;">$${curCash}</span>
          <button type="button" id="garage-close" class="modal-close-btn">ESC / U</button>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 12px;margin-bottom:10px;background:rgba(255,245,225,0.05);border:1px solid rgba(232,179,109,0.2);border-radius:4px;font-size:10px;">
        <span>4×4 TANK LEVEL: <strong style="color:${curFuel < 25 ? '#ff8b78' : '#ffdca8'};">${Math.round(curFuel)}%</strong></span>
        <button type="button" id="garage-refuel-btn" ${!canRefuel || curFuel >= 99 ? 'disabled' : ''}
          style="padding:4px 11px;border-radius:3px;border:1px solid rgba(232,179,109,0.42);background:${canRefuel && curFuel < 99 ? 'rgba(232,179,109,0.2)' : 'rgba(255,255,255,0.05)'};color:${canRefuel && curFuel < 99 ? '#ffe6ba' : 'rgba(255,255,255,0.35)'};font:600 9px 'IBM Plex Mono',monospace;cursor:${canRefuel && curFuel < 99 ? 'pointer' : 'default'};">
          ${curFuel >= 99 ? 'TANK FULL' : canRefuel ? 'REFUEL 4×4 (FREE)' : 'PARK AT RIDGE 9 TO REFUEL'}
        </button>
      </div>

      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;">
        ${itemsHtml}
      </div>
    `;

    card.querySelector('#garage-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      close();
      callbacks.onClose();
    });
    card.querySelector('#garage-refuel-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onUiClick?.();
      callbacks.onRefuelFree();
    });
    card.querySelectorAll('.garage-buy-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = (btn as HTMLElement).dataset.id as UpgradeId;
        if (id && callbacks.onBuyUpgrade(id)) {
          callbacks.onUiClick?.();
        }
      });
    });
  };

  const close = () => {
    isOpenState = false;
    wrap.classList.add('hidden');
  };

  return {
    isOpen: () => isOpenState,
    open(cash, upgrades, jeepFuelPct, nearGarage) {
      curCash = cash;
      curUpgrades = { ...upgrades };
      curFuel = jeepFuelPct;
      canRefuel = nearGarage;
      isOpenState = true;
      render();
      wrap.classList.remove('hidden');
    },
    sync(cash, upgrades, jeepFuelPct, nearGarage) {
      curCash = cash;
      curUpgrades = { ...upgrades };
      curFuel = jeepFuelPct;
      canRefuel = nearGarage;
      if (isOpenState) render();
    },
    close,
    dispose() {
      wrap.remove();
    },
  };
}
