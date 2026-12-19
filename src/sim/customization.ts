import { TANK, substrateHeight } from '../config/scene';
import { DRIFTWOOD_PATHS, PLANTS, ROCKS } from './aquascape';
import type { DriftwoodPath, Obstacle, PlantClump, Rock } from './aquascape';
import { SPECIES } from './species';
import type { Species } from './species';

export type SpeciesId = Species['id'];
export type Offset2 = readonly [number, number];

export interface TankCustomization {
  version: 1;
  fishCounts: Record<SpeciesId, number>;
  rockOffsets: Offset2[];
  plantOffsets: Offset2[];
  woodOffset: Offset2;
}

export interface CustomizationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const CUSTOMIZATION_STORAGE_KEY = 'vibe-aquarium-customization-v1';
export const MAX_STOCK = 40;
export const MIN_STOCK = 1;

const HALF_W = TANK.width / 2 - 0.06;
const HALF_D = TANK.depth / 2 - 0.06;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const clampOffset = (baseX: number, baseZ: number, dx: number, dz: number): Offset2 => {
  const x = clamp(baseX + dx, -HALF_W, HALF_W);
  const z = clamp(baseZ + dz, -HALF_D, HALF_D);
  return [x - baseX, z - baseZ];
};

export const defaultCustomization = (): TankCustomization => ({
  version: 1,
  fishCounts: {
    clownfish: SPECIES.find((s) => s.id === 'clownfish')!.count,
    tang: SPECIES.find((s) => s.id === 'tang')!.count,
    angelfish: SPECIES.find((s) => s.id === 'angelfish')!.count,
  },
  rockOffsets: ROCKS.map(() => [0, 0] as Offset2),
  plantOffsets: PLANTS.map(() => [0, 0] as Offset2),
  woodOffset: [0, 0],
});

export const totalFishCount = (custom: TankCustomization): number =>
  custom.fishCounts.clownfish + custom.fishCounts.tang + custom.fishCounts.angelfish;

export const fishCountKey = (custom: TankCustomization): string =>
  `${custom.fishCounts.clownfish}-${custom.fishCounts.tang}-${custom.fishCounts.angelfish}`;

/** Updates a single species count while enforcing the overall stocking limits. */
export const setSpeciesCount = (
  custom: TankCustomization,
  id: SpeciesId,
  requested: number
): TankCustomization => {
  const current = custom.fishCounts[id];
  const others = totalFishCount(custom) - current;
  const minForSpecies = Math.max(0, MIN_STOCK - others);
  const maxForSpecies = Math.max(0, MAX_STOCK - others);
  const next = clamp(Math.round(requested), minForSpecies, maxForSpecies);
  if (next === current) return custom;
  return {
    ...custom,
    fishCounts: { ...custom.fishCounts, [id]: next },
  };
};

export const setRockOffset = (
  custom: TankCustomization,
  index: number,
  dx: number,
  dz: number
): TankCustomization => {
  const rock = ROCKS[index];
  if (!rock) return custom;
  const rockOffsets = custom.rockOffsets.slice();
  rockOffsets[index] = clampOffset(rock.x, rock.z, dx, dz);
  return { ...custom, rockOffsets };
};

export const setPlantOffset = (
  custom: TankCustomization,
  index: number,
  dx: number,
  dz: number
): TankCustomization => {
  const clump = PLANTS[index];
  if (!clump) return custom;
  const plantOffsets = custom.plantOffsets.slice();
  plantOffsets[index] = clampOffset(clump.x, clump.z, dx, dz);
  return { ...custom, plantOffsets };
};

export const setWoodOffset = (
  custom: TankCustomization,
  dx: number,
  dz: number
): TankCustomization => {
  const anchor = DRIFTWOOD_PATHS[0]!.points[0]!;
  return {
    ...custom,
    woodOffset: clampOffset(anchor[0], anchor[2], dx, dz),
  };
};

export const resolvedRocks = (custom: TankCustomization): Rock[] =>
  ROCKS.map((r, i) => {
    const [dx, dz] = custom.rockOffsets[i] ?? [0, 0];
    const x = r.x + dx;
    const z = r.z + dz;
    return { ...r, x, z, y: substrateHeight(x, z) + r.radius * r.squash * 0.35 };
  });

export const resolvedPlants = (custom: TankCustomization): PlantClump[] =>
  PLANTS.map((clump, i) => {
    const [dx, dz] = custom.plantOffsets[i] ?? [0, 0];
    return { ...clump, x: clump.x + dx, z: clump.z + dz };
  });

export const resolvedDriftwoodPaths = (custom: TankCustomization): DriftwoodPath[] => {
  const [dx, dz] = custom.woodOffset;
  if (dx === 0 && dz === 0) return [...DRIFTWOOD_PATHS];
  const anchor = DRIFTWOOD_PATHS[0]!.points[0]!;
  const dy =
    substrateHeight(anchor[0] + dx, anchor[2] + dz) - substrateHeight(anchor[0], anchor[2]);
  return DRIFTWOOD_PATHS.map((path) => ({
    ...path,
    points: path.points.map(([x, y, z]) => [x + dx, y + dy, z + dz] as const),
  }));
};

/** Builds live fish collision obstacles from the edited rock and driftwood positions. */
export const buildObstaclesFromLayout = (custom: TankCustomization): Obstacle[] => {
  const obstacles: Obstacle[] = resolvedRocks(custom).map((r) => ({
    kind: 'sphere',
    x: r.x,
    y: r.y,
    z: r.z,
    radius: r.radius * 1.05,
  }));
  for (const path of resolvedDriftwoodPaths(custom)) {
    for (let i = 0; i < path.points.length - 1; i++) {
      const [ax, ay, az] = path.points[i]!;
      const [bx, by, bz] = path.points[i + 1]!;
      const t = (i + 0.5) / (path.points.length - 1);
      const radius = path.radiusStart + (path.radiusEnd - path.radiusStart) * Math.pow(t, 0.8);
      obstacles.push({
        kind: 'capsule',
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        x: (ax + bx) / 2,
        y: (ay + by) / 2,
        z: (az + bz) / 2,
        radius: radius * 1.1,
      });
    }
  }
  return obstacles;
};

/** Returns species entries with customised counts (preserving model/behaviour definitions). */
export const effectiveSpecies = (custom: TankCustomization): Species[] =>
  SPECIES.map((s) => ({ ...s, count: custom.fishCounts[s.id] }));

const readOffset = (raw: unknown): Offset2 => {
  if (!Array.isArray(raw) || raw.length !== 2) return [0, 0];
  const dx = typeof raw[0] === 'number' && Number.isFinite(raw[0]) ? raw[0] : 0;
  const dz = typeof raw[1] === 'number' && Number.isFinite(raw[1]) ? raw[1] : 0;
  return [dx, dz];
};

export const loadCustomization = (storage: CustomizationStorage | null): TankCustomization => {
  const fallback = defaultCustomization();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(CUSTOMIZATION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<TankCustomization>;
    if (parsed.version !== 1 || typeof parsed !== 'object' || parsed === null) return fallback;

    let result = fallback;
    if (parsed.fishCounts && typeof parsed.fishCounts === 'object') {
      const counts = parsed.fishCounts as Partial<Record<SpeciesId, unknown>>;
      const rawCounts: Record<SpeciesId, number> = {
        clownfish:
          typeof counts.clownfish === 'number' && Number.isFinite(counts.clownfish)
            ? Math.max(0, Math.round(counts.clownfish))
            : fallback.fishCounts.clownfish,
        tang:
          typeof counts.tang === 'number' && Number.isFinite(counts.tang)
            ? Math.max(0, Math.round(counts.tang))
            : fallback.fishCounts.tang,
        angelfish:
          typeof counts.angelfish === 'number' && Number.isFinite(counts.angelfish)
            ? Math.max(0, Math.round(counts.angelfish))
            : fallback.fishCounts.angelfish,
      };
      // Clamp total cleanly into [MIN_STOCK, MAX_STOCK].
      let remaining = MAX_STOCK;
      const clamped: Record<SpeciesId, number> = { clownfish: 0, tang: 0, angelfish: 0 };
      for (const id of ['clownfish', 'tang', 'angelfish'] as const) {
        const take = Math.min(remaining, rawCounts[id]);
        clamped[id] = take;
        remaining -= take;
      }
      if (clamped.clownfish + clamped.tang + clamped.angelfish < MIN_STOCK) {
        clamped.clownfish = 1;
      }
      result = { ...result, fishCounts: clamped };
    }

    if (Array.isArray(parsed.rockOffsets)) {
      for (let i = 0; i < ROCKS.length; i++) {
        const [dx, dz] = readOffset(parsed.rockOffsets[i]);
        result = setRockOffset(result, i, dx, dz);
      }
    }
    if (Array.isArray(parsed.plantOffsets)) {
      for (let i = 0; i < PLANTS.length; i++) {
        const [dx, dz] = readOffset(parsed.plantOffsets[i]);
        result = setPlantOffset(result, i, dx, dz);
      }
    }
    if (parsed.woodOffset) {
      const [dx, dz] = readOffset(parsed.woodOffset);
      result = setWoodOffset(result, dx, dz);
    }
    return result;
  } catch {
    return fallback;
  }
};

export const saveCustomization = (
  storage: CustomizationStorage | null,
  custom: TankCustomization
): void => {
  if (!storage) return;
  try {
    storage.setItem(CUSTOMIZATION_STORAGE_KEY, JSON.stringify(custom));
  } catch {
    // Ignore storage quota / privacy-mode errors.
  }
};
