import { ROOM, TANK_ORIGIN } from '../config/scene';
import type { Random } from './random';
import type { Weather } from './timeOfDay';

export type CatMode = 'walking' | 'watching' | 'resting';

export type CatSpotId = 'tank' | 'rugLeft' | 'rugRight' | 'lampWall' | 'windowWall';

export interface CatSpot {
  id: CatSpotId;
  x: number;
  z: number;
  yaw: number;
  behavior: 'watching' | 'resting';
}

/** Cozy floor spots cleared of the cabinet, potted plant, lamp base, coffee table and sofa. */
export const CAT_SPOTS: Record<CatSpotId, CatSpot> = {
  // ~85 cm back from the cabinet front so the upward sightline clears the cupboard into the water.
  tank: {
    id: 'tank',
    x: 0,
    z: TANK_ORIGIN[2] + 1.1,
    yaw: Math.PI,
    behavior: 'watching',
  },
  rugLeft: {
    id: 'rugLeft',
    x: -1.08,
    z: -0.92,
    yaw: 0.95,
    behavior: 'resting',
  },
  rugRight: {
    id: 'rugRight',
    x: 1.02,
    z: -0.38,
    yaw: -0.75,
    behavior: 'resting',
  },
  lampWall: {
    id: 'lampWall',
    x: 1.05,
    z: -1.62,
    yaw: -0.65,
    behavior: 'resting',
  },
  windowWall: {
    id: 'windowWall',
    x: -1.98,
    z: -1.25,
    yaw: 1.35,
    behavior: 'resting',
  },
};

const NAP_SPOTS: readonly CatSpotId[] = ['rugLeft', 'rugRight', 'lampWall', 'windowWall'];

// Coffee table centre & avoidance radius (keeps the cat from cutting straight through its legs).
const TABLE_X = 0.05;
const TABLE_Z = 0.3;
const TABLE_AVOID_RADIUS = 0.62;

const WALK_SPEED = 0.44;
const TURN_SPEED = 4.6;

export interface CatState {
  mode: CatMode;
  spot: CatSpotId;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  modeTimer: number;
  walkPhase: number;
  tailPhase: number;
  breathPhase: number;
  /** 0 = standing/walking, 1 = seated upright watching the fish tank. */
  sitBlend: number;
  /** 0 = upright/walking, 1 = curled up resting on the rug or beside a wall. */
  restBlend: number;
  /** Normalized 0..1 index into the fish school so sim/cat stays decoupled from sim/school. */
  targetFishSlot: number;
  fishSwitchTimer: number;
  /** True while the cat is close in front of the aquarium cabinet. */
  nearGlass: boolean;
  /** One-shot pulse fired when the cat settles in front of the tank. */
  startleEvent: boolean;
}

const damp = (current: number, target: number, lambda: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

const wrapAngle = (angle: number) => {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

const pickNextSpot = (current: CatSpotId, rng: Random): CatSpotId => {
  if (current === 'tank') {
    return NAP_SPOTS[Math.floor(rng.range(0, NAP_SPOTS.length))]!;
  }
  // After a nap, visit the tank most of the time; otherwise meander to a different nap spot.
  if (rng.next() < 0.72) return 'tank';
  const candidates = NAP_SPOTS.filter((id) => id !== current);
  return candidates[Math.floor(rng.range(0, candidates.length))]!;
};

const setDestination = (cat: CatState, spotId: CatSpotId, rng: Random) => {
  cat.spot = spotId;
  cat.mode = 'walking';
  if (spotId === 'tank') {
    cat.targetX = rng.range(-0.46, 0.46);
    cat.targetZ = CAT_SPOTS.tank.z + rng.range(-0.06, 0.08);
    // Face slightly inward toward the centre of the tank glass.
    cat.targetYaw = Math.PI + Math.atan2(-cat.targetX, 1.1) * 0.4;
    cat.targetFishSlot = rng.next();
    cat.fishSwitchTimer = rng.range(3.2, 5.6);
  } else {
    const spot = CAT_SPOTS[spotId];
    cat.targetX = spot.x + rng.range(-0.08, 0.08);
    cat.targetZ = spot.z + rng.range(-0.06, 0.06);
    cat.targetYaw = spot.yaw + rng.range(-0.22, 0.22);
  }
};

export const createCat = (rng: Random): CatState => {
  const start = CAT_SPOTS.lampWall;
  return {
    mode: 'resting',
    spot: 'lampWall',
    x: start.x,
    z: start.z,
    yaw: start.yaw,
    targetX: start.x,
    targetZ: start.z,
    targetYaw: start.yaw,
    // Short first nap so visitors soon see the cat stand up, stroll over, and watch the fish.
    modeTimer: rng.range(7, 11),
    walkPhase: 0,
    tailPhase: 0,
    breathPhase: 0,
    sitBlend: 0,
    restBlend: 1,
    targetFishSlot: rng.next(),
    fishSwitchTimer: 4,
    nearGlass: false,
    startleEvent: false,
  };
};

/** Pure cat state machine: alternates between watching individual fish and napping on rug/wall spots. */
export const stepCat = (cat: CatState, dt: number, rng: Random) => {
  cat.startleEvent = false;
  cat.breathPhase += dt * (cat.mode === 'resting' ? 1.45 : 2.1);
  cat.tailPhase += dt * (cat.mode === 'watching' ? 1.65 : cat.mode === 'resting' ? 0.55 : 2.8);

  if (cat.mode === 'walking') {
    cat.sitBlend = damp(cat.sitBlend, 0, 4.5, dt);
    cat.restBlend = damp(cat.restBlend, 0, 3.8, dt);

    const dx = cat.targetX - cat.x;
    const dz = cat.targetZ - cat.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.07) {
      cat.x = cat.targetX;
      cat.z = cat.targetZ;
      if (cat.spot === 'tank') {
        cat.mode = 'watching';
        cat.modeTimer = rng.range(16, 26);
        cat.fishSwitchTimer = rng.range(2.8, 4.8);
        cat.targetFishSlot = rng.next();
        cat.startleEvent = true;
      } else {
        cat.mode = 'resting';
        cat.modeTimer = rng.range(18, 30);
      }
      return;
    }

    // Wait briefly until mostly stood up from a nap before stepping forward.
    const standFactor = Math.max(0.15, 1 - cat.restBlend * 0.85);
    let vx = dx / dist;
    let vz = dz / dist;

    // Gentle steering around the coffee table so the cat stays in clear open floor lanes.
    const tx = cat.x - TABLE_X;
    const tz = cat.z - TABLE_Z;
    const tDist = Math.hypot(tx, tz);
    if (tDist > 1e-4 && tDist < TABLE_AVOID_RADIUS) {
      const push = (1 - tDist / TABLE_AVOID_RADIUS) * 1.4;
      vx += (tx / tDist) * push;
      vz += (tz / tDist) * push;
      const vLen = Math.hypot(vx, vz);
      if (vLen > 1e-4) {
        vx /= vLen;
        vz /= vLen;
      }
    }

    const step = Math.min(dist, WALK_SPEED * standFactor * dt);
    const nextX = cat.x + vx * step;
    const nextZ = cat.z + vz * step;
    cat.x = Math.max(-ROOM.width / 2 + 0.38, Math.min(ROOM.width / 2 - 0.38, nextX));
    cat.z = Math.max(-ROOM.depth / 2 + 0.38, Math.min(ROOM.depth / 2 - 0.38, nextZ));
    cat.walkPhase += step * 14;

    const desiredYaw = Math.atan2(vx, vz);
    cat.yaw += wrapAngle(desiredYaw - cat.yaw) * Math.min(1, dt * TURN_SPEED);
    cat.nearGlass = Math.hypot(cat.x, cat.z - TANK_ORIGIN[2]) < 1.25;
    return;
  }

  if (cat.mode === 'watching') {
    cat.sitBlend = damp(cat.sitBlend, 1, 3.0, dt);
    cat.restBlend = damp(cat.restBlend, 0, 4.0, dt);
    cat.yaw += wrapAngle(cat.targetYaw - cat.yaw) * Math.min(1, dt * 3.5);
    cat.nearGlass = true;

    cat.fishSwitchTimer -= dt;
    if (cat.fishSwitchTimer <= 0) {
      cat.targetFishSlot = rng.next();
      cat.fishSwitchTimer = rng.range(3.2, 5.8);
    }

    cat.modeTimer -= dt;
    if (cat.modeTimer <= 0) {
      setDestination(cat, pickNextSpot(cat.spot, rng), rng);
    }
    return;
  }

  // resting: curled comfortably on the rug or beside the wall
  cat.sitBlend = damp(cat.sitBlend, 0, 3.8, dt);
  cat.restBlend = damp(cat.restBlend, 1, 2.2, dt);
  cat.yaw += wrapAngle(cat.targetYaw - cat.yaw) * Math.min(1, dt * 2.5);
  cat.nearGlass = false;
  cat.modeTimer -= dt;
  if (cat.modeTimer <= 0) {
    setDestination(cat, pickNextSpot(cat.spot, rng), rng);
  }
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
