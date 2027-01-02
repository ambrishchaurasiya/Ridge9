import { SEA_LEVEL, getBiomeAt, getWorldHeight, getWorldPois } from '../world/biomes';
import { LANDMARKS } from '../world/constants';

export interface SecretDef {
  id: string;
  title: string;
  locationLabel: string;
  logText: string;
  reward: number;
  x: number;
  z: number;
}

export const SECRET_REWARD_CASH = 250;

function findBiomeSpotNear(targetBiome: 'snow' | 'swamp', fallbackX: number, fallbackZ: number): { x: number; z: number } {
  for (let r = 680; r <= 1720; r += 120) {
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const h = getWorldHeight(x, z);
      if (h > SEA_LEVEL + 1.5 && getBiomeAt(x, z) === targetBiome) {
        return { x, z };
      }
    }
  }
  return { x: fallbackX, z: fallbackZ };
}

/**
 * Resolves 6 optional Hidden Secret Cases cleanly against the ACTIVE World Seed
 * (West cliff, North dock, Frontier Town alley, Lighthouse headland, Snow Peak pass, Swamp snag).
 */
export function resolveWorldSecrets(): SecretDef[] {
  const pois = getWorldPois();
  const town = pois.find((p) => p.kind === 'town');
  const lh = pois.find((p) => p.kind === 'lighthouse');
  const snowSpot = findBiomeSpotNear('snow', -680, -520);
  const swampSpot = findBiomeSpotNear('swamp', 740, 480);

  return [
    {
      id: 'west_cliff',
      title: 'Tape Reel #09',
      locationLabel: 'West Cliff Overhang',
      logText: 'Magnetic tape reads 04:17 AM twice. Someone whispered our truck plate into the wind.',
      reward: SECRET_REWARD_CASH,
      x: -292,
      z: 36,
    },
    {
      id: 'north_dock',
      title: 'Waterlogged Manifest',
      locationLabel: 'North Dock Corner',
      logText: 'Six deliveries signed by "A. Vance" after the station closed. None of the crates were opened.',
      reward: SECRET_REWARD_CASH,
      x: LANDMARKS.cabin.x + 8.5,
      z: LANDMARKS.cabin.z + 24.5,
    },
    {
      id: 'frontier_town',
      title: 'Rusted Dispatch Box',
      locationLabel: town ? `${town.name} Alley` : 'Frontier Outpost',
      logText: 'Every clock in this street stopped at the exact minute our radio went quiet.',
      reward: SECRET_REWARD_CASH,
      x: town ? town.x - 16 : 860,
      z: town ? town.z - 14 : 620,
    },
    {
      id: 'lighthouse_headland',
      title: 'Brass Log Case',
      locationLabel: lh ? `${lh.name} Headland` : 'Sea Headland',
      logText: 'The beam sweeps inland on foggy nights. Not for ships—to keep count of the pines.',
      reward: SECRET_REWARD_CASH,
      x: lh ? lh.x - (lh.seaDirX ?? 1) * 16 : -1100,
      z: lh ? lh.z - (lh.seaDirZ ?? 0) * 16 : -780,
    },
    {
      id: 'snow_peak',
      title: 'Surveyor Thermos Case',
      locationLabel: 'Snow Peak Pass',
      logText: 'Still warm under two feet of frost. Footprints lead up the ridge and never come down.',
      reward: SECRET_REWARD_CASH,
      x: snowSpot.x,
      z: snowSpot.z,
    },
    {
      id: 'swamp_snag',
      title: 'Moss-Bound Beacon',
      locationLabel: 'Swamp Bog Snag',
      logText: 'A tiny green LED still blinks inside the mud. It matches the breaker panel on Ridge 9.',
      reward: SECRET_REWARD_CASH,
      x: swampSpot.x,
      z: swampSpot.z,
    },
  ];
}
