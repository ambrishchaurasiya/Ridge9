import * as THREE from 'three';

export interface ResizeHandler {
  dispose: () => void;
}

export function attachResizeHandler(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  onResize?: (width: number, height: number) => void,
): ResizeHandler {
  const handleResize = () => {
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    onResize?.(width, height);
  };

  window.addEventListener('resize', handleResize);
  handleResize();

  return {
    dispose() {
      window.removeEventListener('resize', handleResize);
    },
  };
}
