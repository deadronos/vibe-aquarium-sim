import { describe, expect, it } from 'vitest';
import { PLANTS, ROCKS } from '../src/sim/aquascape';
import {
  CUSTOMIZATION_STORAGE_KEY,
  MAX_STOCK,
  buildObstaclesFromLayout,
  defaultCustomization,
  effectiveSpecies,
  loadCustomization,
  resolvedRocks,
  saveCustomization,
  setPlantOffset,
  setRockOffset,
  setSpeciesCount,
  setWoodOffset,
  totalFishCount,
} from '../src/sim/customization';
import type { CustomizationStorage } from '../src/sim/customization';

const memoryStorage = (): CustomizationStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
};

describe('customization stocking limits', () => {
  it('enforces the total stocking cap and minimum of one fish', () => {
    let custom = defaultCustomization();
    custom = setSpeciesCount(custom, 'clownfish', 100);
    expect(totalFishCount(custom)).toBe(MAX_STOCK);

    custom = setSpeciesCount(custom, 'clownfish', 0);
    custom = setSpeciesCount(custom, 'tang', 0);
    custom = setSpeciesCount(custom, 'angelfish', 0);
    expect(totalFishCount(custom)).toBe(1);
    expect(custom.fishCounts.angelfish).toBe(1);
  });

  it('produces species entries reflecting custom counts', () => {
    const custom = setSpeciesCount(defaultCustomization(), 'tang', 7);
    const tang = effectiveSpecies(custom).find((s) => s.id === 'tang')!;
    expect(tang.count).toBe(7);
  });
});

describe('customization layout & obstacles', () => {
  it('updates sphere and capsule obstacles when rocks and driftwood move', () => {
    let custom = defaultCustomization();
    custom = setRockOffset(custom, 0, 0.12, 0.05);
    custom = setWoodOffset(custom, -0.08, 0.04);

    const movedRock = resolvedRocks(custom)[0]!;
    expect(movedRock.x).toBeCloseTo(ROCKS[0]!.x + 0.12, 5);
    expect(movedRock.z).toBeCloseTo(ROCKS[0]!.z + 0.05, 5);

    const obstacles = buildObstaclesFromLayout(custom);
    const rockObs = obstacles[0]!;
    expect(rockObs.kind).toBe('sphere');
    expect(rockObs.x).toBeCloseTo(movedRock.x, 5);
    expect(rockObs.z).toBeCloseTo(movedRock.z, 5);

    const woodCapsule = obstacles.find((o) => o.kind === 'capsule')!;
    expect(woodCapsule).toBeDefined();
  });

  it('clamps edited offsets safely inside the tank walls', () => {
    let custom = defaultCustomization();
    custom = setRockOffset(custom, 0, 99, -99);
    const moved = resolvedRocks(custom)[0]!;
    expect(Math.abs(moved.x)).toBeLessThanOrEqual(0.55);
    expect(Math.abs(moved.z)).toBeLessThanOrEqual(0.18);

    custom = setPlantOffset(custom, 0, -99, 99);
    expect(Math.abs(PLANTS[0]!.x + custom.plantOffsets[0]![0])).toBeLessThanOrEqual(0.55);
  });
});

describe('customization persistence', () => {
  it('round-trips fish counts and aquascape offsets through storage', () => {
    const storage = memoryStorage();
    let custom = defaultCustomization();
    custom = setSpeciesCount(custom, 'clownfish', 6);
    custom = setSpeciesCount(custom, 'angelfish', 8);
    custom = setRockOffset(custom, 1, 0.09, -0.04);
    custom = setWoodOffset(custom, -0.05, 0.02);
    saveCustomization(storage, custom);

    const loaded = loadCustomization(storage);
    expect(loaded.fishCounts).toEqual({ clownfish: 6, tang: 4, angelfish: 8 });
    expect(loaded.rockOffsets[1]![0]).toBeCloseTo(0.09, 5);
    expect(loaded.woodOffset[0]).toBeCloseTo(-0.05, 5);
  });

  it('falls back safely on corrupted storage data', () => {
    const storage = memoryStorage();
    storage.setItem(CUSTOMIZATION_STORAGE_KEY, '{bad json');
    expect(loadCustomization(storage)).toEqual(defaultCustomization());
  });
});
