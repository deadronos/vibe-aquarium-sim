import { describe, expect, it } from 'vitest';
import { hourFromDate, lightingAt, skyMoodAt, wrapHour } from '../src/sim/timeOfDay';

describe('lightingAt', () => {
  it('is bright with the tank light on in the afternoon', () => {
    const noon = lightingAt(14);
    expect(noon.sunIntensity).toBeGreaterThan(2.5);
    expect(noon.tankLight).toBeCloseTo(1, 5);
    expect(noon.moonLight).toBeCloseTo(0, 5);
    expect(noon.fishActivity).toBeCloseTo(1, 5);
  });

  it('switches to moonlight, a lamp and sleepy fish late in the evening', () => {
    const late = lightingAt(22.5);
    expect(late.sunIntensity).toBeLessThan(0.3);
    expect(late.tankLight).toBeLessThan(0.01);
    expect(late.moonLight).toBeGreaterThan(0.99);
    expect(late.lamp).toBeGreaterThan(0.9);
    expect(late.fishActivity).toBeLessThan(0.35);
  });

  it('turns the lamp off in the small hours', () => {
    expect(lightingAt(3).lamp).toBeLessThan(0.01);
  });

  it('always returns a unit sun direction pointing downwards', () => {
    for (let h = 0; h < 24; h += 0.5) {
      const [x, y, z] = lightingAt(h).sunDirection;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      expect(y).toBeLessThan(0);
    }
  });

  it('changes continuously across the day', () => {
    for (let h = 0; h < 24; h += 0.05) {
      const a = lightingAt(h);
      const b = lightingAt(h + 0.05);
      expect(Math.abs(a.sunIntensity - b.sunIntensity)).toBeLessThan(0.25);
      expect(Math.abs(a.tankLight - b.tankLight)).toBeLessThan(0.15);
    }
  });

  it('softens sunlight and warms the room lamp during rain', () => {
    const clear = lightingAt(14, 'clear');
    const rain = lightingAt(14, 'rain');
    expect(rain.sunIntensity).toBeLessThan(clear.sunIntensity * 0.5);
    expect(rain.ambientIntensity).toBeLessThan(clear.ambientIntensity);
    expect(rain.lamp).toBeGreaterThan(clear.lamp);
  });
});

describe('clock helpers', () => {
  it('wraps hours into 0..24', () => {
    expect(wrapHour(25)).toBeCloseTo(1);
    expect(wrapHour(-1)).toBeCloseTo(23);
  });

  it('reads fractional hours from a date', () => {
    expect(hourFromDate(new Date(2026, 0, 1, 18, 30))).toBeCloseTo(18.5);
  });
});

describe('skyMoodAt', () => {
  it('shows sun glow and hides stars during a clear afternoon', () => {
    const mood = skyMoodAt(13, 'clear');
    expect(mood.sunGlow).toBeGreaterThan(0.95);
    expect(mood.moonGlow).toBeLessThan(0.05);
    expect(mood.starVisibility).toBeLessThan(0.01);
    expect(mood.cloudCover).toBeLessThan(0.5);
  });

  it('shows stars and moon glow on a clear night', () => {
    const mood = skyMoodAt(2, 'clear');
    expect(mood.starVisibility).toBeGreaterThan(0.95);
    expect(mood.moonGlow).toBeGreaterThan(0.8);
    expect(mood.sunGlow).toBeLessThan(0.01);
  });

  it('thickens clouds and dims stars, sun, and moon during rain', () => {
    const dayRain = skyMoodAt(13, 'rain');
    const nightRain = skyMoodAt(2, 'rain');
    expect(dayRain.cloudCover).toBeGreaterThan(0.8);
    expect(dayRain.sunGlow).toBeLessThan(0.2);
    expect(nightRain.starVisibility).toBeLessThan(0.15);
    expect(nightRain.moonGlow).toBeLessThan(0.3);
  });
});
