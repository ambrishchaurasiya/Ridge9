import * as THREE from 'three';

export interface RendererBundle {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
  dispose: () => void;
}

export interface RendererCallbacks {
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export function createRenderer(
  canvas: HTMLCanvasElement,
  callbacks?: RendererCallbacks,
): RendererBundle {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    preserveDrawingBuffer: false,
  });

  if (!gl) {
    throw new Error('WebGL2 is required to run Ridge 9.');
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    context: gl,
    antialias: true,
    powerPreference: 'high-performance',
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  // ACES Filmic tone mapping & linear->sRGB encoding run EXACTLY ONCE inside
  // src/engine/postProcessing.ts so HDR scene output is never double-tone-mapped.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0xdca97e, 1);

  const handleLost = (e: Event) => {
    e.preventDefault();
    callbacks?.onContextLost?.();
  };
  const handleRestored = () => {
    callbacks?.onContextRestored?.();
  };

  canvas.addEventListener('webglcontextlost', handleLost, false);
  canvas.addEventListener('webglcontextrestored', handleRestored, false);

  return {
    renderer,
    canvas,
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleLost, false);
      canvas.removeEventListener('webglcontextrestored', handleRestored, false);
    },
  };
}
