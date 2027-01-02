import { CARGO_DEFS, type DeliveryContract } from '../gameplay/deliveryContracts';
import type { SecretDef } from '../gameplay/secrets';

export interface CareerHudState {
  visible: boolean;
  cash: number;
  deliveries: number;
  secretsFound: number;
  secretsTotal: number;
  jeepFuelPct: number;
  inVehicle: boolean;
  activeContract: DeliveryContract | null;
  distanceM: number;
}

export interface DeliveryCompleteCard {
  destinationName: string;
  cargoName: string;
  basePay: number;
  riskBonus: number;
  damagePenalty: number;
  netPay: number;
  totalCash: number;
  deliveriesCompleted: number;
  outpostPoweredNew: boolean;
}

export interface CareerHudController {
  update: (state: CareerHudState) => void;
  showDeliveryComplete: (card: DeliveryCompleteCard) => void;
  hideDeliveryComplete: () => void;
  isDeliveryCardOpen: () => boolean;
  showSecretFound: (secret: SecretDef, found: number, total: number) => void;
  dispose: () => void;
}

/**
 * Clean minimal Career HUD Chip + Delivery Complete Card + Secret Found Toast
 */
export function createCareerHud(
  container: HTMLElement,
  callbacks: {
    onNextJob: () => void;
    onContinueFree: () => void;
  },
): CareerHudController {
  // 1) Compact Top-Left Career Status & Active Objective Chip
  const chip = document.createElement('div');
  chip.id = 'career-hud-chip';
  chip.className = 'hidden';
  chip.style.cssText = `
    position: fixed;
    top: 14px;
    left: 16px;
    z-index: 25;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-family: 'IBM Plex Mono', monospace;
  `;

  const topLine = document.createElement('div');
  topLine.style.cssText = `
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 11px;
    background: rgba(14, 18, 22, 0.78);
    border: 1px solid rgba(232, 179, 109, 0.34);
    border-radius: 4px;
    color: #f3e8d2;
    font-size: 11px;
    letter-spacing: 0.06em;
    backdrop-filter: blur(4px);
  `;

  const jobLine = document.createElement('div');
  jobLine.style.cssText = `
    display: none;
    flex-direction: column;
    gap: 2px;
    padding: 7px 11px;
    background: rgba(18, 22, 24, 0.84);
    border: 1px solid rgba(242, 184, 84, 0.56);
    border-left: 3px solid #f2b854;
    border-radius: 4px;
    color: #fff2d6;
    font-size: 11px;
  `;
  chip.append(topLine, jobLine);

  // 2) Delivery Complete Payout Card
  const completeWrap = document.createElement('div');
  completeWrap.id = 'delivery-complete-overlay';
  completeWrap.className = 'modal-overlay hidden';
  let completeOpen = false;

  // 3) Secret Found crisp mini-banner
  const secretToast = document.createElement('div');
  secretToast.id = 'secret-found-toast';
  secretToast.className = 'hidden';
  secretToast.style.cssText = `
    position: fixed;
    bottom: 84px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 40;
    pointer-events: none;
    max-width: 480px;
    padding: 12px 18px;
    background: rgba(16, 20, 24, 0.92);
    border: 1px solid rgba(232, 179, 109, 0.58);
    border-radius: 5px;
    color: #fff0d4;
    font-family: 'IBM Plex Mono', monospace;
    text-align: center;
    box-shadow: 0 12px 40px rgba(0,0,0,0.55);
  `;
  let secretTimer: number | null = null;

  container.append(chip, completeWrap, secretToast);

  return {
    update(st) {
      chip.classList.toggle('hidden', !st.visible);
      if (!st.visible) return;

      const fuelCol = st.jeepFuelPct < 22 ? '#ff8470' : '#ffdca8';
      topLine.innerHTML = `
        <span style="color:#a8f0b0;font-weight:700;">$${st.cash}</span>
        <span style="color:rgba(243,232,210,0.45);">·</span>
        <span>${st.deliveries} DELIV</span>
        <span style="color:rgba(243,232,210,0.45);">·</span>
        <span style="color:#ffdca8;">SECRETS ${st.secretsFound}/${st.secretsTotal}</span>
        <span style="color:rgba(243,232,210,0.45);">·</span>
        <span style="color:${fuelCol};">FUEL ${Math.round(st.jeepFuelPct)}%</span>
        <span style="color:rgba(243,232,210,0.45);">·</span>
        <span style="color:rgba(232,179,109,0.9);">[J] JOBS · [U] GARAGE</span>
      `;

      if (st.activeContract) {
        const cargo = CARGO_DEFS[st.activeContract.cargoId];
        const integ = Math.round(st.activeContract.integrity);
        const intCol = integ < 60 ? '#ff8c75' : integ < 85 ? '#ffd478' : '#a8f0b0';
        jobLine.style.display = 'flex';
        jobLine.innerHTML = `
          <div style="display:flex;justify-content:space-between;gap:18px;">
            <strong style="color:#ffcf70;">▸ ${st.activeContract.destinationName}</strong>
            <span style="color:#fff4de;font-weight:700;">${Math.round(st.distanceM)}m</span>
          </div>
          <div style="display:flex;gap:10px;font-size:10px;color:rgba(243,232,210,0.78);">
            <span>${cargo.name}</span>
            <span>·</span>
            <span style="color:${intCol};">INT ${integ}%</span>
            <span>·</span>
            <span style="color:#a8f0b0;">$${st.activeContract.totalPayout}</span>
          </div>
        `;
      } else {
        jobLine.style.display = 'none';
      }
    },

    showDeliveryComplete(c) {
      completeOpen = true;
      completeWrap.innerHTML = `
        <div class="status-card" style="max-width:440px;font-family:'IBM Plex Mono',monospace;">
          <div class="modal-kicker" style="color:#a8f0b0;">DELIVERY COMPLETE${c.outpostPoweredNew ? ' · OUTPOST POWERED ON' : ''}</div>
          <div class="modal-title" style="margin-bottom:8px;">${c.destinationName}</div>
          <div style="font-size:11px;color:rgba(243,232,210,0.72);margin-bottom:14px;">${c.cargoName}</div>
          <div style="display:flex;flex-direction:column;gap:5px;padding:12px 14px;background:rgba(255,245,225,0.05);border:1px solid rgba(232,179,109,0.25);border-radius:4px;font-size:12px;margin-bottom:14px;">
            <div style="display:flex;justify-content:space-between;"><span>Base Pay</span><span>$${c.basePay}</span></div>
            <div style="display:flex;justify-content:space-between;color:#ffdca8;"><span>Risk Bonus</span><span>+$${c.riskBonus}</span></div>
            ${c.damagePenalty > 0 ? `<div style="display:flex;justify-content:space-between;color:#ff8f7a;"><span>Damage Penalty</span><span>-$${c.damagePenalty}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;border-top:1px solid rgba(232,179,109,0.28);padding-top:6px;margin-top:3px;font-size:16px;font-weight:700;color:#a8f0b0;">
              <span>EARNED</span><span>+$${c.netPay}</span>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;color:rgba(243,232,210,0.75);margin-bottom:14px;">
            <span>TOTAL CASH: <strong style="color:#fff2d6;">$${c.totalCash}</strong></span>
            <span>DELIVERIES: <strong style="color:#fff2d6;">${c.deliveriesCompleted}</strong></span>
          </div>
          <div class="status-btn-stack">
            <button type="button" class="entry-btn" id="dc-next-job">Next Job [J]</button>
            <button type="button" class="secondary-btn" id="dc-continue">Continue</button>
          </div>
        </div>
      `;
      completeWrap.querySelector('#dc-next-job')?.addEventListener('click', (e) => {
        e.stopPropagation();
        completeOpen = false;
        completeWrap.classList.add('hidden');
        callbacks.onNextJob();
      });
      completeWrap.querySelector('#dc-continue')?.addEventListener('click', (e) => {
        e.stopPropagation();
        completeOpen = false;
        completeWrap.classList.add('hidden');
        callbacks.onContinueFree();
      });
      completeWrap.classList.remove('hidden');
    },

    hideDeliveryComplete() {
      completeOpen = false;
      completeWrap.classList.add('hidden');
    },

    isDeliveryCardOpen: () => completeOpen,

    showSecretFound(secret, found, total) {
      if (secretTimer !== null) window.clearTimeout(secretTimer);
      secretToast.innerHTML = `
        <div style="font-size:10px;letter-spacing:0.16em;color:#ffdca8;margin-bottom:4px;">SECRET DISCOVERED · ${found}/${total} · <span style="color:#a8f0b0;">+$${secret.reward}</span></div>
        <div style="font-size:13px;font-weight:700;margin-bottom:4px;">${secret.title}</div>
        <div style="font-size:11px;line-height:1.45;color:rgba(243,232,210,0.82);font-style:italic;">"${secret.logText}"</div>
      `;
      secretToast.classList.remove('hidden');
      secretTimer = window.setTimeout(() => {
        secretToast.classList.add('hidden');
        secretTimer = null;
      }, 6500);
    },

    dispose() {
      if (secretTimer !== null) window.clearTimeout(secretTimer);
      chip.remove();
      completeWrap.remove();
      secretToast.remove();
    },
  };
}
