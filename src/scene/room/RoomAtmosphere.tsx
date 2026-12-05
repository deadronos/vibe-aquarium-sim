import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BACK_WALL_Z, ROOM, TANK, TANK_ORIGIN, WINDOW } from '../../config/scene';
import { createRandom } from '../../sim/random';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { daylight } from '../daylight';
import { useDispose } from '../dispose';

const DUST_COUNT = 64;

const WALL_CAUSTICS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Soft animated aquatic light spill projected onto the accent wall behind & above the tank.
 * Strongest at dusk and night when the tank LED or moonlight illuminates the quiet room.
 */
const WALL_CAUSTICS_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform vec3 uColor;
  varying vec2 vUv;

  float causticWave(vec2 p, float t) {
    float a = sin(p.x * 9.0 + t * 0.9 + sin(p.y * 6.0 - t * 0.6));
    float b = cos(p.y * 11.0 - t * 0.8 + sin(p.x * 7.5 + t * 0.5));
    float c = sin((p.x + p.y) * 8.0 + t * 0.55);
    return pow(clamp((a * b + c * 0.4) * 0.5 + 0.5, 0.0, 1.0), 2.4);
  }

  void main() {
    if (uStrength <= 0.005) discard;
    vec2 centered = (vUv - vec2(0.5, 0.34)) * vec2(1.0, 1.15);
    float falloff = smoothstep(0.72, 0.05, length(centered));
    float bottomFade = smoothstep(0.0, 0.25, vUv.y);
    float ripples = causticWave(vUv * vec2(2.4, 1.6), uTime);
    float glow = (0.38 + ripples * 0.62) * falloff * bottomFade * uStrength;
    gl_FragColor = vec4(uColor * glow, glow);
    #include <colorspace_fragment>
  }
`;

const DUST_VERT = /* glsl */ `
  uniform float uTime;
  attribute float aPhase;
  attribute float aSize;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.22 + aPhase) * 0.08;
    p.y += cos(uTime * 0.17 + aPhase * 1.3) * 0.06;
    p.z += sin(uTime * 0.19 + aPhase * 0.7) * 0.07;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * (190.0 / max(-mv.z, 0.5));
    vAlpha = 0.55 + 0.45 * sin(uTime * 0.7 + aPhase * 3.1);
  }
`;

const DUST_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    if (uOpacity <= 0.005) discard;
    float d = length(gl_PointCoord - 0.5);
    float disc = smoothstep(0.5, 0.08, d);
    gl_FragColor = vec4(uColor, disc * vAlpha * uOpacity);
    #include <colorspace_fragment>
  }
`;

const DAY_CAUSTIC = new THREE.Color('#66cbb8');
const NIGHT_CAUSTIC = new THREE.Color('#3b6fc2');

/**
 * Room-scale atmosphere: subtle tank caustic spill on the wall behind the aquarium, and
 * sunlit dust motes drifting through the window beam during clear daytime hours.
 */
export const RoomAtmosphere = () => {
  const quality = useAquarium((state) => state.quality);
  const animTime = useRef(0);
  const dustOpacity = useRef(0);

  const assets = useMemo(() => {
    const causticMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0 },
        uColor: { value: new THREE.Color('#66cbb8') },
      },
      vertexShader: WALL_CAUSTICS_VERT,
      fragmentShader: WALL_CAUSTICS_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const positions = new Float32Array(DUST_COUNT * 3);
    const phases = new Float32Array(DUST_COUNT);
    const sizes = new Float32Array(DUST_COUNT);
    const random = createRandom(419);
    for (let i = 0; i < DUST_COUNT; i++) {
      // Positioned in the sunlit zone entering from the left window toward the centre of the room.
      positions[i * 3] = random.range(-ROOM.width / 2 + 0.3, 0.6);
      positions[i * 3 + 1] = random.range(0.55, WINDOW.centerY + 0.6);
      positions[i * 3 + 2] = random.range(WINDOW.centerZ - 0.9, WINDOW.centerZ + 0.9);
      phases[i] = random.range(0, Math.PI * 2);
      sizes[i] = random.range(0.012, 0.026);
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dustGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    dustGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const dustMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uColor: { value: new THREE.Color('#fff1d6') },
      },
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { causticMaterial, dustGeometry, dustMaterial };
  }, []);
  useDispose(assets);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    if (!prefersReducedMotion()) animTime.current += dt;

    // Tank glow on the back wall: richer when the room is dim, subtle during bright day.
    const roomDimness = 1 - Math.min(1, daylight.ambientIntensity * 1.25);
    const tankPower = daylight.tankLight * 0.24 + daylight.moonLight * 0.14;
    const strength = tankPower * (0.28 + roomDimness * 0.95);
    const color = assets.causticMaterial.uniforms.uColor!.value as THREE.Color;
    color.copy(NIGHT_CAUSTIC).lerp(DAY_CAUSTIC, daylight.tankLight);
    assets.causticMaterial.uniforms.uTime!.value = animTime.current;
    assets.causticMaterial.uniforms.uStrength!.value = strength;

    // Sunlit dust motes: only visible in clear weather when strong sun enters the window.
    const isClear = useAquarium.getState().weather === 'clear';
    const sunTarget = isClear ? Math.max(0, (daylight.sunIntensity - 0.9) / 2.4) * 0.22 : 0;
    dustOpacity.current += (sunTarget - dustOpacity.current) * (1 - Math.exp(-dt * 2));
    assets.dustMaterial.uniforms.uTime!.value = animTime.current;
    assets.dustMaterial.uniforms.uOpacity!.value = dustOpacity.current;
    (assets.dustMaterial.uniforms.uColor!.value as THREE.Color).copy(daylight.sunColor);
  });

  return (
    <group>
      <mesh
        position={[TANK_ORIGIN[0], TANK_ORIGIN[1] + TANK.height * 0.72, BACK_WALL_Z + 0.004]}
        material={assets.causticMaterial}
        renderOrder={2}
      >
        <planeGeometry args={[TANK.width * 1.9, TANK.height * 2.1]} />
      </mesh>
      {quality !== 'low' && (
        <points
          geometry={assets.dustGeometry}
          material={assets.dustMaterial}
          frustumCulled={false}
          renderOrder={3}
        />
      )}
    </group>
  );
};
