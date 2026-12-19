import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { PALETTE, ROOM, WINDOW } from '../../config/scene';
import { skyMoodAt } from '../../sim/timeOfDay';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { daylight } from '../daylight';
import { fabricTexture, plasterTexture, treelineTexture, woodFloorTexture } from '../textures';
import { useDispose } from '../dispose';
import { WindowRain } from './WindowRain';

const WALL = 0.14;
const HALF_W = ROOM.width / 2;
const HALF_D = ROOM.depth / 2;

const skyUniforms = {
  uTop: { value: daylight.skyTop },
  uHorizon: { value: daylight.skyHorizon },
  uSunColor: { value: daylight.sunColor },
  uTime: { value: 0 },
  uCloudCover: { value: 0.32 },
  uStarVisibility: { value: 0 },
  uSunGlow: { value: 1 },
  uMoonGlow: { value: 0 },
  uSkyBodyPos: { value: new THREE.Vector2(0.5, 0.7) },
  uRain: { value: 0 },
};

const SKY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uCloudCover;
  uniform float uStarVisibility;
  uniform float uSunGlow;
  uniform float uMoonGlow;
  uniform vec2 uSkyBodyPos;
  uniform float uRain;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(11.3, 7.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 col = mix(uHorizon, uTop, smoothstep(0.12, 0.95, vUv.y)) * 1.2;

    // Aspect-corrected coordinate for round sun/moon/stars on the 30×16 sky plane.
    vec2 aspect = vec2(1.875, 1.0);
    vec2 dBody = (vUv - uSkyBodyPos) * aspect;
    float dist = length(dBody);

    // Twinkling stars above the horizon at night.
    if (uStarVisibility > 0.01) {
      vec2 starGrid = vUv * vec2(170.0, 96.0);
      vec2 cell = floor(starGrid);
      vec2 gv = fract(starGrid) - 0.5;
      float rnd = hash21(cell);
      if (rnd > 0.925) {
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.2 + rnd * 2.0) + rnd * 50.0);
        float star = smoothstep(0.22, 0.02, length(gv)) * twinkle;
        float horizonMask = smoothstep(0.26, 0.44, vUv.y);
        col += vec3(0.84, 0.9, 1.0) * star * horizonMask * uStarVisibility * 1.35;
      }
    }

    // Sun disc and atmospheric corona glow.
    if (uSunGlow > 0.01) {
      float corona = exp(-dist * 5.2) * 0.68;
      float disc = smoothstep(0.055, 0.032, dist) * 1.5;
      col += uSunColor * (corona + disc) * uSunGlow;
    }

    // Soft moon disc and cool halo at night.
    if (uMoonGlow > 0.01) {
      float halo = exp(-dist * 8.0) * 0.42;
      float disc = smoothstep(0.038, 0.024, dist);
      // Slight crescent shadow.
      float shade = smoothstep(0.016, 0.036, length(dBody - vec2(0.016, 0.01)));
      col += vec3(0.78, 0.86, 1.0) * (halo + disc * shade * 1.25) * uMoonGlow;
    }

    // Soft drifting procedural clouds (scaled so clear puffs fit cleanly inside the window).
    vec2 cloudUv = vUv * vec2(9.0, 5.5) + vec2(uTime * 0.03, 0.0);
    float n = fbm(cloudUv);
    float threshold = mix(0.6, 0.28, uCloudCover);
    float clouds = smoothstep(threshold, threshold + 0.24, n);
    clouds *= smoothstep(0.24, 0.42, vUv.y);
    vec3 cloudDay = mix(vec3(0.96, 0.97, 0.99), uSunColor * 1.08, 0.28);
    vec3 cloudNight = vec3(0.19, 0.25, 0.36);
    vec3 cloudRain = mix(vec3(0.28, 0.33, 0.39), uHorizon * 1.15, 0.5);
    float brightness = clamp(length(uHorizon) * 0.68, 0.0, 1.0);
    vec3 cloudColor = mix(cloudNight, cloudDay, brightness);
    cloudColor = mix(cloudColor, cloudRain, uRain * 0.78);
    // Warm sunlit rim around clouds near the sun/moon.
    float rim = exp(-dist * 3.8) * (uSunGlow * 0.5 + uMoonGlow * 0.2);
    cloudColor += uSunColor * rim * 0.55;
    col = mix(col, cloudColor, clouds * mix(0.7, 0.88, uRain));

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const TREE_TINT = new THREE.Color(0.55, 0.75, 0.5);

const repeated = (texture: THREE.Texture, x: number, y: number) => {
  const copy = texture.clone();
  copy.repeat.set(x, y);
  copy.needsUpdate = true;
  return copy;
};

/** A wall slab with optional rectangular openings, built from boxes so it casts proper shadows. */
const Slab = ({
  size,
  position,
  material,
}: {
  size: [number, number, number];
  position: [number, number, number];
  material: THREE.Material;
}) => (
  <mesh position={position} material={material} castShadow receiveShadow>
    <boxGeometry args={size} />
  </mesh>
);

const Curtain = ({ z }: { z: number }) => {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.55, 2.35, 48, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sin(x * 38) * 0.022 + Math.sin(x * 13 + 1) * 0.01);
    }
    geo.computeVertexNormals();
    return geo;
  }, []);
  useDispose(geometry);
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#e9e1d3',
        map: repeated(fabricTexture(), 3, 12),
        roughness: 0.95,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.93,
      }),
    []
  );
  useDispose(material);
  return (
    <mesh
      geometry={geometry}
      material={material}
      position={[-HALF_W + 0.13, 1.2, z]}
      rotation-y={Math.PI / 2}
      castShadow
      receiveShadow
    />
  );
};

export const Room = () => {
  const materials = useMemo(() => {
    const plaster = plasterTexture();
    const floorMap = repeated(woodFloorTexture(), ROOM.width / 2, ROOM.depth / 2);
    return {
      floor: new THREE.MeshStandardMaterial({
        map: floorMap,
        roughness: 0.55,
        metalness: 0,
        color: '#d2b8a0',
      }),
      wall: new THREE.MeshStandardMaterial({
        map: repeated(plaster, 3, 2),
        color: PALETTE.wall,
        roughness: 0.95,
      }),
      accent: new THREE.MeshStandardMaterial({
        map: repeated(plaster, 3, 2),
        color: PALETTE.wallAccent,
        roughness: 0.95,
      }),
      ceiling: new THREE.MeshStandardMaterial({ color: PALETTE.ceiling, roughness: 1 }),
      trim: new THREE.MeshStandardMaterial({ color: PALETTE.trim, roughness: 0.6 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.02,
        transparent: true,
        opacity: 0.06,
        depthWrite: false,
      }),
      sky: new THREE.ShaderMaterial({
        uniforms: skyUniforms,
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        depthWrite: false,
      }),
      trees: new THREE.MeshBasicMaterial({
        alphaMap: treelineTexture(),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    };
  }, []);
  useDispose(materials);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const weather = useAquarium.getState().weather;
    const mood = skyMoodAt(daylight.hour, weather);
    if (!prefersReducedMotion()) skyUniforms.uTime.value += dt;
    const rainTarget = weather === 'rain' ? 1 : 0;
    const ease = 1 - Math.exp(-dt * 2.5);
    skyUniforms.uRain.value += (rainTarget - skyUniforms.uRain.value) * ease;
    skyUniforms.uCloudCover.value += (mood.cloudCover - skyUniforms.uCloudCover.value) * ease;
    skyUniforms.uStarVisibility.value +=
      (mood.starVisibility - skyUniforms.uStarVisibility.value) * ease;
    skyUniforms.uSunGlow.value += (mood.sunGlow - skyUniforms.uSunGlow.value) * ease;
    skyUniforms.uMoonGlow.value += (mood.moonGlow - skyUniforms.uMoonGlow.value) * ease;
    skyUniforms.uSkyBodyPos.value.set(mood.skyBodyX, mood.skyBodyY);

    materials.trees.color
      .copy(daylight.skyHorizon)
      .lerp(daylight.skyTop, 0.5)
      .multiply(TREE_TINT)
      .multiplyScalar(0.8);
  });

  const winBottom = WINDOW.centerY - WINDOW.height / 2;
  const winTop = WINDOW.centerY + WINDOW.height / 2;
  const winFront = WINDOW.centerZ + WINDOW.width / 2;
  const winBack = WINDOW.centerZ - WINDOW.width / 2;
  const lx = -HALF_W - WALL / 2;

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} material={materials.floor} receiveShadow>
        <planeGeometry args={[ROOM.width, ROOM.depth]} />
      </mesh>
      <mesh
        rotation-x={Math.PI / 2}
        position-y={ROOM.height}
        material={materials.ceiling}
        receiveShadow
      >
        <planeGeometry args={[ROOM.width, ROOM.depth]} />
      </mesh>

      {/* Back wall (accent colour behind the tank), right wall, front wall. */}
      <Slab
        size={[ROOM.width + WALL * 2, ROOM.height, WALL]}
        position={[0, ROOM.height / 2, -HALF_D - WALL / 2]}
        material={materials.accent}
      />
      <Slab
        size={[WALL, ROOM.height, ROOM.depth]}
        position={[HALF_W + WALL / 2, ROOM.height / 2, 0]}
        material={materials.wall}
      />
      <Slab
        size={[ROOM.width + WALL * 2, ROOM.height, WALL]}
        position={[0, ROOM.height / 2, HALF_D + WALL / 2]}
        material={materials.wall}
      />

      {/* Left wall, built around the window opening. */}
      <Slab
        size={[WALL, ROOM.height, HALF_D + winBack]}
        position={[lx, ROOM.height / 2, (-HALF_D + winBack) / 2]}
        material={materials.wall}
      />
      <Slab
        size={[WALL, ROOM.height, HALF_D - winFront]}
        position={[lx, ROOM.height / 2, (HALF_D + winFront) / 2]}
        material={materials.wall}
      />
      <Slab
        size={[WALL, winBottom, WINDOW.width]}
        position={[lx, winBottom / 2, WINDOW.centerZ]}
        material={materials.wall}
      />
      <Slab
        size={[WALL, ROOM.height - winTop, WINDOW.width]}
        position={[lx, (ROOM.height + winTop) / 2, WINDOW.centerZ]}
        material={materials.wall}
      />

      {/* Window frame, mullions, sill and glass. */}
      <group position={[lx, WINDOW.centerY, WINDOW.centerZ]}>
        {[
          { s: [WALL + 0.02, 0.06, WINDOW.width + 0.06], p: [0, WINDOW.height / 2, 0] },
          { s: [WALL + 0.02, 0.06, WINDOW.width + 0.06], p: [0, -WINDOW.height / 2, 0] },
          { s: [WALL + 0.02, WINDOW.height, 0.06], p: [0, 0, WINDOW.width / 2] },
          { s: [WALL + 0.02, WINDOW.height, 0.06], p: [0, 0, -WINDOW.width / 2] },
          { s: [0.05, WINDOW.height, 0.04], p: [0, 0, 0] },
          { s: [0.05, 0.04, WINDOW.width], p: [0, 0.18, 0] },
          { s: [0.22, 0.035, WINDOW.width + 0.16], p: [0.08, -WINDOW.height / 2 - 0.03, 0] },
        ].map(({ s, p }, i) => (
          <mesh
            key={i}
            position={p as [number, number, number]}
            material={materials.trim}
            castShadow
            receiveShadow
          >
            <boxGeometry args={s as [number, number, number]} />
          </mesh>
        ))}
        <mesh rotation-y={Math.PI / 2} material={materials.glass}>
          <planeGeometry args={[WINDOW.width, WINDOW.height]} />
        </mesh>
      </group>

      {/* Outside: gradient sky and a soft tree line. */}
      <mesh
        position={[-HALF_W - 6, 2, WINDOW.centerZ]}
        rotation-y={Math.PI / 2}
        material={materials.sky}
      >
        <planeGeometry args={[30, 16]} />
      </mesh>
      <mesh
        position={[-HALF_W - 4, -0.55, WINDOW.centerZ]}
        rotation-y={Math.PI / 2}
        material={materials.trees}
      >
        <planeGeometry args={[14, 4.4]} />
      </mesh>

      <Curtain z={winFront + 0.3} />
      <Curtain z={winBack - 0.3} />
      <WindowRain />
      <mesh position={[-HALF_W + 0.1, winTop + 0.16, WINDOW.centerZ]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.012, 0.012, WINDOW.width + 1.4, 12]} />
        <meshStandardMaterial color={PALETTE.brass} metalness={0.8} roughness={0.35} />
      </mesh>

      {/* Baseboards. */}
      {[
        { s: [ROOM.width, 0.1, 0.02], p: [0, 0.05, -HALF_D + 0.01] },
        { s: [ROOM.width, 0.1, 0.02], p: [0, 0.05, HALF_D - 0.01] },
        { s: [0.02, 0.1, ROOM.depth], p: [-HALF_W + 0.01, 0.05, 0] },
        { s: [0.02, 0.1, ROOM.depth], p: [HALF_W - 0.01, 0.05, 0] },
      ].map(({ s, p }, i) => (
        <mesh
          key={i}
          position={p as [number, number, number]}
          material={materials.trim}
          receiveShadow
        >
          <boxGeometry args={s as [number, number, number]} />
        </mesh>
      ))}
    </group>
  );
};
