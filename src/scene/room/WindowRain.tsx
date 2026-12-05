import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ROOM, WINDOW } from '../../config/scene';
import { createRandom } from '../../sim/random';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { daylight } from '../daylight';
import { useDispose } from '../dispose';

const WALL = 0.14;
const HALF_W = ROOM.width / 2;
const DROP_STREAKS = 110;

const RAIN_GLASS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Procedural running rain droplets & trails on the windowpane. */
const RAIN_GLASS_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uSkyColor;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float rainLayer(vec2 uv, float t, vec2 grid) {
    vec2 gv = fract(uv * grid) - 0.5;
    vec2 id = floor(uv * grid);
    float n = hash21(id);
    float speed = 0.35 + n * 0.55;
    float y = fract(t * speed + n);
    // Bead falls with a slight lateral wiggle.
    float dropY = 0.45 - y * 0.9;
    float dropX = (n - 0.5) * 0.55 + sin(y * 12.0 + n * 20.0) * 0.06;
    vec2 d = (gv - vec2(dropX, dropY)) * vec2(1.0, grid.x / grid.y);
    float bead = smoothstep(0.11, 0.02, length(d));
    // Thin glistening trail above the bead.
    float trailMask = smoothstep(dropY, dropY + 0.38, gv.y) * smoothstep(dropY + 0.44, dropY + 0.1, gv.y);
    float trailX = smoothstep(0.055, 0.01, abs(gv.x - dropX));
    float trail = trailMask * trailX * 0.38;
    return clamp(bead + trail, 0.0, 1.0);
  }

  void main() {
    if (uIntensity <= 0.005) discard;
    float a = rainLayer(vUv, uTime, vec2(14.0, 5.5));
    float b = rainLayer(vUv + vec2(0.37, 0.19), uTime * 0.78, vec2(22.0, 8.0)) * 0.65;
    float droplets = clamp(a + b, 0.0, 1.0);
    // Subtle condensation haze near the edges of the pane.
    vec2 edge = abs(vUv - 0.5) * 2.0;
    float mist = smoothstep(0.55, 1.0, max(edge.x, edge.y)) * 0.09;
    float alpha = (droplets * 0.46 + mist) * uIntensity;
    vec3 highlight = mix(vec3(0.75, 0.84, 0.94), uSkyColor * 1.35 + 0.25, 0.55);
    gl_FragColor = vec4(highlight, alpha);
    #include <colorspace_fragment>
  }
`;

const RAIN_STREAK_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 aOffset;
  attribute float aSpeed;
  varying float vFade;

  void main() {
    float fall = mod(aOffset.y - uTime * aSpeed, 3.2) - 1.6;
    vec3 pos = position;
    // Slight diagonal wind slant.
    pos.z += pos.y * 0.16;
    pos.x += aOffset.x;
    pos.y += fall;
    pos.z += aOffset.z;
    vFade = smoothstep(-1.6, -1.1, fall) * smoothstep(1.6, 1.1, fall);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const RAIN_STREAK_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uSkyColor;
  varying float vFade;

  void main() {
    float alpha = vFade * uIntensity * 0.28;
    if (alpha <= 0.005) discard;
    vec3 col = mix(vec3(0.65, 0.75, 0.86), uSkyColor + 0.2, 0.5);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * Raindrops running down the window glass plus soft falling rain streaks outside.
 * Smoothly fades in/out with `weather === 'rain'` and keeps zero allocations per frame.
 */
export const WindowRain = () => {
  const quality = useAquarium((state) => state.quality);
  const intensity = useRef(0);
  const rainTime = useRef(0);
  const skyScratch = useMemo(() => new THREE.Color(), []);

  const assets = useMemo(() => {
    const glassMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uSkyColor: { value: new THREE.Color('#9cb4c9') },
      },
      vertexShader: RAIN_GLASS_VERT,
      fragmentShader: RAIN_GLASS_FRAG,
      transparent: true,
      depthWrite: false,
    });

    const baseStreak = new THREE.PlaneGeometry(0.004, 0.16);
    const streakGeometry = new THREE.InstancedBufferGeometry();
    streakGeometry.index = baseStreak.index;
    streakGeometry.attributes.position = baseStreak.attributes.position;
    streakGeometry.instanceCount = DROP_STREAKS;

    const offsets = new Float32Array(DROP_STREAKS * 3);
    const speeds = new Float32Array(DROP_STREAKS);
    const random = createRandom(913);
    for (let i = 0; i < DROP_STREAKS; i++) {
      offsets[i * 3] = random.range(-1.4, -0.25);
      offsets[i * 3 + 1] = random.range(-1.6, 1.6);
      offsets[i * 3 + 2] = random.range(-WINDOW.width * 0.75, WINDOW.width * 0.75);
      speeds[i] = random.range(2.6, 4.2);
    }
    streakGeometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    streakGeometry.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
    baseStreak.dispose();

    const streakMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uSkyColor: { value: new THREE.Color('#9cb4c9') },
      },
      vertexShader: RAIN_STREAK_VERT,
      fragmentShader: RAIN_STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    return { glassMaterial, streakGeometry, streakMaterial };
  }, []);
  useDispose(assets);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const target = useAquarium.getState().weather === 'rain' ? 1 : 0;
    intensity.current += (target - intensity.current) * (1 - Math.exp(-dt * 2.5));
    if (intensity.current < 0.002 && target === 0) intensity.current = 0;

    if (!prefersReducedMotion() && intensity.current > 0) {
      rainTime.current += dt;
    }

    skyScratch.copy(daylight.skyHorizon).lerp(daylight.skyTop, 0.35);
    assets.glassMaterial.uniforms.uTime!.value = rainTime.current;
    assets.glassMaterial.uniforms.uIntensity!.value = intensity.current;
    (assets.glassMaterial.uniforms.uSkyColor!.value as THREE.Color).copy(skyScratch);

    assets.streakMaterial.uniforms.uTime!.value = rainTime.current;
    assets.streakMaterial.uniforms.uIntensity!.value = intensity.current;
    (assets.streakMaterial.uniforms.uSkyColor!.value as THREE.Color).copy(skyScratch);
  });

  const lx = -HALF_W - WALL / 2;

  return (
    <group position={[lx, WINDOW.centerY, WINDOW.centerZ]}>
      <mesh
        position={[0.006, 0, 0]}
        rotation-y={Math.PI / 2}
        material={assets.glassMaterial}
        renderOrder={4}
      >
        <planeGeometry args={[WINDOW.width, WINDOW.height]} />
      </mesh>
      {quality !== 'low' && (
        <mesh
          geometry={assets.streakGeometry}
          material={assets.streakMaterial}
          frustumCulled={false}
          renderOrder={3}
        />
      )}
    </group>
  );
};
