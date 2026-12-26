import React, { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { GroundContactShadows } from '../components/GroundContactShadows';
import { VIRTUAL_MATERIALS } from '../data/catalog';
import { getPlasterTextures } from '../utils/proceduralTextures';

const BENCH_URL = '/models/workshop_bench.glb';
const LAMP_URL = '/models/pendant_lamp.glb';
const JAR_URL = '/models/material_jar.glb';

for (const url of [BENCH_URL, LAMP_URL, JAR_URL]) {
  useGLTF.preload(url, false, false);
}

/** Top of the leather work mat; everything on the bench stands on this height */
export const MAT_TOP_Y = 0.008;

const JARS_PORTRAIT: [number, number, number][] = [
  [-0.82, 0, -0.34],
  [-0.66, 0, -0.66],
  [-0.38, 0, -0.84],
  [0.38, 0, -0.84],
  [0.66, 0, -0.66],
  [0.82, 0, -0.34],
];

const JARS_LANDSCAPE: [number, number, number][] = [
  [-1.62, 0, 0.12],
  [-1.36, 0, -0.3],
  [-1.08, 0, 0.16],
  [1.08, 0, 0.16],
  [1.36, 0, -0.3],
  [1.62, 0, 0.12],
];

/** Jars tuck in close behind the mat on phones so all six stay on screen */
export function getJarPositions(isPortrait: boolean): [number, number, number][] {
  return isPortrait ? JARS_PORTRAIT : JARS_LANDSCAPE;
}

function cloneWithMaterials(source: THREE.Object3D) {
  const root = source.clone(true);
  const materials: THREE.Material[] = [];
  const meshes = new Map<string, THREE.Mesh>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = (mesh.material as THREE.Material).clone();
    materials.push(mesh.material as THREE.Material);
    meshes.set(mesh.name, mesh);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  return { root, materials, meshes };
}

/**
 * Real transmission renders the whole scene again for every glass pass. A thin transparent
 * shell with sharp environment reflections reads the same at this size and is far cheaper.
 */
function makeThinGlass(mesh: THREE.Mesh | undefined, tint: string, opacity: number): void {
  if (!mesh) return;
  const glass = mesh.material as THREE.MeshPhysicalMaterial;
  glass.transmission = 0;
  glass.transparent = true;
  glass.opacity = opacity;
  glass.color.set(tint);
  glass.roughness = 0.06;
  glass.metalness = 0;
  glass.depthWrite = false;
  mesh.castShadow = false;
  mesh.renderOrder = 2;
}

interface MaterialJarModelProps {
  color: string;
  glow?: number;
}

export const MaterialJarModel: React.FC<MaterialJarModelProps> = ({ color, glow = 0.45 }) => {
  const { scene } = useGLTF(JAR_URL, false, false);
  const jar = useMemo(() => {
    const cloned = cloneWithMaterials(scene);
    makeThinGlass(cloned.meshes.get('JarGlass'), '#ffffff', 0.2);
    return cloned;
  }, [scene]);

  useEffect(() => () => jar.materials.forEach((m) => m.dispose()), [jar]);

  useEffect(() => {
    const core = jar.meshes.get('StardustCore')?.material as THREE.MeshStandardMaterial | undefined;
    if (!core) return;
    // Deepened so the jewel hue survives the lamp light
    core.color.set(color).offsetHSL(0, 0.1, -0.14);
    core.emissive.copy(core.color);
    core.emissiveIntensity = glow;
    core.roughness = 0.32;
  }, [jar, color, glow]);

  return <primitive object={jar.root} dispose={null} />;
};

const Bench: React.FC = () => {
  const { scene } = useGLTF(BENCH_URL, false, false);
  const bench = useMemo(() => cloneWithMaterials(scene), [scene]);
  useEffect(() => () => bench.materials.forEach((m) => m.dispose()), [bench]);
  return <primitive object={bench.root} dispose={null} />;
};

const PendantLamp: React.FC<{ position: [number, number, number]; scale: number }> = ({ position, scale }) => {
  const { scene } = useGLTF(LAMP_URL, false, false);
  const lamp = useMemo(() => {
    const cloned = cloneWithMaterials(scene);
    // The key SpotLight stands in for the bulb, so the shade must not block it
    cloned.meshes.forEach((mesh) => {
      mesh.castShadow = false;
    });
    makeThinGlass(cloned.meshes.get('BulbGlass'), '#ffe9c4', 0.35);
    const filament = cloned.meshes.get('LampBulb')?.material as THREE.MeshStandardMaterial | undefined;
    if (filament) {
      filament.emissive.set('#FFC46B');
      filament.emissiveIntensity = 7;
    }
    const interior = cloned.meshes.get('LampInterior')?.material as THREE.MeshStandardMaterial | undefined;
    if (interior) {
      interior.emissive.set('#FFC98A');
      interior.emissiveIntensity = 0.5;
    }
    return cloned;
  }, [scene]);
  useEffect(() => () => lamp.materials.forEach((m) => m.dispose()), [lamp]);
  return (
    <group position={position} scale={scale}>
      <primitive object={lamp.root} dispose={null} />
    </group>
  );
};

function tiled(source: THREE.Texture, repeatX: number, repeatY: number): THREE.Texture {
  const texture = source.clone();
  texture.repeat.set(repeatX, repeatY);
  texture.needsUpdate = true;
  return texture;
}

/** Limewashed back wall, two receding side walls and their oak framing */
const AtelierRoom: React.FC = () => {
  const { back, side } = useMemo(() => {
    const plaster = getPlasterTextures();
    const build = (rx: number, ry: number, tint: string) => {
      const map = tiled(plaster.map, rx, ry);
      return new THREE.MeshStandardMaterial({
        map,
        // Stands in for lamp light bounced around the room, so the corners never fall to black
        emissiveMap: map,
        emissive: '#ffd9b0',
        emissiveIntensity: 0.32,
        roughnessMap: tiled(plaster.roughnessMap, rx, ry),
        bumpMap: tiled(plaster.bumpMap, rx, ry),
        bumpScale: 1.6,
        color: tint,
        roughness: 1,
        envMapIntensity: 0.6,
      });
    };
    return { back: build(3, 3, '#ffffff'), side: build(2, 3, '#c9b8a8') };
  }, []);

  useEffect(
    () => () => {
      for (const material of [back, side]) {
        material.map?.dispose();
        material.roughnessMap?.dispose();
        material.bumpMap?.dispose();
        material.dispose();
      }
    },
    [back, side],
  );

  return (
    <group>
      <mesh position={[0, 1, -1.42]} material={back} receiveShadow>
        <planeGeometry args={[7, 6]} />
      </mesh>
      {[-1, 1].map((dir) => (
        <group key={dir}>
          <mesh position={[dir * 3.1, 1, 0.9]} rotation={[0, -dir * 1.42, 0]} material={side} receiveShadow>
            <planeGeometry args={[4.8, 6]} />
          </mesh>
          <mesh position={[dir * 2.78, 1, -1.36]} castShadow receiveShadow>
            <boxGeometry args={[0.16, 6, 0.12]} />
            <meshStandardMaterial color="#5B3B24" roughness={0.74} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 2.92, -1.35]} receiveShadow>
        <boxGeometry args={[5.6, 0.14, 0.12]} />
        <meshStandardMaterial color="#5B3B24" roughness={0.74} />
      </mesh>
      <mesh position={[0, -2, 1.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[9, 7]} />
        <meshStandardMaterial color="#2B1D13" roughness={0.85} />
      </mesh>
    </group>
  );
};

/** Procedural studio softboxes: no HDR download needed */
const StudioReflections: React.FC = () => (
  <Environment resolution={256} frames={1} environmentIntensity={0.55}>
    <color attach="background" args={['#1a120c']} />
    <Lightformer form="rect" intensity={5} color="#FFE1B0" position={[0, 4.2, 1]} rotation={[Math.PI / 2, 0, 0]} scale={[4, 3, 1]} />
    <Lightformer form="rect" intensity={3.2} color="#FFD2A0" position={[4, 1.6, 2]} rotation={[0, -Math.PI / 2, 0]} scale={[3.2, 3, 1]} />
    <Lightformer form="rect" intensity={2.2} color="#9DB8E0" position={[-4, 1.8, 0.6]} rotation={[0, Math.PI / 2, 0]} scale={[1.6, 3.2, 1]} />
    <Lightformer form="rect" intensity={1.1} color="#FFEAD2" position={[0, 1.4, 5]} rotation={[0, Math.PI, 0]} scale={[5, 2.4, 1]} />
  </Environment>
);

interface WorkshopEnvironment3DProps {
  /** Turntable under the firework while it is being inspected */
  showPedestal?: boolean;
  /** The workshop step supplies its own tappable jars */
  showJars?: boolean;
}

export const PEDESTAL_HEIGHT = 0.05;

export const WorkshopEnvironment3D: React.FC<WorkshopEnvironment3DProps> = ({
  showPedestal = false,
  showJars = true,
}) => {
  const isPortrait = useThree((s) => s.size.height > s.size.width);
  const jarPositions = getJarPositions(isPortrait);

  return (
    <group>
      <color attach="background" args={['#2A1F18']} />

      <hemisphereLight args={['#FFEAD2', '#3A2416', 0.55]} />
      <spotLight
        position={[0.55, 3.3, 1.35]}
        angle={0.72}
        penumbra={0.75}
        intensity={38}
        distance={9}
        decay={2}
        color="#FFE1B0"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
      />
      <directionalLight position={[-2.2, 1.85, 1.2]} intensity={0.5} color="#9DB8E0" />
      {/* Lamp glow pooling on the plaster above the shelf */}
      <pointLight position={[0, 2.1, -0.75]} intensity={3.4} distance={4.5} decay={2} color="#FFC98A" />

      <StudioReflections />
      <AtelierRoom />
      <Bench />
      <PendantLamp position={[0, isPortrait ? 2.36 : 2.3, -0.72]} scale={0.72} />

      {showJars &&
        VIRTUAL_MATERIALS.map((mat, idx) => (
          <group key={mat.id} position={jarPositions[idx]}>
            <MaterialJarModel color={mat.color} />
          </group>
        ))}

      {showPedestal && (
        <group position={[0, MAT_TOP_Y, 0]}>
          <mesh position={[0, PEDESTAL_HEIGHT / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.62, 0.65, PEDESTAL_HEIGHT, 64]} />
            <meshStandardMaterial color="#4A2F1E" roughness={0.5} />
          </mesh>
          <mesh position={[0, PEDESTAL_HEIGHT, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.6, 0.004, 8, 72]} />
            <meshStandardMaterial color="#D4A857" roughness={0.28} metalness={0.88} />
          </mesh>
        </group>
      )}

      <GroundContactShadows
        position={[0, showPedestal ? MAT_TOP_Y + PEDESTAL_HEIGHT + 0.001 : MAT_TOP_Y + 0.001, 0]}
        scale={showPedestal ? 1.15 : 3.4}
        far={0.7}
        blur={1.8}
        opacity={0.62}
        resolution={256}
        color="#150b05"
      />
    </group>
  );
};
