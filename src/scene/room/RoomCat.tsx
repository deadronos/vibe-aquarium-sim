import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { SWIM_BOUNDS } from '../../config/scene';
import { createCat, stepCat } from '../../sim/cat';
import { createRandom } from '../../sim/random';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { useDispose } from '../dispose';
import { simulation } from '../fish/simulation';

/**
 * Cozy stylized ginger tabby that occasionally pads across the floor, sits down in front of the
 * cabinet to watch the fish (triggering a gentle fish startle), and wanders away again.
 */
export const RoomCat = () => {
  const showCat = useAquarium((state) => state.showCat);
  const quality = useAquarium((state) => state.quality);
  const root = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const legRefs = useRef<(THREE.Mesh | null)[]>([]);
  const body = useRef<THREE.Mesh>(null);
  const rng = useMemo(() => createRandom(881), []);
  const catRef = useRef(createCat(rng));

  const assets = useMemo(() => {
    const ginger = new THREE.MeshStandardMaterial({ color: '#c97b42', roughness: 0.92 });
    const stripe = new THREE.MeshStandardMaterial({ color: '#8f4f24', roughness: 0.92 });
    const cream = new THREE.MeshStandardMaterial({ color: '#efe1cc', roughness: 0.95 });
    const nose = new THREE.MeshStandardMaterial({ color: '#d48d88', roughness: 0.65 });
    const eye = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.25 });
    const pupil = new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.2 });

    const bodyGeo = new THREE.CapsuleGeometry(0.082, 0.22, 6, 12);
    const headGeo = new THREE.SphereGeometry(0.072, 14, 12);
    const earGeo = new THREE.ConeGeometry(0.028, 0.056, 4);
    const muzzleGeo = new THREE.SphereGeometry(0.032, 10, 8);
    const noseGeo = new THREE.SphereGeometry(0.011, 8, 6);
    const eyeGeo = new THREE.SphereGeometry(0.013, 8, 6);
    const pupilGeo = new THREE.SphereGeometry(0.007, 6, 6);
    const legGeo = new THREE.CapsuleGeometry(0.022, 0.1, 4, 8);
    const tailGeo = new THREE.CapsuleGeometry(0.018, 0.24, 4, 8);
    const chestGeo = new THREE.SphereGeometry(0.06, 10, 8);

    return {
      ginger,
      stripe,
      cream,
      nose,
      eye,
      pupil,
      bodyGeo,
      headGeo,
      earGeo,
      muzzleGeo,
      noseGeo,
      eyeGeo,
      pupilGeo,
      legGeo,
      tailGeo,
      chestGeo,
    };
  }, []);
  useDispose(assets);

  useFrame((_, delta) => {
    const group = root.current;
    if (!group) return;
    if (!showCat || prefersReducedMotion()) {
      group.visible = false;
      return;
    }
    const dt = Math.min(delta, 0.1);
    const cat = catRef.current;
    stepCat(cat, dt, rng);

    group.visible = cat.mode !== 'away';
    if (!group.visible) return;

    group.position.set(cat.x, 0, cat.z);
    group.rotation.y = cat.yaw;

    const sit = cat.sitBlend;
    if (body.current) {
      // Tilt body upright slightly as the cat settles to watch the aquarium.
      body.current.position.set(0, 0.165 + sit * 0.045, -sit * 0.02);
      body.current.rotation.set(Math.PI / 2 - sit * 0.72, 0, 0);
    }

    if (head.current) {
      head.current.position.set(0, 0.225 + sit * 0.115, 0.17 - sit * 0.085);
      // Look gently up at the fish tank while sitting.
      head.current.rotation.set(-sit * 0.42, Math.sin(cat.tailPhase * 0.5) * 0.09 * sit, 0);
    }

    if (tail.current) {
      tail.current.position.set(0, 0.18 - sit * 0.12, -0.17 + sit * 0.04);
      tail.current.rotation.set(
        -0.55 + sit * 0.4,
        Math.sin(cat.tailPhase) * (0.28 + sit * 0.18),
        Math.cos(cat.tailPhase * 0.7) * 0.14
      );
    }

    const walkAmp = (1 - sit) * 0.42;
    const swings = [
      Math.sin(cat.walkPhase) * walkAmp,
      -Math.sin(cat.walkPhase) * walkAmp,
      -Math.sin(cat.walkPhase) * walkAmp * (1 - sit),
      Math.sin(cat.walkPhase) * walkAmp * (1 - sit),
    ];
    for (let i = 0; i < 4; i++) {
      const leg = legRefs.current[i];
      if (!leg) continue;
      leg.rotation.x = i >= 2 ? swings[i]! - sit * 1.1 : swings[i]!;
      leg.position.y = i >= 2 ? 0.085 - sit * 0.032 : 0.085;
    }

    if (cat.startleEvent) {
      const clampedX = Math.max(SWIM_BOUNDS.minX * 0.7, Math.min(SWIM_BOUNDS.maxX * 0.7, cat.x));
      simulation.school.startle(clampedX, 0.22, SWIM_BOUNDS.maxZ + 0.05);
    }
  });

  if (!showCat) return null;
  const castShadow = quality !== 'low';

  return (
    <group ref={root} visible={false}>
      <mesh
        ref={body}
        geometry={assets.bodyGeo}
        material={assets.ginger}
        position={[0, 0.165, 0]}
        rotation-x={Math.PI / 2}
        castShadow={castShadow}
      >
        {/* Subtle cream chest bib. */}
        <mesh
          geometry={assets.chestGeo}
          material={assets.cream}
          position={[0, 0.1, 0.035]}
          scale={[0.92, 0.75, 0.85]}
        />
        {/* Tabby saddle band. */}
        <mesh
          geometry={assets.chestGeo}
          material={assets.stripe}
          position={[0, -0.02, -0.03]}
          scale={[1.15, 0.9, 0.72]}
        />
      </mesh>

      <group ref={head} position={[0, 0.225, 0.17]}>
        <mesh geometry={assets.headGeo} material={assets.ginger} castShadow={castShadow} />
        <mesh
          geometry={assets.earGeo}
          material={assets.ginger}
          position={[-0.044, 0.068, -0.005]}
          rotation={[0.08, 0.25, 0.25]}
        />
        <mesh
          geometry={assets.earGeo}
          material={assets.ginger}
          position={[0.044, 0.068, -0.005]}
          rotation={[0.08, -0.25, -0.25]}
        />
        <mesh geometry={assets.muzzleGeo} material={assets.cream} position={[0, -0.018, 0.056]} />
        <mesh geometry={assets.noseGeo} material={assets.nose} position={[0, -0.008, 0.082]} />
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.026, 0.014, 0.058]}>
            <mesh geometry={assets.eyeGeo} material={assets.eye} />
            <mesh geometry={assets.pupilGeo} material={assets.pupil} position={[0, 0, 0.009]} />
          </group>
        ))}
      </group>

      <group ref={tail} position={[0, 0.18, -0.17]}>
        <mesh
          geometry={assets.tailGeo}
          material={assets.stripe}
          position={[0, 0.11, -0.06]}
          rotation-x={-0.65}
          castShadow={castShadow}
        />
      </group>

      {[
        [-0.046, 0.085, 0.1],
        [0.046, 0.085, 0.1],
        [-0.05, 0.085, -0.1],
        [0.05, 0.085, -0.1],
      ].map((pos, i) => (
        <mesh
          key={i}
          ref={(el) => {
            legRefs.current[i] = el;
          }}
          geometry={assets.legGeo}
          material={i < 2 ? assets.cream : assets.ginger}
          position={pos as [number, number, number]}
          castShadow={castShadow}
        />
      ))}
    </group>
  );
};
