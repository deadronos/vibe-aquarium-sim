import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { SWIM_BOUNDS, TANK_ORIGIN } from '../../config/scene';
import { createCat, stepCat } from '../../sim/cat';
import { createRandom } from '../../sim/random';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { useDispose } from '../dispose';
import { simulation } from '../fish/simulation';
import { softShadowTexture } from '../textures';

const CAT_URL = `${import.meta.env.BASE_URL}cat.glb`;
const DEG = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const scratchEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const scratchQuat = new THREE.Quaternion();

const BONE_NAMES = [
  'Pelvis',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'Tail1',
  'Tail2',
  'Tail3',
  'Tail4',
  'FrontUpper.L',
  'FrontLower.L',
  'FrontPaw.L',
  'FrontUpper.R',
  'FrontLower.R',
  'FrontPaw.R',
  'BackUpper.L',
  'BackLower.L',
  'BackFoot.L',
  'BackUpper.R',
  'BackLower.R',
  'BackFoot.R',
] as const;

type BoneName = (typeof BONE_NAMES)[number];

interface BoneEntry {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
}

type BoneRig = Partial<Record<BoneName, BoneEntry>>;

const applyBone = (entry: BoneEntry | undefined, rxDeg: number, ryDeg = 0, rzDeg = 0) => {
  if (!entry) return;
  scratchEuler.set(rxDeg * DEG, ryDeg * DEG, rzDeg * DEG, 'XYZ');
  scratchQuat.setFromEuler(scratchEuler);
  entry.bone.quaternion.copy(entry.rest).multiply(scratchQuat);
};

const wrapAngle = (angle: number) => {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

/** Keeps the room usable if the optional cat GLB ever fails to load. */
class CatErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const RiggedCat = () => {
  const showCat = useAquarium((state) => state.showCat);
  const quality = useAquarium((state) => state.quality);
  const gltf = useGLTF(CAT_URL);

  const root = useRef<THREE.Group>(null);
  const modelRoot = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const rng = useMemo(() => createRandom(881), []);
  const catRef = useRef(createCat(rng));
  // Smoothly damped head gaze angles (degrees) toward whichever fish the cat is watching.
  const gazeRef = useRef({ yaw: 0, pitch: 34 });

  const { rig, mesh } = useMemo(() => {
    const bonesByKey = new Map<string, THREE.Bone>();
    let skinned: THREE.SkinnedMesh | null = null;
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinned = obj as THREE.SkinnedMesh;
      }
      if ((obj as THREE.Bone).isBone) {
        bonesByKey.set(obj.name, obj as THREE.Bone);
        bonesByKey.set(obj.name.replaceAll('.', ''), obj as THREE.Bone);
      }
    });

    const collected: BoneRig = {};
    for (const name of BONE_NAMES) {
      const bone = bonesByKey.get(name) ?? bonesByKey.get(name.replaceAll('.', ''));
      if (bone) {
        collected[name] = { bone, rest: bone.quaternion.clone() };
      }
    }

    if (skinned) {
      const s = skinned as THREE.SkinnedMesh;
      // Skinned meshes move far beyond their bind-pose sphere during walk/sit/nap cycles.
      s.frustumCulled = false;
      s.receiveShadow = true;
      const mats = Array.isArray(s.material) ? s.material : [s.material];
      for (const m of mats) {
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = m as THREE.MeshStandardMaterial;
          std.roughness = Math.max(std.roughness, 0.88);
          std.envMapIntensity = 0.5;
        }
      }
    }

    return { rig: collected, mesh: skinned as THREE.SkinnedMesh | null };
  }, [gltf]);

  const shadowMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#1e1812',
        alphaMap: softShadowTexture(),
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        toneMapped: false,
      }),
    []
  );
  useDispose(shadowMaterial);

  useFrame((_, delta) => {
    const group = root.current;
    if (!group) return;
    if (!showCat) {
      group.visible = false;
      return;
    }

    const cat = catRef.current;
    const reduced = prefersReducedMotion();
    const dt = reduced ? 0 : Math.min(delta, 0.1);
    if (!reduced) {
      stepCat(cat, dt, rng);
    }

    group.visible = true;
    group.position.set(cat.x, 0, cat.z);
    group.rotation.y = cat.yaw;

    const sit = cat.sitBlend;
    const rest = cat.restBlend;
    const walk = Math.max(0, 1 - sit - rest);
    const phase = cat.walkPhase;
    const tailWave = cat.tailPhase;
    const breath = Math.sin(cat.breathPhase) * rest;

    // Ground each pose flush on y = 0 (offsets verified against the Blender rig).
    if (modelRoot.current) {
      modelRoot.current.position.y =
        -sit * 0.1037 - rest * 0.1083 + Math.abs(Math.sin(phase)) * 0.004 * walk;
    }

    if (mesh) {
      mesh.castShadow = quality !== 'low';
    }

    // Contact shadow tracks the cat's stance (longer while walking, compact seated, wider curled).
    if (shadowRef.current) {
      shadowRef.current.scale.set(
        0.24 + sit * 0.04 + rest * 0.12,
        0.44 - sit * 0.1 + rest * 0.04,
        1
      );
      shadowMaterial.opacity = 0.32 + sit * 0.08 + rest * 0.1;
    }

    // Track a live fish inside the aquarium while sitting & watching.
    const gaze = gazeRef.current;
    let targetYawDeg = 0;
    let targetPitchDeg = 34;
    if (cat.mode === 'watching') {
      const school = simulation.school;
      if (school.count > 0) {
        const fishIdx = Math.min(school.count - 1, Math.floor(cat.targetFishSlot * school.count));
        const o = fishIdx * 3;
        const fx = TANK_ORIGIN[0] + school.pos[o]!;
        const fy = TANK_ORIGIN[1] + school.pos[o + 1]!;
        const fz = TANK_ORIGIN[2] + school.pos[o + 2]!;
        const dx = fx - cat.x;
        const dz = fz - cat.z;
        const dy = fy - 0.25;
        targetYawDeg = clamp(wrapAngle(Math.atan2(dx, dz) - cat.yaw) * RAD_TO_DEG, -38, 38);
        targetPitchDeg = clamp(Math.atan2(dy, Math.hypot(dx, dz)) * RAD_TO_DEG, 22, 46);
      }
    }
    const dampLambda = dt > 0 ? 1 - Math.exp(-3.4 * dt) : 1;
    gaze.yaw += (targetYawDeg - gaze.yaw) * dampLambda;
    gaze.pitch += (targetPitchDeg - gaze.pitch) * dampLambda;

    // In Blender/glTF bone-local coords: negative rx pitches the nose UP; negative rz turns LEFT.
    // Seated spine + rest head already pitch up ~39°, so (39 - targetPitchDeg) aims directly at fish.
    const sitHeadDelta = 39 - gaze.pitch;
    const sitYawRz = -gaze.yaw;

    // Diagonal quadruped walk cycle faded smoothly into seated watching or curled-up napping.
    const fl = Math.sin(phase) * walk;
    const fr = -fl;
    const bl = -fl;
    const br = fl;

    const flBend = Math.max(0, Math.cos(phase)) * walk;
    const frBend = Math.max(0, -Math.cos(phase)) * walk;
    const blBend = Math.max(0, -Math.cos(phase)) * walk;
    const brBend = Math.max(0, Math.cos(phase)) * walk;

    // Spine, neck, and head
    applyBone(rig.Pelvis, -36 * sit + Math.sin(phase * 2) * 1.2 * walk, 0, -6 * rest);
    applyBone(
      rig.Spine,
      -4 * sit + Math.sin(phase) * 1.4 * walk + breath * 1.6,
      Math.cos(phase) * 1.8 * walk,
      14 * rest
    );
    applyBone(rig.Chest, 10 * sit + breath * 1.8, 0, 16 * rest);
    applyBone(
      rig.Neck,
      sitHeadDelta * 0.42 * sit + 12 * rest,
      0,
      sitYawRz * 0.42 * sit + 14 * rest
    );
    applyBone(
      rig.Head,
      sitHeadDelta * 0.58 * sit + 10 * rest,
      0,
      sitYawRz * 0.58 * sit + 14 * rest
    );

    // Front legs: walk swing, planted straight while sitting, stretched forward cozy when resting.
    applyBone(rig['FrontUpper.L'], 30 * sit - 68 * rest + fl * 24);
    applyBone(rig['FrontLower.L'], -flBend * 22 - 14 * rest);
    applyBone(rig['FrontPaw.L'], flBend * 12 + 82 * rest);

    applyBone(rig['FrontUpper.R'], 30 * sit - 68 * rest + fr * 24);
    applyBone(rig['FrontLower.R'], -frBend * 22 - 14 * rest);
    applyBone(rig['FrontPaw.R'], frBend * 12 + 82 * rest);

    // Back legs: walk swing, tucked neatly while sitting or curled flat while resting.
    applyBone(rig['BackUpper.L'], -48 * sit - 76 * rest + bl * 22, 0, 10 * rest);
    applyBone(rig['BackLower.L'], 86 * sit + 132 * rest + blBend * 20);
    applyBone(rig['BackFoot.L'], -40 * sit - 56 * rest - blBend * 10);

    applyBone(rig['BackUpper.R'], -48 * sit - 76 * rest + br * 22, 0, -10 * rest);
    applyBone(rig['BackLower.R'], 86 * sit + 132 * rest + brBend * 20);
    applyBone(rig['BackFoot.R'], -40 * sit - 56 * rest - brBend * 10);

    // Tail: sways upright when walking, curves beside the haunches sitting, wraps softly when napping.
    const sway = Math.sin(tailWave);
    const swayLag = Math.sin(tailWave - 0.85);
    const swayTip = Math.sin(tailWave - 1.7);
    const swayAmp = walk * 1.0 + sit * 0.65 + rest * 0.25;
    applyBone(
      rig.Tail1,
      14 * walk + 55 * sit + 10 * rest,
      0,
      sway * 8 * swayAmp + 18 * sit - 48 * rest
    );
    applyBone(
      rig.Tail2,
      10 * walk + 30 * sit + 4 * rest,
      0,
      swayLag * 11 * swayAmp + 22 * sit - 34 * rest
    );
    applyBone(
      rig.Tail3,
      8 * walk + 20 * sit + 2 * rest,
      0,
      swayTip * 14 * swayAmp + 16 * sit - 24 * rest
    );
    applyBone(rig.Tail4, 4 * walk + 10 * sit, 0, swayTip * 10 * swayAmp - 14 * rest);

    if (cat.startleEvent) {
      const clampedX = Math.max(SWIM_BOUNDS.minX * 0.7, Math.min(SWIM_BOUNDS.maxX * 0.7, cat.x));
      simulation.school.startle(clampedX, 0.22, SWIM_BOUNDS.maxZ + 0.05);
    }
  });

  if (!showCat) return null;

  return (
    <group ref={root}>
      <group ref={modelRoot}>
        <primitive object={gltf.scene} />
      </group>
      <mesh
        ref={shadowRef}
        rotation-x={-Math.PI / 2}
        position={[0, 0.008, 0]}
        material={shadowMaterial}
        renderOrder={1}
      >
        <planeGeometry />
      </mesh>
    </group>
  );
};

/**
 * Cozy Bengal cat (CC0 1.0, rigged and optimized in Blender) that stays in the living room,
 * alternating between curled-up naps on the rug or beside the walls and walking over to watch
 * individual fish swimming in the aquarium.
 */
export const RoomCat = () => (
  <CatErrorBoundary>
    <Suspense fallback={null}>
      <RiggedCat />
    </Suspense>
  </CatErrorBoundary>
);
