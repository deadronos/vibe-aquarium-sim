import * as THREE from 'three';
import { TANK, TANK_ORIGIN } from '../../config/scene';
import { waterUniforms } from './underwater';

const surfaceVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const surfaceFragment = /* glsl */ `
uniform float uTime;
uniform float uTankLight;
uniform float uMoonLight;
uniform vec3 uWaterColor;
uniform vec3 uLedCenter;
uniform vec2 uLedHalfSize;
uniform samplerCube uRoomReflection;
uniform float uRoomReflectionStrength;
varying vec3 vWorld;

float ripple(vec2 p, float t) {
  float a = sin(p.x * 31.0 + t * 1.7 + sin(p.y * 23.0 - t));
  float b = sin(p.y * 37.0 - t * 1.3 + sin(p.x * 19.0 + t * 0.7));
  float c = sin((p.x + p.y) * 53.0 + t * 2.3);
  return (a + b) * 0.35 + c * 0.15;
}

/** Crisp rectangular area highlight of the overhead LED bar reflected in the water ripples. */
float ledReflection(vec3 origin, vec3 refl) {
  if (refl.y <= 0.02) return 0.0;
  float t = (uLedCenter.y - origin.y) / refl.y;
  if (t <= 0.0) return 0.0;
  vec3 hit = origin + refl * t;
  vec2 d = abs(hit.xz - uLedCenter.xz) - uLedHalfSize;
  float dist = max(d.x, d.y);
  float core = 1.0 - smoothstep(-0.004, 0.016, dist);
  float halo = 1.0 - smoothstep(0.0, 0.085, max(dist, 0.0));
  return core * 0.95 + halo * 0.22;
}

void main() {
  float r = ripple(vWorld.xz, uTime);
  float r2 = ripple(vWorld.xz * 1.7 + vec2(3.1, -1.9), uTime * 1.15);
  float glint = smoothstep(0.45, 0.9, r);
  vec3 lit = vec3(0.85, 0.97, 1.0) * uTankLight + vec3(0.15, 0.3, 0.75) * uMoonLight * 0.35;
  vec3 normal = normalize(vec3((r * 0.045 + r2 * 0.018), gl_FrontFacing ? 1.0 : -1.0, -(r * 0.035 - r2 * 0.016)));
  vec3 reflected = reflect(normalize(vWorld - cameraPosition), normal);
  vec3 color;
  float alpha;
  if (gl_FrontFacing) {
    // Seen from above: soft sheen plus a crisp LED bar highlight broken up by ripples.
    float led = ledReflection(vWorld, reflected);
    vec3 ledColor = vec3(0.94, 0.98, 1.0) * uTankLight + vec3(0.32, 0.48, 1.0) * uMoonLight * 0.45;
    color = uWaterColor * 0.6 + lit * glint * 0.35 + ledColor * led * 1.35;
    alpha = clamp(0.22 + glint * 0.18 + led * 0.38, 0.0, 0.85);
  } else {
    // Seen from below: total internal reflection makes the underside a bright, wavering mirror.
    color = mix(uWaterColor * 1.4, vec3(0.75, 0.92, 0.95), 0.35) * (0.15 + 0.85 * uTankLight) + lit * glint * 0.9;
    alpha = 0.72 + glint * 0.2;
  }
  if (uRoomReflectionStrength > 0.001) {
    vec3 room = textureCube(uRoomReflection, reflected).rgb;
    color = mix(color, room, uRoomReflectionStrength * (gl_FrontFacing ? 0.22 : 0.08));
  }
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

export const createWaterSurfaceMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: {
      uTime: waterUniforms.uTime,
      uTankLight: waterUniforms.uTankLight,
      uMoonLight: waterUniforms.uMoonLight,
      uWaterColor: waterUniforms.uWaterColor,
      uLedCenter: {
        value: new THREE.Vector3(
          TANK_ORIGIN[0],
          TANK_ORIGIN[1] + TANK.height + 0.122,
          TANK_ORIGIN[2]
        ),
      },
      uLedHalfSize: { value: new THREE.Vector2((TANK.width - 0.12) / 2, 0.04) },
      uRoomReflection: waterUniforms.uRoomReflection,
      uRoomReflectionStrength: waterUniforms.uRoomReflectionStrength,
    },
    vertexShader: surfaceVertex,
    fragmentShader: surfaceFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
