import * as THREE from 'three';

export interface ResizeHandler {
  setPixelRatioCap: (cap: number) => void;
  refresh: () => void;
  dispose: () => void;
}

export function attachResizeHandler(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  onResize?: (width: number, height: number) => void,
): ResizeHandler {
  let pixelRatioCap = 1.5;

  const handleResize = () => {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
    renderer.setSize(width, height, false);
    onResize?.(width, height);
  };

  window.addEventListener('resize', handleResize);
  handleResize();

  return {
    setPixelRatioCap(cap: number) {
      pixelRatioCap = Math.max(1.0, Math.min(2.0, cap));
      handleResize();
    },
    refresh: handleResize,
    dispose() {
      window.removeEventListener('resize', handleResize);
    },
  };
}
