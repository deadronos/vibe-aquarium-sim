import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TANK_ORIGIN } from '../../config/scene';
import { SHRIMP_COUNT, SNAIL_COUNT, createCleaners, stepCleaners } from '../../sim/cleaners';
import { createRandom } from '../../sim/random';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { useDispose } from '../dispose';
import { makeUnderwater } from './underwater';

const dummy = new THREE.Object3D();

/**
 * Small tank-crew cleaners: nerite snails gliding on the glass and cherry shrimp foraging along
 * the sand bed. Both go through `makeUnderwater` and allocate nothing per frame.
 */
export const Cleaners = () => {
  const showCleaners = useAquarium((state) => state.showCleaners);
  const snailMesh = useRef<THREE.InstancedMesh>(null);
  const shrimpMesh = useRef<THREE.InstancedMesh>(null);
  const rng = useMemo(() => createRandom(612), []);
  const cleanersRef = useRef(createCleaners(rng));

  const assets = useMemo(() => {
    const snailGeo = new THREE.SphereGeometry(0.011, 10, 8);
    snailGeo.scale(1.15, 0.85, 0.9);
    const snailMat = makeUnderwater(
      new THREE.MeshStandardMaterial({ color: '#7d5329', roughness: 0.55, metalness: 0.05 }),
      { caustics: true }
    );

    // Compact curved shrimp body.
    const shrimpGeo = new THREE.CapsuleGeometry(0.0045, 0.016, 4, 8);
    shrimpGeo.rotateX(Math.PI / 2);
    const shrimpMat = makeUnderwater(
      new THREE.MeshStandardMaterial({
        color: '#c93c34',
        roughness: 0.35,
        transparent: true,
        opacity: 0.9,
      }),
      { caustics: true }
    );

    return { snailGeo, snailMat, shrimpGeo, shrimpMat };
  }, []);
  useDispose(assets);

  useFrame((_, delta) => {
    if (!showCleaners) return;
    const dt = prefersReducedMotion() ? 0 : Math.min(delta, 0.1);
    const cleaners = cleanersRef.current;
    if (dt > 0) stepCleaners(cleaners, dt, rng);

    const snails = snailMesh.current;
    if (snails) {
      for (let i = 0; i < SNAIL_COUNT; i++) {
        const s = cleaners.snails[i]!;
        dummy.position.set(s.x, s.y, s.z);
        if (s.pane === 0) dummy.rotation.set(0, 0, s.heading);
        else dummy.rotation.set(s.heading, s.pane === 1 ? Math.PI / 2 : -Math.PI / 2, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        snails.setMatrixAt(i, dummy.matrix);
      }
      snails.instanceMatrix.needsUpdate = true;
    }

    const shrimp = shrimpMesh.current;
    if (shrimp) {
      for (let i = 0; i < SHRIMP_COUNT; i++) {
        const sh = cleaners.shrimp[i]!;
        dummy.position.set(sh.x, sh.y, sh.z);
        dummy.rotation.set(0, sh.yaw, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        shrimp.setMatrixAt(i, dummy.matrix);
      }
      shrimp.instanceMatrix.needsUpdate = true;
    }
  });

  if (!showCleaners) return null;

  return (
    <group position={TANK_ORIGIN}>
      <instancedMesh
        ref={snailMesh}
        args={[assets.snailGeo, assets.snailMat, SNAIL_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={shrimpMesh}
        args={[assets.shrimpGeo, assets.shrimpMat, SHRIMP_COUNT]}
        frustumCulled={false}
      />
    </group>
  );
};
