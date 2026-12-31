/// <reference types="vite/client" />

export interface Ridge9DesktopBridge {
  isElectron: boolean;
  toggleFullscreen: () => Promise<boolean>;
  isFullscreen: () => Promise<boolean>;
  quit: () => void;
}

declare global {
  interface Window {
    ridge9Desktop?: Ridge9DesktopBridge;
  }
}

export {};
