import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { SWIM_BOUNDS } from '../../config/scene';
import { createCat, stepCat } from '../../sim/cat';
import { createRandom } from '../../sim/random';
import { prefersReducedMotion } from '../../state/motion';
import { useAquarium } from '../../state/store';
import { useDispose } from '../dispose';
import { simulation } from '../fish/simulation';
import { softShadowTexture } from '../textures';

const CAT_URL = `${import.meta.env.BASE_URL}cat.glb`;
const DEG = Math.PI / 180;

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
      // Skinned meshes move far beyond their bind-pose sphere during walk/sit cycles.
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
    const walk = 1 - sit;
    const phase = cat.walkPhase;
    const tailWave = cat.tailPhase;

    // Ground the sitting paws flush on y = 0 (matches the Blender rig pose measurement).
    if (modelRoot.current) {
      modelRoot.current.position.y = -sit * 0.1037 + Math.abs(Math.sin(phase)) * 0.004 * walk;
    }

    if (mesh) {
      mesh.castShadow = quality !== 'low';
    }

    // Contact shadow follows the cat and tightens slightly when seated.
    if (shadowRef.current) {
      shadowRef.current.scale.set(0.24 + sit * 0.04, 0.44 - sit * 0.1, 1);
      shadowMaterial.opacity = 0.32 + sit * 0.08;
    }

    // Diagonal quadruped walk cycle faded smoothly into the seated tank-watching pose.
    const fl = Math.sin(phase) * walk;
    const fr = -fl;
    const bl = -fl;
    const br = fl;

    const flBend = Math.max(0, Math.cos(phase)) * walk;
    const frBend = Math.max(0, -Math.cos(phase)) * walk;
    const blBend = Math.max(0, -Math.cos(phase)) * walk;
    const brBend = Math.max(0, Math.cos(phase)) * walk;

    // Spine, neck, and head: slight bob when walking, upright curiosity watching the fish when sitting.
    applyBone(rig.Pelvis, -36 * sit + Math.sin(phase * 2) * 1.2 * walk);
    applyBone(rig.Spine, -4 * sit + Math.sin(phase) * 1.4 * walk, Math.cos(phase) * 1.8 * walk);
    applyBone(rig.Chest, 10 * sit);
    applyBone(rig.Neck, 16 * sit, Math.sin(tailWave * 0.35) * 6 * sit);
    applyBone(
      rig.Head,
      26 * sit + Math.sin(tailWave * 0.5) * 3 * sit,
      Math.sin(tailWave * 0.42) * 10 * sit
    );

    // Front legs stay attached to the chest and counter-rotate to plant flat while sitting.
    applyBone(rig['FrontUpper.L'], 30 * sit + fl * 24);
    applyBone(rig['FrontLower.L'], -flBend * 22);
    applyBone(rig['FrontPaw.L'], flBend * 12);

    applyBone(rig['FrontUpper.R'], 30 * sit + fr * 24);
    applyBone(rig['FrontLower.R'], -frBend * 22);
    applyBone(rig['FrontPaw.R'], frBend * 12);

    // Back legs tuck comfortably under the haunches while sitting.
    applyBone(rig['BackUpper.L'], -48 * sit + bl * 22);
    applyBone(rig['BackLower.L'], 86 * sit + blBend * 20);
    applyBone(rig['BackFoot.L'], -40 * sit - blBend * 10);

    applyBone(rig['BackUpper.R'], -48 * sit + br * 22);
    applyBone(rig['BackLower.R'], 86 * sit + brBend * 20);
    applyBone(rig['BackFoot.R'], -40 * sit - brBend * 10);

    // Tail sways fluidly behind the cat when walking and curls gently around the side when sitting.
    const sway = Math.sin(tailWave);
    const swayLag = Math.sin(tailWave - 0.85);
    const swayTip = Math.sin(tailWave - 1.7);
    applyBone(rig.Tail1, 14 * walk + 55 * sit, 0, sway * (8 + sit * 4) + 18 * sit);
    applyBone(rig.Tail2, 10 * walk + 30 * sit, 0, swayLag * (11 + sit * 6) + 22 * sit);
    applyBone(rig.Tail3, 8 * walk + 20 * sit, 0, swayTip * (14 + sit * 8) + 16 * sit);
    applyBone(rig.Tail4, 4 * walk + 10 * sit, 0, swayTip * (10 + sit * 6));

    if (cat.startleEvent) {
      const clampedX = Math.max(SWIM_BOUNDS.minX * 0.7, Math.min(SWIM_BOUNDS.maxX * 0.7, cat.x));
      simulation.school.startle(clampedX, 0.22, SWIM_BOUNDS.maxZ + 0.05);
    }
  });

  if (!showCat) return null;

  return (
    <group ref={root} visible={false}>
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
 * Cozy Bengal cat (CC0 1.0, rigged and optimized in Blender) that occasionally pads across the
 * floor, sits down in front of the cabinet to watch the fish (triggering a gentle fish startle),
 * and wanders away again.
 */
export const RoomCat = () => (
  <CatErrorBoundary>
    <Suspense fallback={null}>
      <RiggedCat />
    </Suspense>
  </CatErrorBoundary>
);
