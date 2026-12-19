import { describe, expect, it } from 'vitest';
import { ROOM } from '../src/config/scene';
import { createCat, seasonalWeatherFor, stepCat } from '../src/sim/cat';
import { createRandom } from '../src/sim/random';

describe('cat state machine', () => {
  it('wanders to the glass, sits watching, triggers one startle pulse, then leaves', () => {
    const rng = createRandom(42);
    const cat = createCat(rng);
    expect(cat.mode).toBe('away');

    const seen = new Set([cat.mode]);
    let startles = 0;
    let returnedAway = false;
    for (let i = 0; i < 60 * 120; i++) {
      stepCat(cat, 1 / 60, rng);
      seen.add(cat.mode);
      if (cat.startleEvent) startles++;
      expect(Number.isFinite(cat.x)).toBe(true);
      expect(Number.isFinite(cat.z)).toBe(true);
      expect(Math.abs(cat.x)).toBeLessThan(ROOM.width / 2);
      expect(Math.abs(cat.z)).toBeLessThan(ROOM.depth / 2);
      if (seen.has('leaving') && cat.mode === 'away') {
        returnedAway = true;
        break;
      }
    }

    expect(seen).toEqual(new Set(['away', 'approaching', 'watching', 'leaving']));
    expect(startles).toBe(1);
    expect(returnedAway).toBe(true);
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
