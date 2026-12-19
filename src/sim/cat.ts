import { ROOM, TANK_ORIGIN } from '../config/scene';
import type { Random } from './random';
import type { Weather } from './timeOfDay';

export type CatMode = 'away' | 'approaching' | 'watching' | 'leaving';

export interface CatState {
  mode: CatMode;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  modeTimer: number;
  walkPhase: number;
  tailPhase: number;
  /** 0 = standing/walking, 1 = seated comfortably watching the fish. */
  sitBlend: number;
  /** True while the cat is close in front of the aquarium cabinet. */
  nearGlass: boolean;
  /** One-shot pulse fired the moment the cat arrives to peer at the glass. */
  startleEvent: boolean;
}

const AWAY_X = -2.35;
const AWAY_Z = 0.25;
const WATCH_Z = TANK_ORIGIN[2] + 0.56;
const WALK_SPEED = 0.52;

const damp = (current: number, target: number, lambda: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

export const createCat = (rng: Random): CatState => ({
  mode: 'away',
  x: AWAY_X,
  z: AWAY_Z,
  yaw: Math.PI / 2,
  targetX: rng.range(-0.35, 0.35),
  targetZ: WATCH_Z,
  // First visit arrives fairly soon so visitors actually discover the cat.
  modeTimer: rng.range(10, 18),
  walkPhase: 0,
  tailPhase: 0,
  sitBlend: 0,
  nearGlass: false,
  startleEvent: false,
});

/** Pure cat state machine: wanders up to the tank, sits watching the fish, then pads away. */
export const stepCat = (cat: CatState, dt: number, rng: Random) => {
  cat.startleEvent = false;
  cat.tailPhase += dt * (cat.mode === 'watching' ? 1.8 : 2.8);

  if (cat.mode === 'away') {
    cat.sitBlend = damp(cat.sitBlend, 0, 4, dt);
    cat.nearGlass = false;
    cat.modeTimer -= dt;
    if (cat.modeTimer <= 0) {
      cat.mode = 'approaching';
      cat.targetX = rng.range(-0.38, 0.38);
      cat.targetZ = WATCH_Z;
    }
    return;
  }

  if (cat.mode === 'approaching') {
    const dx = cat.targetX - cat.x;
    const dz = cat.targetZ - cat.z;
    const dist = Math.hypot(dx, dz);
    cat.sitBlend = damp(cat.sitBlend, 0, 5, dt);
    if (dist < 0.06) {
      cat.x = cat.targetX;
      cat.z = cat.targetZ;
      cat.mode = 'watching';
      cat.modeTimer = rng.range(14, 24);
      cat.nearGlass = true;
      cat.startleEvent = true;
      return;
    }
    const step = Math.min(dist, WALK_SPEED * dt);
    cat.x += (dx / dist) * step;
    cat.z += (dz / dist) * step;
    cat.walkPhase += step * 14;
    const desiredYaw = Math.atan2(dx, dz);
    let diff = desiredYaw - cat.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    cat.yaw += diff * Math.min(1, dt * 6);
    cat.nearGlass = dist < 0.65;
    return;
  }

  if (cat.mode === 'watching') {
    cat.sitBlend = damp(cat.sitBlend, 1, 3.2, dt);
    // Face the tank (-Z).
    let diff = Math.PI - cat.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    cat.yaw += diff * Math.min(1, dt * 4);
    cat.nearGlass = true;
    cat.modeTimer -= dt;
    if (cat.modeTimer <= 0) {
      cat.mode = 'leaving';
      cat.targetX = AWAY_X;
      cat.targetZ = AWAY_Z;
    }
    return;
  }

  // leaving
  const dx = cat.targetX - cat.x;
  const dz = cat.targetZ - cat.z;
  const dist = Math.hypot(dx, dz);
  cat.sitBlend = damp(cat.sitBlend, 0, 5, dt);
  cat.nearGlass = Math.hypot(cat.x, cat.z - TANK_ORIGIN[2]) < 0.9;
  if (dist < 0.08) {
    cat.mode = 'away';
    cat.x = AWAY_X;
    cat.z = AWAY_Z;
    cat.nearGlass = false;
    cat.modeTimer = rng.range(26, 48);
    return;
  }
  const step = Math.min(dist, WALK_SPEED * dt);
  cat.x = Math.max(
    -ROOM.width / 2 + 0.35,
    Math.min(ROOM.width / 2 - 0.35, cat.x + (dx / dist) * step)
  );
  cat.z = Math.max(
    -ROOM.depth / 2 + 0.35,
    Math.min(ROOM.depth / 2 - 0.35, cat.z + (dz / dist) * step)
  );
  cat.walkPhase += step * 14;
  const desiredYaw = Math.atan2(dx, dz);
  let diff = desiredYaw - cat.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  cat.yaw += diff * Math.min(1, dt * 6);
};

/**
 * Deterministic seasonal weather suggestion from calendar date alone (no geolocation/network).
 * Autumn/winter months lean rainy on roughly one in three days; summer is mostly clear.
 */
export const seasonalWeatherFor = (date: Date): Weather => {
  const month = date.getMonth(); // 0..11
  const day = date.getDate();
  const rainThreshold =
    month === 10 || month === 11 || month === 0 || month === 1
      ? 0.38
      : month === 2 || month === 3 || month === 9
        ? 0.28
        : 0.14;
  const hash = Math.abs(Math.sin((month + 1) * 97.3 + day * 31.7) * 43758.5453) % 1;
  return hash < rainThreshold ? 'rain' : 'clear';
};
