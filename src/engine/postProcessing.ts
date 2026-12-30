import * as THREE from 'three';

/**
 * Post-processing pipeline wrapper.
 * Milestone 1 keeps rendering crisp and lightweight with direct WebGL2 output
 * (no heavy EffectComposer passes yet). Bloom, color grading, and grain hooks
 * will plug in here for Milestone 2 night atmosphere.
 */
export interface PostProcessingPipeline {
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

export function createPostProcessing(renderer: THREE.WebGLRenderer): PostProcessingPipeline {
  return {
    render(scene: THREE.Scene, camera: THREE.Camera) {
      renderer.render(scene, camera);
    },
    setSize(_width: number, _height: number) {
      // Reserved for future composer target resizing.
    },
    dispose() {
      // Reserved for future composer disposal.
    },
  };
}
