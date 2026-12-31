import type { StoryNoteDef } from '../world/storyNotes';

export interface NoteOverlayController {
  isOpen: () => boolean;
  open: (note: StoryNoteDef, collectedCount: number, totalCount: number) => void;
  close: () => void;
  dispose: () => void;
}

/**
 * Crisp aged-paper torn logbook note reader overlay for Arthur Vance's story arc.
 * Cleanly pauses danger timers while open.
 */
export function createNoteOverlay(
  container: HTMLElement,
  onClose: () => void,
): NoteOverlayController {
  const wrap = document.createElement('div');
  wrap.className = 'modal-overlay hidden';
  wrap.id = 'note-overlay';
  wrap.innerHTML = `
    <div class="note-parchment-card">
      <div class="note-header">
        <div>
          <div class="note-kicker" id="note-kicker">LOGBOOK PAGE · 1/4</div>
          <div class="note-title" id="note-title">NOTE</div>
        </div>
        <button type="button" class="note-close-btn" id="note-close-btn">Close [E]</button>
      </div>
      <div class="note-meta" id="note-meta">Arthur Vance</div>
      <div class="note-body" id="note-body"></div>
      <div class="note-footer">Found at <span id="note-location">Lookout Cabin</span></div>
    </div>
  `;
  container.appendChild(wrap);

  const kickerEl = wrap.querySelector('#note-kicker') as HTMLElement;
  const titleEl = wrap.querySelector('#note-title') as HTMLElement;
  const metaEl = wrap.querySelector('#note-meta') as HTMLElement;
  const bodyEl = wrap.querySelector('#note-body') as HTMLElement;
  const locEl = wrap.querySelector('#note-location') as HTMLElement;

  let openState = false;

  const close = () => {
    if (!openState) return;
    openState = false;
    wrap.classList.add('hidden');
    onClose();
  };

  wrap.querySelector('#note-close-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });

  return {
    isOpen: () => openState,
    open(note, collectedCount, totalCount) {
      openState = true;
      kickerEl.textContent = `LOGBOOK PAGE · ${collectedCount}/${totalCount} FOUND`;
      titleEl.textContent = note.title;
      metaEl.textContent = `${note.dateLabel}  —  ${note.author}`;
      bodyEl.innerHTML = note.body.replace(/\n/g, '<br/>');
      locEl.textContent = note.location;
      wrap.classList.remove('hidden');
    },
    close,
    dispose() {
      wrap.remove();
    },
  };
}
