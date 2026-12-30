/**
 * Sector Map overlay scaffold (A1-D4 topographic valley map) reserved for Milestone 2.
 */
export interface SectorMapController {
  dispose: () => void;
}

export function createSectorMap(): SectorMapController {
  return {
    dispose() {
      // Reserved for future toggleable topographic sector map UI.
    },
  };
}
