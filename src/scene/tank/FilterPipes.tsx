import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TANK } from '../../config/scene';
import { makeUnderwater } from './underwater';
import { useDispose } from '../dispose';

const { width: W, height: H, depth: D, waterLevel: WL } = TANK;

const pipe = (points: [number, number, number][], radius: number) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      false,
      'catmullrom',
      0.1
    ),
    48,
    radius,
    12
  );

/** Filter intake and outflow pipes and the heater with its glowing indicator. */
export const FilterPipes = () => {
  const heaterGlow = useRef<THREE.MeshBasicMaterial>(null);

  const parts = useMemo(() => {
    const pipeGlass = makeUnderwater(
      new THREE.MeshPhysicalMaterial({
        color: '#cfe9e2',
        roughness: 0.08,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      })
    );
    const intake = pipe(
      [
        [0.5, 0.12, -D / 2 + 0.035],
        [0.5, H - 0.02, -D / 2 + 0.035],
        [0.5, H + 0.025, -D / 2 + 0.01],
        [0.5, H + 0.02, -D / 2 - 0.03],
        [0.5, H - 0.12, -D / 2 - 0.035],
      ],
      0.008
    );
    const outflow = pipe(
      [
        [-0.5, H - 0.12, -D / 2 - 0.035],
        [-0.5, H + 0.02, -D / 2 - 0.03],
        [-0.5, H + 0.025, -D / 2 + 0.01],
        [-0.5, WL - 0.02, -D / 2 + 0.035],
        [-0.5, WL - 0.04, -D / 2 + 0.07],
      ],
      0.008
    );
    return { pipeGlass, intake, outflow };
  }, []);
  useDispose(parts);

  useFrame(() => {
    heaterGlow
      .current!.color.setRGB(1, 0.35, 0.1)
      .multiplyScalar(1.5 + Math.sin(performance.now() * 0.0004) * 0.5);
  });

  return (
    <>
      <mesh geometry={parts.intake} material={parts.pipeGlass} renderOrder={6} />
      <mesh geometry={parts.outflow} material={parts.pipeGlass} renderOrder={6} />
      <mesh position={[0.5, 0.1, -D / 2 + 0.035]} material={parts.pipeGlass} renderOrder={6}>
        <cylinderGeometry args={[0.013, 0.013, 0.07, 16]} />
      </mesh>
      <group position={[-0.43, 0.2, -D / 2 + 0.03]} rotation-z={0.5}>
        <mesh material={parts.pipeGlass} renderOrder={6}>
          <cylinderGeometry args={[0.011, 0.011, 0.2, 14]} />
        </mesh>
        <mesh position-y={-0.08}>
          <cylinderGeometry args={[0.004, 0.004, 0.02, 8]} />
          <meshBasicMaterial ref={heaterGlow} toneMapped={false} />
        </mesh>
      </group>
      {/* Slim glass aquarium thermometer suction-cupped to the inside right glass. */}
      <group position={[W / 2 - 0.018, 0.24, 0.09]}>
        <mesh material={parts.pipeGlass} renderOrder={6}>
          <cylinderGeometry args={[0.0045, 0.0045, 0.11, 12]} />
        </mesh>
        {/* White scale card inside the glass tube. */}
        <mesh position={[-0.0008, 0.005, 0]}>
          <boxGeometry args={[0.001, 0.082, 0.005]} />
          <meshStandardMaterial color="#ece7dc" roughness={0.7} />
        </mesh>
        {/* Red alcohol bulb & column (~25 °C). */}
        <mesh position={[0, -0.046, 0]}>
          <sphereGeometry args={[0.0042, 10, 10]} />
          <meshStandardMaterial color="#c9362b" roughness={0.35} />
        </mesh>
        <mesh position={[0, -0.014, 0]}>
          <cylinderGeometry args={[0.0012, 0.0012, 0.062, 8]} />
          <meshStandardMaterial color="#c9362b" roughness={0.35} />
        </mesh>
        {/* Dark rubber suction cup holding the thermometer to the right pane. */}
        <mesh position={[0.009, 0.02, 0]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.009, 0.006, 0.006, 12]} />
          <meshStandardMaterial color="#25282a" roughness={0.85} />
        </mesh>
      </group>
    </>
  );
};
