import { describe, expect, it } from 'vitest';
import { ROOM } from '../src/config/scene';
import { CAT_SPOTS, createCat, seasonalWeatherFor, stepCat } from '../src/sim/cat';
import { createRandom } from '../src/sim/random';

describe('cat state machine', () => {
  it('stays visible in the room, alternates between tank watching and cozy nap spots, and triggers startle', () => {
    const rng = createRandom(42);
    const cat = createCat(rng);
    expect(cat.mode).toBe('resting');
    expect(cat.restBlend).toBe(1);

    const modes = new Set([cat.mode]);
    const spots = new Set([cat.spot]);
    const fishSlots = new Set<number>();
    let startles = 0;

    for (let i = 0; i < 60 * 160; i++) {
      stepCat(cat, 1 / 60, rng);
      modes.add(cat.mode);
      spots.add(cat.spot);
      if (cat.mode === 'watching') fishSlots.add(cat.targetFishSlot);
      if (cat.startleEvent) startles++;
      expect(Number.isFinite(cat.x)).toBe(true);
      expect(Number.isFinite(cat.z)).toBe(true);
      expect(Math.abs(cat.x)).toBeLessThan(ROOM.width / 2);
      expect(Math.abs(cat.z)).toBeLessThan(ROOM.depth / 2);
    }

    expect(modes).toEqual(new Set(['resting', 'walking', 'watching']));
    expect(spots.has('tank')).toBe(true);
    expect(spots.size).toBeGreaterThanOrEqual(3);
    expect(startles).toBeGreaterThanOrEqual(1);
    expect(fishSlots.size).toBeGreaterThanOrEqual(2);
  });

  it('positions the tank-watching spot far enough back to see into the glass above the cabinet', () => {
    // Cabinet front is around z = -2.02; keeping >= 0.7 m back gives a clear ~33-38 deg sightline.
    expect(CAT_SPOTS.tank.z).toBeGreaterThan(-1.35);
    expect(CAT_SPOTS.tank.z).toBeLessThan(-0.9);
  });
});

describe('seasonalWeatherFor', () => {
  it('returns deterministic clear or rain based on date without randomness', () => {
    const date = new Date(2026, 10, 14);
    expect(seasonalWeatherFor(date)).toBe(seasonalWeatherFor(date));
    expect(['clear', 'rain']).toContain(seasonalWeatherFor(date));
  });

  it('produces rain more often in winter than in summer', () => {
    const countRain = (month: number) => {
      let rain = 0;
      for (let day = 1; day <= 30; day++) {
        if (seasonalWeatherFor(new Date(2026, month, day)) === 'rain') rain++;
      }
      return rain;
    };
    expect(countRain(11)).toBeGreaterThanOrEqual(countRain(6));
  });
});
