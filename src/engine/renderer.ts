import * as THREE from 'three';

export interface RendererBundle {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
}

export function createRenderer(canvas: HTMLCanvasElement): RendererBundle {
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

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  // ACES Filmic tone mapping & linear->sRGB encoding run EXACTLY ONCE inside
  // src/engine/postProcessing.ts so HDR scene output is never double-tone-mapped.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0xdca97e, 1);

  return { renderer, canvas };
}
