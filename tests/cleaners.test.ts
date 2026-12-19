import { describe, expect, it } from 'vitest';
import { TANK, substrateHeight } from '../src/config/scene';
import { SHRIMP_COUNT, SNAIL_COUNT, createCleaners, stepCleaners } from '../src/sim/cleaners';
import { createRandom } from '../src/sim/random';

describe('cleaners simulation', () => {
  it('spawns snails on glass panes and shrimp on the substrate', () => {
    const rng = createRandom(19);
    const state = createCleaners(rng);
    expect(state.snails).toHaveLength(SNAIL_COUNT);
    expect(state.shrimp).toHaveLength(SHRIMP_COUNT);
    for (const sh of state.shrimp) {
      expect(sh.y).toBeCloseTo(substrateHeight(sh.x, sh.z) + 0.006, 5);
    }
  });

  it('keeps snails and shrimp inside the tank across many steps', () => {
    const rng = createRandom(29);
    const state = createCleaners(rng);
    for (let i = 0; i < 60 * 60; i++) {
      stepCleaners(state, 1 / 60, rng);
    }
    for (const s of state.snails) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Math.abs(s.x)).toBeLessThanOrEqual(TANK.width / 2);
      expect(Math.abs(s.z)).toBeLessThanOrEqual(TANK.depth / 2);
      expect(s.y).toBeGreaterThanOrEqual(substrateHeight(s.x, s.z));
      expect(s.y).toBeLessThanOrEqual(TANK.waterLevel);
    }
    for (const sh of state.shrimp) {
      expect(Number.isFinite(sh.x)).toBe(true);
      expect(Math.abs(sh.x)).toBeLessThan(TANK.width / 2);
      expect(Math.abs(sh.z)).toBeLessThan(TANK.depth / 2);
      expect(sh.y).toBeGreaterThanOrEqual(substrateHeight(sh.x, sh.z));
    }
  });
});
