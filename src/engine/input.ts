export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  zoomHeld: boolean;
  pointerLocked: boolean;
  isDragging: boolean;
}

export interface InputCallbacks {
  onToggleSearchlight?: () => void;
  onToggleThermal?: () => void;
  onToggleRadio?: () => void;
  onToggleMap?: () => void;
  onInteract?: () => void;
  onHorn?: () => void;
  onToggleVehicleCam?: () => void;
  onToggleHeadlights?: () => void;
  onEscape?: () => void;
  onDebugSpawnEvent?: () => void;
  onToggleFps?: () => void;
  onToggleMute?: () => void;
  onToggleFullscreen?: () => void;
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
    sprint: false,
    crouch: false,
    jump: false,
    zoomHeld: false,
    pointerLocked: false,
    isDragging: false,
  };

  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: InputCallbacks;
  private readonly heldKeys = new Set<string>();
  private readonly lastToggleAt = new Map<string, number>();
  private lastMouseX = 0;
  private lastMouseY = 0;

  private canFireToggle(code: string): boolean {
    const now = performance.now();
    const prev = this.lastToggleAt.get(code) ?? 0;
    if (now - prev < 220) return false;
    this.lastToggleAt.set(code, now);
    return true;
  }

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const code = e.code || key;
    if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Space' || code === 'Tab') {
      e.preventDefault();
    }
    if (code === 'F11') {
      e.preventDefault();
      if (!e.repeat && this.canFireToggle('F11')) this.callbacks.onToggleFullscreen?.();
      return;
    }
    if (e.repeat || this.heldKeys.has(code)) return;
    this.heldKeys.add(code);

    if (e.code === 'Escape' || key === 'escape') {
      if (this.canFireToggle('Escape')) this.callbacks.onEscape?.();
    } else if (e.code === 'KeyW' || e.code === 'ArrowUp' || key === 'w') {
      this.state.forward = true;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown' || key === 's') {
      this.state.backward = true;
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft' || key === 'a') {
      this.state.left = true;
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight' || key === 'd') {
      this.state.right = true;
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.state.sprint = true;
    } else if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight' || key === 'c') {
      this.state.crouch = true;
    } else if (e.code === 'Space') {
      this.state.jump = true;
    } else if (e.code === 'KeyF' || key === 'f') {
      if (this.canFireToggle('KeyF')) this.callbacks.onToggleSearchlight?.();
    } else if (e.code === 'KeyT' || key === 't') {
      if (this.canFireToggle('KeyT')) this.callbacks.onToggleThermal?.();
    } else if (e.code === 'KeyR' || key === 'r') {
      if (this.canFireToggle('KeyR')) this.callbacks.onToggleRadio?.();
    } else if (e.code === 'KeyM' || key === 'm') {
      if (this.canFireToggle('KeyM')) this.callbacks.onToggleMap?.();
    } else if (e.code === 'KeyE' || key === 'e') {
      if (this.canFireToggle('KeyE')) this.callbacks.onInteract?.();
    } else if (e.code === 'KeyH' || key === 'h') {
      if (this.canFireToggle('KeyH')) this.callbacks.onHorn?.();
    } else if (e.code === 'KeyB' || e.code === 'Tab' || key === 'b') {
      if (this.canFireToggle('VehicleCam')) this.callbacks.onToggleVehicleCam?.();
    } else if (e.code === 'KeyL' || key === 'l') {
      if (this.canFireToggle('KeyL')) this.callbacks.onToggleHeadlights?.();
    } else if (e.code === 'KeyP' || key === 'p') {
      if (this.canFireToggle('KeyP')) this.callbacks.onToggleFps?.();
    } else if (e.code === 'KeyV' || key === 'v') {
      if (this.canFireToggle('KeyV')) this.callbacks.onToggleMute?.();
    } else if (import.meta.env.DEV) {
      // Dev-only debug hotkeys (stripped completely from production / Steam builds!)
      if (e.code === 'KeyG' || key === 'g') {
        if (this.canFireToggle('KeyG')) this.callbacks.onDebugSpawnEvent?.();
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
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    this.heldKeys.delete(e.code || key);

    if (e.code === 'KeyW' || e.code === 'ArrowUp' || key === 'w') {
      this.state.forward = false;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown' || key === 's') {
      this.state.backward = false;
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft' || key === 'a') {
      this.state.left = false;
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight' || key === 'd') {
      this.state.right = false;
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.state.sprint = false;
    } else if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight' || key === 'c') {
      this.state.crouch = false;
    } else if (e.code === 'Space') {
      this.state.jump = false;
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
    this.heldKeys.clear();
    this.state.forward = false;
    this.state.backward = false;
    this.state.left = false;
    this.state.right = false;
    this.state.sprint = false;
    this.state.crouch = false;
    this.state.jump = false;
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
