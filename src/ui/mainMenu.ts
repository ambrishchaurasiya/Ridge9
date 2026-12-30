export interface MainMenuController {
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createMainMenu(
  container: HTMLElement,
  onEnter: () => void,
): MainMenuController {
  const overlay = document.createElement('div');
  overlay.className = 'entry-overlay';
  overlay.id = 'entry-overlay';

  const title = document.createElement('h1');
  title.className = 'entry-title';
  title.textContent = 'RIDGE 9';

  const btn = document.createElement('button');
  btn.className = 'entry-btn';
  btn.id = 'enter-lookout-btn';
  btn.type = 'button';
  btn.textContent = 'Enter Lookout';

  const hints = document.createElement('div');
  hints.className = 'entry-controls';
  hints.innerHTML =
    '<span>WASD</span> Move &nbsp;·&nbsp; <span>MOUSE</span> Look &nbsp;·&nbsp; <span>RMB</span> Binoculars &nbsp;·&nbsp; <span>F</span> Searchlight &nbsp;·&nbsp; <span>P</span> FPS &nbsp;·&nbsp; <span>ESC</span> Release';

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onEnter();
  });

  const bottomGroup = document.createElement('div');
  bottomGroup.className = 'entry-bottom';
  bottomGroup.append(btn, hints);

  overlay.append(title, bottomGroup);
  container.appendChild(overlay);

  return {
    setVisible(visible: boolean) {
      overlay.classList.toggle('hidden', !visible);
    },
    dispose() {
      overlay.remove();
    },
  };
}
