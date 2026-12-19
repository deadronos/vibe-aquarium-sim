import { TANK, substrateHeight } from '../config/scene';
import type { Random } from './random';

export const SNAIL_COUNT = 3;
export const SHRIMP_COUNT = 4;

export interface SnailState {
  /** Which glass pane: 0 = front, 1 = left, 2 = right. */
  pane: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  turnTimer: number;
  speed: number;
}

export interface ShrimpState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  pauseTimer: number;
  hopPhase: number;
  speed: number;
}

export interface CleanersState {
  snails: SnailState[];
  shrimp: ShrimpState[];
}

const HALF_W = TANK.width / 2 - TANK.glass - 0.016;
const HALF_D = TANK.depth / 2 - TANK.glass - 0.016;
const MAX_SNAIL_Y = TANK.waterLevel - 0.03;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const writeSnailWorld = (snail: SnailState) => {
  if (snail.pane === 0) {
    snail.x = clamp(snail.x, -HALF_W + 0.04, HALF_W - 0.04);
    snail.z = HALF_D;
  } else if (snail.pane === 1) {
    snail.x = -HALF_W;
    snail.z = clamp(snail.z, -HALF_D + 0.04, HALF_D - 0.04);
  } else {
    snail.x = HALF_W;
    snail.z = clamp(snail.z, -HALF_D + 0.04, HALF_D - 0.04);
  }
  const minY = substrateHeight(snail.x, snail.z) + 0.012;
  snail.y = clamp(snail.y, minY, MAX_SNAIL_Y);
};

export const createCleaners = (rng: Random): CleanersState => {
  const snails: SnailState[] = [];
  for (let i = 0; i < SNAIL_COUNT; i++) {
    const pane = i % 3;
    const snail: SnailState = {
      pane,
      x: pane === 0 ? rng.range(-0.4, 0.4) : pane === 1 ? -HALF_W : HALF_W,
      y: rng.range(0.11, 0.34),
      z: pane === 0 ? HALF_D : rng.range(-0.14, 0.14),
      heading: rng.range(0, Math.PI * 2),
      turnTimer: rng.range(3, 8),
      speed: rng.range(0.008, 0.015),
    };
    writeSnailWorld(snail);
    snails.push(snail);
  }

  const shrimp: ShrimpState[] = [];
  for (let i = 0; i < SHRIMP_COUNT; i++) {
    const x = rng.range(-0.44, 0.44);
    const z = rng.range(-0.08, 0.16);
    shrimp.push({
      x,
      y: substrateHeight(x, z) + 0.006,
      z,
      yaw: rng.range(0, Math.PI * 2),
      targetX: clamp(x + rng.range(-0.18, 0.18), -HALF_W + 0.04, HALF_W - 0.04),
      targetZ: clamp(z + rng.range(-0.1, 0.1), -0.1, HALF_D - 0.03),
      pauseTimer: rng.range(0.4, 2.8),
      hopPhase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.028, 0.045),
    });
  }

  return { snails, shrimp };
};

/** Advances snails and shrimp in place with zero allocations. */
export const stepCleaners = (state: CleanersState, dt: number, rng: Random) => {
  for (let i = 0; i < state.snails.length; i++) {
    const s = state.snails[i]!;
    s.turnTimer -= dt;
    if (s.turnTimer <= 0) {
      s.heading += rng.range(-0.9, 0.9);
      s.turnTimer = rng.range(3, 8);
    }
    const along = Math.cos(s.heading) * s.speed * dt;
    const up = Math.sin(s.heading) * s.speed * 0.7 * dt;
    if (s.pane === 0) {
      const next = s.x + along;
      if (Math.abs(next) > HALF_W - 0.045) s.heading = Math.PI - s.heading;
      else s.x = next;
    } else {
      const next = s.z + along;
      if (Math.abs(next) > HALF_D - 0.045) s.heading = Math.PI - s.heading;
      else s.z = next;
    }
    const minY = substrateHeight(s.x, s.z) + 0.012;
    const nextY = s.y + up;
    if (nextY < minY || nextY > MAX_SNAIL_Y) s.heading = -s.heading;
    else s.y = nextY;
    writeSnailWorld(s);
  }

  for (let i = 0; i < state.shrimp.length; i++) {
    const sh = state.shrimp[i]!;
    sh.hopPhase += dt * 4;
    if (sh.pauseTimer > 0) {
      sh.pauseTimer -= dt;
      sh.y = substrateHeight(sh.x, sh.z) + 0.006;
      continue;
    }
    const dx = sh.targetX - sh.x;
    const dz = sh.targetZ - sh.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.018) {
      sh.pauseTimer = rng.range(1.2, 4.2);
      sh.targetX = clamp(sh.x + rng.range(-0.24, 0.24), -HALF_W + 0.05, HALF_W - 0.05);
      sh.targetZ = clamp(sh.z + rng.range(-0.12, 0.12), -0.1, HALF_D - 0.04);
      continue;
    }
    const step = Math.min(dist, sh.speed * dt);
    sh.x += (dx / dist) * step;
    sh.z += (dz / dist) * step;
    const desiredYaw = Math.atan2(dx, dz);
    let diff = desiredYaw - sh.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    sh.yaw += diff * Math.min(1, dt * 6);
    const hop = Math.max(0, Math.sin(sh.hopPhase * 2.1)) * 0.004;
    sh.y = substrateHeight(sh.x, sh.z) + 0.006 + hop;
  }
};
