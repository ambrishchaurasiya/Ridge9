import type { PlayerTelemetry } from '../gameplay/playerController';

export interface RenderStats {
  calls: number;
  triangles: number;
}

export interface HudController {
  update: (telemetry: PlayerTelemetry, zoomAmount: number, dt: number, renderStats?: RenderStats) => void;
  toggleFps: () => boolean;
  setFpsVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createHud(container: HTMLElement): HudController {
  // Top compass bearing & sector estimate
  const compass = document.createElement('div');
  compass.className = 'hud-compass';
  compass.id = 'hud-compass';

  const bearingEl = document.createElement('div');
  bearingEl.className = 'hud-compass-bearing';
  bearingEl.textContent = '000° • N';

  const sectorEl = document.createElement('div');
  sectorEl.className = 'hud-compass-sector';
  sectorEl.textContent = 'SECTOR A3';

  compass.append(bearingEl, sectorEl);

  // Subtle center interact reticle
  const reticle = document.createElement('div');
  reticle.className = 'hud-reticle';
  reticle.id = 'hud-reticle';

  // Toggleable FPS & draw-call debug badge (press P)
  const fpsEl = document.createElement('div');
  fpsEl.className = 'hud-fps';
  fpsEl.id = 'hud-fps';
  fpsEl.textContent = '60 FPS · 0 DC · 0k Δ';
  let fpsVisible = false;

  // Dual-lens binocular vignette overlay (SVG cutout mask + subtle reticle)
  const bino = document.createElement('div');
  bino.className = 'binocular-overlay';
  bino.id = 'binocular-overlay';
  bino.innerHTML = `
    <svg class="binocular-mask" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id="binoBlur" x="-15%" y="-15%" width="130%" height="130%">
          <feGaussianBlur stdDeviation="24" />
        </filter>
        <mask id="binoCutout">
          <rect width="1600" height="900" fill="white" />
          <g fill="black">
            <circle cx="560" cy="450" r="395" />
            <circle cx="1040" cy="450" r="395" />
          </g>
        </mask>
        <mask id="binoSoftEdge">
          <rect width="1600" height="900" fill="white" />
          <g fill="black" filter="url(#binoBlur)">
            <circle cx="560" cy="450" r="365" />
            <circle cx="1040" cy="450" r="365" />
          </g>
        </mask>
      </defs>
      <!-- Soft inner optical vignette only around the OUTER rim of the combined dual-lens silhouette -->
      <rect width="1600" height="900" fill="rgba(6,5,4,0.68)" mask="url(#binoSoftEdge)" />
      <!-- Hard crisp binocular housing border -->
      <rect width="1600" height="900" fill="#050403" mask="url(#binoCutout)" />
    </svg>
    <div class="binocular-reticle">
      <div class="binocular-center-gap"></div>
    </div>
    <div class="binocular-zoom-tag">4.0×</div>
  `;

  container.append(bino, compass, reticle, fpsEl);

  let frameAccum = 0;
  let frameCount = 0;
  let lastHeading = '';
  let lastSector = '';

  return {
    update(telemetry: PlayerTelemetry, zoomAmount: number, dt: number, renderStats?: RenderStats) {
      const roundedDeg = Math.round(telemetry.headingDeg) % 360;
      const degStr = `${String(roundedDeg).padStart(3, '0')}° • ${telemetry.cardinal}`;
      if (degStr !== lastHeading) {
        bearingEl.textContent = degStr;
        lastHeading = degStr;
      }

      const secStr = `SECTOR ${telemetry.sector}`;
      if (secStr !== lastSector) {
        sectorEl.textContent = secStr;
        lastSector = secStr;
      }

      // Smoothly cross-fade center dot into binocular optics overlay
      bino.style.opacity = zoomAmount > 0.02 ? zoomAmount.toFixed(3) : '0';
      reticle.style.opacity = Math.max(0, 1 - zoomAmount * 1.4).toFixed(3);

      // Rolling FPS + draw calls + triangles readout updated every 0.35s (and immediately on first visible frame)
      if (fpsVisible) {
        frameAccum += dt;
        frameCount += 1;
        if (frameAccum >= 0.35 || fpsEl.textContent?.includes('0 DC')) {
          const fps = Math.max(1, Math.round(frameCount / Math.max(frameAccum, 0.001)));
          if (renderStats) {
            const triStr =
              renderStats.triangles >= 1000
                ? `${Math.round(renderStats.triangles / 1000)}k`
                : `${renderStats.triangles}`;
            fpsEl.textContent = `${fps} FPS · ${renderStats.calls} DC · ${triStr} Δ`;
          } else {
            fpsEl.textContent = `${fps} FPS`;
          }
          frameAccum = 0;
          frameCount = 0;
        }
      }
    },
    toggleFps(): boolean {
      fpsVisible = !fpsVisible;
      fpsEl.classList.toggle('visible', fpsVisible);
      return fpsVisible;
    },
    setFpsVisible(visible: boolean) {
      fpsVisible = visible;
      fpsEl.classList.toggle('visible', fpsVisible);
    },
    dispose() {
      bino.remove();
      compass.remove();
      reticle.remove();
      fpsEl.remove();
    },
  };
}
