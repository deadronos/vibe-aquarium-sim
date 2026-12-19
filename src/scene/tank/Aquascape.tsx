import type { ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { TANK, TANK_ORIGIN, substrateHeight } from '../../config/scene';
import { ANEMONE, scatter } from '../../sim/aquascape';
import type { PlantClump } from '../../sim/aquascape';
import { plantGrowth } from '../../sim/care';
import { resolvedDriftwoodPaths, resolvedPlants, resolvedRocks } from '../../sim/customization';
import { createRandom } from '../../sim/random';
import { useAquarium } from '../../state/store';
import { barkTexture, sandTexture } from '../textures';
import {
  PLANT_GEOMETRY,
  buildAnemoneTentacle,
  buildRock,
  buildSubstrate,
  taperedTube,
} from './aquascapeGeometry';
import { makeUnderwater } from './underwater';
import { useDispose } from '../dispose';

const SWAY = /* glsl */ `
{
  vec3 swayBase = instanceMatrix[3].xyz;
  float swayH = position.y;
  float swayK = swayH * swayH * uSway;
  transformed.x += sin(uTime * 0.9 + swayBase.x * 9.0 + swayBase.z * 5.0 + swayH * 2.4) * swayK;
  transformed.z += (cos(uTime * 0.7 + swayBase.x * 6.0 + swayH * 2.0) * 0.6 + 0.4) * swayK;
}
`;

// The sway amount is a uniform, so every plant kind and the anemone share one program.
const plantMaterial = (sway: number) =>
  makeUnderwater(
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.65 }),
    {
      caustics: true,
      vertexHead: 'uniform float uSway;',
      vertexDeform: SWAY,
      uniforms: { uSway: { value: sway } },
    }
  );

const PlantClumpView = ({ clump, index }: { clump: PlantClump; index: number }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const points = useMemo(() => scatter(clump, 500 + index), [clump, index]);
  const geometry = useMemo(() => PLANT_GEOMETRY[clump.kind](), [clump.kind]);
  useDispose(geometry);
  const material = useMemo(
    () => plantMaterial(clump.kind === 'ribbon' ? 0.09 : clump.kind === 'sword' ? 0.03 : 0.12),
    [clump.kind]
  );
  useDispose(material);
  // Plants fill out over real days; rounded so the minute-by-minute care clock rarely re-lays them.
  const growth = useAquarium(
    (state) => Math.round(plantGrowth(state.care, state.careNow) * 100) / 100
  );
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    points.forEach((p, i) => {
      dummy.position.set(p.x, substrateHeight(p.x, p.z) - 0.004, p.z);
      dummy.rotation.set(
        0,
        clump.kind === 'sword' ? (i / points.length) * Math.PI * 2 + p.r * 0.2 : p.r,
        0
      );
      if (clump.kind === 'ribbon') dummy.rotateX((p.r - Math.PI) * 0.04);
      const h = clump.height * p.s * growth;
      const widthScale = clump.kind === 'carpet' ? clump.height : 1;
      dummy.scale.set(widthScale, h, clump.kind === 'carpet' ? clump.height : h);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
  }, [points, clump, growth]);
  return (
    <instancedMesh ref={mesh} args={[geometry, material, points.length]} frustumCulled={false} />
  );
};

const TENTACLES = 110;

/** The clownfish's anemone: a squat column with a crown of swaying tentacles. */
const Anemone = () => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const assets = useMemo(
    () => ({
      tentacle: buildAnemoneTentacle(),
      column: new THREE.CylinderGeometry(0.034, 0.03, ANEMONE.height * 0.5, 14),
      tentacleMaterial: plantMaterial(0.18),
      columnMaterial: makeUnderwater(
        new THREE.MeshStandardMaterial({ color: '#c98a6a', roughness: 0.7 }),
        { caustics: true }
      ),
    }),
    []
  );
  useDispose(assets);
  useLayoutEffect(() => {
    const random = createRandom(77);
    const dummy = new THREE.Object3D();
    const top = ANEMONE.y + ANEMONE.height * 0.45;
    for (let i = 0; i < TENTACLES; i++) {
      // Sunflower spiral over the oral disc; outer tentacles lean further out.
      const t = Math.sqrt((i + 0.5) / TENTACLES);
      const angle = i * 2.39996;
      const r = t * 0.034;
      dummy.position.set(ANEMONE.x + Math.cos(angle) * r, top, ANEMONE.z + Math.sin(angle) * r);
      dummy.rotation.set(0, -angle, 0);
      dummy.rotateZ(-(0.15 + t * 0.95) + random.range(-0.12, 0.12));
      dummy.scale.setScalar(ANEMONE.height * random.range(0.75, 1.05));
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    }
    mesh.current!.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <group>
      <mesh
        geometry={assets.column}
        material={assets.columnMaterial}
        position={[ANEMONE.x, ANEMONE.y + ANEMONE.height * 0.2, ANEMONE.z]}
      />
      <instancedMesh
        ref={mesh}
        args={[assets.tentacle, assets.tentacleMaterial, TENTACLES]}
        frustumCulled={false}
      />
    </group>
  );
};

const PEBBLE_COUNT = 72;
const PEBBLE_COLORS = ['#8f8778', '#6f6b62', '#a89a82', '#5b5d58', '#9c8b73'] as const;

/** Scattered river pebbles nestled around the rocks and sand slope. */
const RiverPebbles = ({ rocks }: { rocks: ReturnType<typeof resolvedRocks> }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const assets = useMemo(() => {
    const geometry = new THREE.IcosahedronGeometry(0.01, 1);
    const material = makeUnderwater(
      new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }),
      { caustics: true }
    );
    return { geometry, material };
  }, []);
  useDispose(assets);

  useLayoutEffect(() => {
    const inst = mesh.current;
    if (!inst) return;
    const random = createRandom(307);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const halfW = TANK.width / 2 - 0.05;
    const halfD = TANK.depth / 2 - 0.05;

    for (let i = 0; i < PEBBLE_COUNT; i++) {
      // Cluster two thirds of the pebbles around rocks for natural hardscape transitions.
      let x: number;
      let z: number;
      if (i < PEBBLE_COUNT * 0.68) {
        const rock = rocks[i % rocks.length]!;
        const angle = random.range(0, Math.PI * 2);
        const dist = rock.radius * random.range(0.9, 2.2);
        x = Math.max(-halfW, Math.min(halfW, rock.x + Math.cos(angle) * dist));
        z = Math.max(-halfD, Math.min(halfD, rock.z + Math.sin(angle) * dist));
      } else {
        x = random.range(-halfW, halfW);
        z = random.range(-halfD, halfD);
      }
      const sx = random.range(0.55, 1.5);
      const sy = random.range(0.32, 0.68);
      const sz = random.range(0.55, 1.4);
      dummy.position.set(x, substrateHeight(x, z) + sy * 0.004, z);
      dummy.rotation.set(
        random.range(-0.25, 0.25),
        random.range(0, Math.PI * 2),
        random.range(-0.25, 0.25)
      );
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.set(PEBBLE_COLORS[i % PEBBLE_COLORS.length]!);
      color.offsetHSL(0, 0, random.range(-0.05, 0.05));
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, [rocks]);

  return (
    <instancedMesh
      ref={mesh}
      args={[assets.geometry, assets.material, PEBBLE_COUNT]}
      frustumCulled={false}
    />
  );
};

const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TANK_ORIGIN[1] + 0.06));
const dragHit = new THREE.Vector3();

export const Aquascape = () => {
  const customization = useAquarium((state) => state.customization);
  const editMode = useAquarium((state) => state.editMode);
  const selectedItem = useAquarium((state) => state.selectedItem);
  const setSelectedItem = useAquarium((state) => state.setSelectedItem);
  const [dragging, setDragging] = useState(false);

  const rocks = useMemo(() => resolvedRocks(customization), [customization]);
  const plants = useMemo(() => resolvedPlants(customization), [customization]);
  const woodPaths = useMemo(() => resolvedDriftwoodPaths(customization), [customization]);

  const woodGeometries = useMemo(() => {
    const v = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
    return woodPaths.map((path) =>
      taperedTube(
        new THREE.CatmullRomCurve3(path.points.map(v)),
        path.segments,
        path.radial,
        path.radiusStart,
        path.radiusEnd
      )
    );
  }, [woodPaths]);
  useDispose(woodGeometries);

  const assets = useMemo(() => {
    const sand = makeUnderwater(
      new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 1, color: '#e6d6bc' }),
      { caustics: true }
    );
    const stone = makeUnderwater(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
      { caustics: true }
    );
    const bark = barkTexture().clone();
    bark.repeat.set(2, 1);
    bark.needsUpdate = true;
    const wood = makeUnderwater(
      new THREE.MeshStandardMaterial({ map: bark, roughness: 0.9, color: '#b38f72' }),
      { caustics: true }
    );
    return {
      substrate: buildSubstrate(),
      rocks: rocks.map((r) => buildRock(r.seed)),
      sand,
      stone,
      woodMaterial: wood,
    };
    // Build rock geometries once using default seeds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useDispose(assets);

  const dragOrigin = useRef<{
    item: string;
    startX: number;
    startZ: number;
    ox: number;
    oz: number;
  } | null>(null);

  const startDrag = (item: string, event: ThreeEvent<PointerEvent>) => {
    if (!editMode) return;
    event.stopPropagation();
    setSelectedItem(item);
    if (!event.ray.intersectPlane(dragPlane, dragHit)) return;
    const store = useAquarium.getState().customization;
    let ox = 0;
    let oz = 0;
    if (item === 'wood') [ox, oz] = store.woodOffset;
    else if (item.startsWith('rock:')) {
      const idx = Number(item.slice(5));
      [ox, oz] = store.rockOffsets[idx] ?? [0, 0];
    } else if (item.startsWith('plant:')) {
      const idx = Number(item.slice(6));
      [ox, oz] = store.plantOffsets[idx] ?? [0, 0];
    }
    dragOrigin.current = {
      item,
      startX: dragHit.x - TANK_ORIGIN[0],
      startZ: dragHit.z - TANK_ORIGIN[2],
      ox,
      oz,
    };
    setDragging(true);
  };

  const moveDrag = (event: ThreeEvent<PointerEvent>) => {
    const origin = dragOrigin.current;
    if (!editMode || !origin) return;
    event.stopPropagation();
    if (!event.ray.intersectPlane(dragPlane, dragHit)) return;
    const dx = origin.ox + (dragHit.x - TANK_ORIGIN[0] - origin.startX);
    const dz = origin.oz + (dragHit.z - TANK_ORIGIN[2] - origin.startZ);
    const store = useAquarium.getState();
    if (origin.item === 'wood') store.setWoodOffset(dx, dz);
    else if (origin.item.startsWith('rock:'))
      store.setRockOffset(Number(origin.item.slice(5)), dx, dz);
    else if (origin.item.startsWith('plant:'))
      store.setPlantOffset(Number(origin.item.slice(6)), dx, dz);
  };

  const endDrag = () => {
    dragOrigin.current = null;
    setDragging(false);
  };

  return (
    <group position={TANK_ORIGIN}>
      <mesh geometry={assets.substrate} material={assets.sand} />
      {rocks.map((r, i) => (
        <mesh
          key={i}
          geometry={assets.rocks[i]}
          material={assets.stone}
          position={[r.x, r.y, r.z]}
          rotation-y={r.yaw}
          scale={[r.radius * 1.2, r.radius * r.squash, r.radius]}
          onPointerDown={(e) => startDrag(`rock:${i}`, e)}
        />
      ))}
      {woodGeometries.map((geo, i) => (
        <mesh
          key={i}
          geometry={geo}
          material={assets.woodMaterial}
          onPointerDown={(e) => startDrag('wood', e)}
        />
      ))}
      {plants.map((clump, i) => (
        <PlantClumpView key={i} clump={clump} index={i} />
      ))}
      <RiverPebbles rocks={rocks} />
      <Anemone />
      {editMode && (
        <>
          {plants.slice(0, -1).map((clump, i) => (
            <mesh
              key={`handle-plant-${i}`}
              position={[clump.x, substrateHeight(clump.x, clump.z) + 0.04, clump.z]}
              onPointerDown={(e) => startDrag(`plant:${i}`, e)}
            >
              <sphereGeometry args={[0.024, 12, 10]} />
              <meshBasicMaterial
                color={selectedItem === `plant:${i}` ? '#e3a35c' : '#7fae4f'}
                transparent
                opacity={0.75}
              />
            </mesh>
          ))}
          {dragging && (
            <mesh
              rotation-x={-Math.PI / 2}
              position={[0, 0.06, 0]}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerLeave={endDrag}
            >
              <planeGeometry args={[TANK.width, TANK.depth]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
        </>
      )}
    </group>
  );
};
