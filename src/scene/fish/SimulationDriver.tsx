import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { SWIM_BOUNDS } from '../../config/scene';
import { buildObstaclesFromLayout, fishCountKey } from '../../sim/customization';
import { useAquarium } from '../../state/store';
import { daylight } from '../daylight';
import { precompile } from '../precompile';
import { prepareRoomReflection } from '../roomReflection';
import { rebuildSchool, simulation } from './simulation';

const FIXED_STEP = 1 / 60;
/** How often the care loop (algae, growth) moves on. It changes over days, so this is plenty. */
const CARE_TICK_MS = 60_000;
const environment = {
  activity: 1,
  food: simulation.food,
  obstacles: buildObstaclesFromLayout(useAquarium.getState().customization),
  viewer: 0,
};

/**
 * Advances the shared simulation on a fixed step and answers feed and tap requests from the HUD.
 * Mount it before `FishView` so each frame steps the sim before the view reads it.
 */
export const SimulationDriver = () => {
  const accumulator = useRef(0);
  const { food } = simulation;
  const getThree = useThree((state) => state.get);

  useEffect(() => {
    const initial = useAquarium.getState().customization;
    rebuildSchool(initial);
    environment.obstacles = buildObstaclesFromLayout(initial);
    let lastFishKey = fishCountKey(initial);
    const { setFishCount, setReady, tickCare } = useAquarium.getState();
    setFishCount(simulation.school.count);
    // The fish are the last thing to mount, so the whole scene is there to compile. The veil
    // lifts once its shaders are ready rather than hitching on the first frames.
    let mounted = true;
    const { gl, scene, camera } = getThree();
    void precompile(gl, scene, camera)
      .then(prepareRoomReflection)
      .then(
        () => {
          if (mounted) setReady();
        },
        (error: unknown) => {
          console.error('Room reflection preparation failed', error);
          if (mounted) useAquarium.getState().setLoadError('crash');
        }
      );
    const careTimer = window.setInterval(() => tickCare(Date.now()), CARE_TICK_MS);
    const unsubscribe = useAquarium.subscribe((state, previous) => {
      if (state.feedRequest !== previous.feedRequest) food.feed();
      if (state.tapRequest !== previous.tapRequest) {
        // A knuckle on the front glass, somewhere along the middle.
        const x = (Math.random() - 0.5) * (SWIM_BOUNDS.maxX - SWIM_BOUNDS.minX) * 0.6;
        simulation.school.startle(
          x,
          (SWIM_BOUNDS.minY + SWIM_BOUNDS.maxY) / 2,
          SWIM_BOUNDS.maxZ + 0.04
        );
      }
      if (state.customization !== previous.customization) {
        environment.obstacles = buildObstaclesFromLayout(state.customization);
        const nextKey = fishCountKey(state.customization);
        if (nextKey !== lastFishKey) {
          lastFishKey = nextKey;
          rebuildSchool(state.customization);
          state.setFishCount(simulation.school.count);
          if (state.followedFish !== null && state.followedFish >= simulation.school.count) {
            state.setFollowedFish(0);
          }
        }
      }
    });
    return () => {
      mounted = false;
      window.clearInterval(careTimer);
      unsubscribe();
    };
  }, [food, getThree]);

  useFrame((state, delta) => {
    accumulator.current = Math.min(accumulator.current + delta, FIXED_STEP * 5);
    environment.activity = daylight.fishActivity;
    // Someone up close at the glass: the fish notice over a couple of seconds.
    const close = useAquarium.getState().viewpoint === 'glass' ? 1 : 0;
    environment.viewer = THREE.MathUtils.damp(environment.viewer, close, 0.8, delta);
    while (accumulator.current >= FIXED_STEP) {
      simulation.school.step(FIXED_STEP, environment);
      food.step(FIXED_STEP, state.clock.elapsedTime);
      accumulator.current -= FIXED_STEP;
    }
  });

  return null;
};
