export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  zoomHeld: boolean;
  pointerLocked: boolean;
  isDragging: boolean;
}

export interface InputCallbacks {
  onToggleSearchlight?: () => void;
  onToggleFps?: () => void;
  onSelectMood?: (id: 1 | 2 | 3 | 4 | 5) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onMouseDelta?: (dx: number, dy: number) => void;
  onZoomChange?: (zoomed: boolean) => void;
}

export class InputManager {
  public readonly state: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    zoomHeld: false,
    pointerLocked: false,
    isDragging: false,
  };

  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: InputCallbacks;
  private lastMouseX = 0;
  private lastMouseY = 0;

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    const key = e.key.toLowerCase();

    if (e.code === 'KeyW' || e.code === 'ArrowUp' || key === 'w') {
      this.state.forward = true;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown' || key === 's') {
      this.state.backward = true;
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft' || key === 'a') {
      this.state.left = true;
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight' || key === 'd') {
      this.state.right = true;
    } else if (e.code === 'KeyF' || key === 'f') {
      this.callbacks.onToggleSearchlight?.();
    } else if (e.code === 'KeyP' || key === 'p') {
      this.callbacks.onToggleFps?.();
    } else if (e.code === 'Digit1' || key === '1') {
      this.callbacks.onSelectMood?.(1);
    } else if (e.code === 'Digit2' || key === '2') {
      this.callbacks.onSelectMood?.(2);
    } else if (e.code === 'Digit3' || key === '3') {
      this.callbacks.onSelectMood?.(3);
    } else if (e.code === 'Digit4' || key === '4') {
      this.callbacks.onSelectMood?.(4);
    } else if (e.code === 'Digit5' || key === '5') {
      this.callbacks.onSelectMood?.(5);
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();

    if (e.code === 'KeyW' || e.code === 'ArrowUp' || key === 'w') {
      this.state.forward = false;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown' || key === 's') {
      this.state.backward = false;
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft' || key === 'a') {
      this.state.left = false;
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight' || key === 'd') {
      this.state.right = false;
    }
  };

  private readonly handleMouseDown = (e: MouseEvent) => {
    if (e.button === 2) {
      this.state.zoomHeld = true;
      this.callbacks.onZoomChange?.(true);
      return;
    }
    if (e.button === 0 && !this.state.pointerLocked) {
      this.state.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private readonly handleMouseUp = (e: MouseEvent) => {
    if (e.button === 2) {
      this.state.zoomHeld = false;
      this.callbacks.onZoomChange?.(false);
    }
    if (e.button === 0) {
      this.state.isDragging = false;
    }
  };

  private readonly handleMouseMove = (e: MouseEvent) => {
    if (this.state.pointerLocked) {
      // Guard against occasional large spike frames after pointer lock engages
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.callbacks.onMouseDelta?.(e.movementX, e.movementY);
    } else if (this.state.isDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.callbacks.onMouseDelta?.(dx, dy);
    }
  };

  private readonly handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private readonly handlePointerLockChange = () => {
    const locked = document.pointerLockElement === this.canvas;
    this.state.pointerLocked = locked;
    if (!locked) {
      this.state.isDragging = false;
    }
    this.callbacks.onPointerLockChange?.(locked);
  };

  private readonly handleWindowBlur = () => {
    this.state.forward = false;
    this.state.backward = false;
    this.state.left = false;
    this.state.right = false;
    this.state.isDragging = false;
    if (this.state.zoomHeld) {
      this.state.zoomHeld = false;
      this.callbacks.onZoomChange?.(false);
    }
  };

  constructor(canvas: HTMLCanvasElement, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('blur', this.handleWindowBlur);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  public requestPointerLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    try {
      const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          // Graceful fallback: drag-to-look remains available if pointer lock is blocked
        });
      }
    } catch {
      // Ignore in sandboxed contexts that disallow pointer lock
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
  }
}
