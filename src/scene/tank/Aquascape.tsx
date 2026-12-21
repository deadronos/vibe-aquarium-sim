import type { ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { TANK, TANK_ORIGIN, substrateHeight } from '../../config/scene';
import { ANEMONE, DRIFTWOOD_PATHS, PLANTS, ROCKS, scatter } from '../../sim/aquascape';
import type { PlantClump } from '../../sim/aquascape';
import { plantGrowth } from '../../sim/care';
import { resolvedRocks } from '../../sim/customization';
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

const LEAF_VERT_HEAD = /* glsl */ `
uniform float uSway;
varying vec2 vLeafUv;
varying float vLeafSeed;
`;

const LEAF_VERT = /* glsl */ `
${SWAY}
vLeafUv = uv;
vLeafSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(127.1, 311.7))) * 43758.5453);
`;

const LEAF_FRAG_HEAD = /* glsl */ `
varying vec2 vLeafUv;
varying float vLeafSeed;
`;

const LEAF_FRAG_COLOR = /* glsl */ `
{
  float u = vLeafUv.x;
  float v = vLeafUv.y;
  float mid = abs(u - 0.5) * 2.0;
  // Central midrib vein and soft diagonal lateral veins.
  float midrib = smoothstep(0.13, 0.02, mid) * (1.0 - v * 0.35);
  float lateral = pow(max(0.0, sin((v * 26.0 - mid * 5.5) * 3.14159) * 0.5 + 0.5), 10.0);
  lateral *= smoothstep(0.05, 0.25, mid) * smoothstep(0.95, 0.6, mid) * 0.35;
  // Gentle edge darkening and tip brightness.
  float edgeShade = 1.0 - smoothstep(0.55, 1.0, mid) * 0.22;
  float hueShift = (vLeafSeed - 0.5) * 0.16;
  vec3 tint = vec3(1.0 + hueShift * 0.8, 1.0 + hueShift * 0.4, 1.0 - hueShift * 0.6);
  vec3 veinColor = mix(diffuseColor.rgb * 1.24, vec3(0.58, 0.78, 0.42), 0.32);
  diffuseColor.rgb = mix(diffuseColor.rgb * tint * edgeShade, veinColor, clamp(midrib * 0.55 + lateral, 0.0, 0.65));
}
`;

const ROCK_VERT_HEAD = /* glsl */ `
varying vec3 vRockLocal;
varying vec3 vRockNormal;
`;

const ROCK_VERT = /* glsl */ `
vRockLocal = position;
vRockNormal = normalize(mat3(modelMatrix) * objectNormal);
`;

const ROCK_FRAG_HEAD = /* glsl */ `
varying vec3 vRockLocal;
varying vec3 vRockNormal;

float rockHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float rockNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(rockHash(i + vec3(0, 0, 0)), rockHash(i + vec3(1, 0, 0)), f.x),
      mix(rockHash(i + vec3(0, 1, 0)), rockHash(i + vec3(1, 1, 0)), f.x),
      f.y
    ),
    mix(
      mix(rockHash(i + vec3(0, 0, 1)), rockHash(i + vec3(1, 0, 1)), f.x),
      mix(rockHash(i + vec3(0, 1, 1)), rockHash(i + vec3(1, 1, 1)), f.x),
      f.y
    ),
    f.z
  );
}

float rockFbm(vec3 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * rockNoise(p);
    p *= 2.07;
    amp *= 0.5;
  }
  return value;
}

float rockTriplanar(vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= max(w.x + w.y + w.z, 1e-4);
  float nx = rockFbm(vec3(p.y, p.z, 0.3));
  float ny = rockFbm(vec3(p.x, p.z, 1.7));
  float nz = rockFbm(vec3(p.x, p.y, 2.9));
  return nx * w.x + ny * w.y + nz * w.z;
}
`;

const ROCK_FRAG_COLOR = /* glsl */ `
{
  vec3 p = vUwWorld * 18.0;
  vec3 rn = normalize(vRockNormal);
  float grain = rockTriplanar(p, rn);
  float fine = rockNoise(p * 3.4);
  float strata = sin(vRockLocal.y * 28.0 + grain * 4.5) * 0.5 + 0.5;
  float detail = mix(0.76, 1.24, grain * 0.65 + strata * 0.2 + fine * 0.15);
  // Subtle mossy tint on upward-facing facets.
  float moss = smoothstep(0.55, 0.92, rn.y) * smoothstep(0.45, 0.78, grain) * 0.24;
  vec3 mossColor = vec3(0.24, 0.36, 0.2);
  diffuseColor.rgb = mix(diffuseColor.rgb * detail, mossColor, moss);
}
`;

const ROCK_FRAG_NORMAL = /* glsl */ `
{
  vec3 p = vUwWorld * 22.0;
  vec3 rn = normalize(vRockNormal);
  float eps = 0.08;
  float h0 = rockTriplanar(p, rn);
  float hx = rockTriplanar(p + vec3(eps, 0.0, 0.0), rn) - h0;
  float hy = rockTriplanar(p + vec3(0.0, eps, 0.0), rn) - h0;
  float hz = rockTriplanar(p + vec3(0.0, 0.0, eps), rn) - h0;
  vec3 gradWorld = vec3(hx, hy, hz) * 1.4;
  vec3 gradView = (viewMatrix * vec4(gradWorld, 0.0)).xyz;
  vec3 perturbed = normal - gradView;
  float perturbedLen = length(perturbed);
  normal = perturbedLen > 1e-5 ? perturbed / perturbedLen : normal;
}
`;

// The sway amount is a uniform, so every plant kind shares one program.
const plantMaterial = (sway: number, leafDetail = true) =>
  makeUnderwater(
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.65 }),
    {
      caustics: true,
      vertexHead: leafDetail ? LEAF_VERT_HEAD : 'uniform float uSway;',
      vertexDeform: leafDetail ? LEAF_VERT : SWAY,
      fragmentHead: leafDetail ? LEAF_FRAG_HEAD : undefined,
      fragmentColor: leafDetail ? LEAF_FRAG_COLOR : undefined,
      uniforms: { uSway: { value: sway } },
    }
  );

const PlantClumpView = ({
  base,
  offsetX,
  offsetZ,
  index,
}: {
  base: PlantClump;
  offsetX: number;
  offsetZ: number;
  index: number;
}) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const points = useMemo(
    () => scatter({ ...base, x: base.x + offsetX, z: base.z + offsetZ }, 500 + index),
    [base, offsetX, offsetZ, index]
  );
  const geometry = useMemo(() => PLANT_GEOMETRY[base.kind](), [base.kind]);
  useDispose(geometry);
  const material = useMemo(
    () => plantMaterial(base.kind === 'ribbon' ? 0.09 : base.kind === 'sword' ? 0.03 : 0.12),
    [base.kind]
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
        base.kind === 'sword' ? (i / points.length) * Math.PI * 2 + p.r * 0.2 : p.r,
        0
      );
      if (base.kind === 'ribbon') dummy.rotateX((p.r - Math.PI) * 0.04);
      const h = base.height * p.s * growth;
      const widthScale = base.kind === 'carpet' ? base.height : 1;
      dummy.scale.set(widthScale, h, base.kind === 'carpet' ? base.height : h);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
  }, [points, base, growth]);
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
      tentacleMaterial: plantMaterial(0.18, false),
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
  // Select only the offset slices so unrelated customization updates never rebuild geometries.
  const rockOffsets = useAquarium((state) => state.customization.rockOffsets);
  const plantOffsets = useAquarium((state) => state.customization.plantOffsets);
  const woodOffset = useAquarium((state) => state.customization.woodOffset);
  const editMode = useAquarium((state) => state.editMode);
  const selectedItem = useAquarium((state) => state.selectedItem);
  const setSelectedItem = useAquarium((state) => state.setSelectedItem);
  const [dragging, setDragging] = useState(false);

  const rocks = useMemo(
    () =>
      resolvedRocks({
        version: 1,
        fishCounts: { clownfish: 0, tang: 0, angelfish: 0 },
        rockOffsets,
        plantOffsets: [],
        woodOffset: [0, 0],
      }),
    [rockOffsets]
  );

  // Build driftwood tube geometries once and translate them via the group offset.
  const woodGeometries = useMemo(() => {
    const v = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
    return DRIFTWOOD_PATHS.map((path) =>
      taperedTube(
        new THREE.CatmullRomCurve3(path.points.map(v)),
        path.segments,
        path.radial,
        path.radiusStart,
        path.radiusEnd
      )
    );
  }, []);
  useDispose(woodGeometries);

  const [woodDx, woodDz] = woodOffset;
  const woodAnchor = DRIFTWOOD_PATHS[0]!.points[0]!;
  const woodDy =
    woodDx === 0 && woodDz === 0
      ? 0
      : substrateHeight(woodAnchor[0] + woodDx, woodAnchor[2] + woodDz) -
        substrateHeight(woodAnchor[0], woodAnchor[2]);

  const assets = useMemo(() => {
    const sand = makeUnderwater(
      new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 1, color: '#e6d6bc' }),
      { caustics: true }
    );
    const stone = makeUnderwater(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
      {
        caustics: true,
        vertexHead: ROCK_VERT_HEAD,
        vertexDeform: ROCK_VERT,
        fragmentHead: ROCK_FRAG_HEAD,
        fragmentColor: ROCK_FRAG_COLOR,
        fragmentNormal: ROCK_FRAG_NORMAL,
      }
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
      rocks: ROCKS.map((r) => buildRock(r.seed)),
      sand,
      stone,
      woodMaterial: wood,
    };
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
      <group position={[woodDx, woodDy, woodDz]}>
        {woodGeometries.map((geo, i) => (
          <mesh
            key={i}
            geometry={geo}
            material={assets.woodMaterial}
            onPointerDown={(e) => startDrag('wood', e)}
          />
        ))}
      </group>
      {PLANTS.map((clump, i) => {
        const [ox, oz] = plantOffsets[i] ?? [0, 0];
        return <PlantClumpView key={i} base={clump} offsetX={ox} offsetZ={oz} index={i} />;
      })}
      <RiverPebbles rocks={rocks} />
      <Anemone />
      {editMode && (
        <>
          {PLANTS.slice(0, -1).map((clump, i) => {
            const [ox, oz] = plantOffsets[i] ?? [0, 0];
            const px = clump.x + ox;
            const pz = clump.z + oz;
            return (
              <mesh
                key={`handle-plant-${i}`}
                position={[px, substrateHeight(px, pz) + 0.04, pz]}
                onPointerDown={(e) => startDrag(`plant:${i}`, e)}
              >
                <sphereGeometry args={[0.024, 12, 10]} />
                <meshBasicMaterial
                  color={selectedItem === `plant:${i}` ? '#e3a35c' : '#7fae4f'}
                  transparent
                  opacity={0.75}
                />
              </mesh>
            );
          })}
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
