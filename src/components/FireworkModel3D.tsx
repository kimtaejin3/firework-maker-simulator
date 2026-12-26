import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { PACKAGING_TEMPLATES, SIZE_PRESET_INFO, SURFACE_FINISH_INFO, VIRTUAL_MATERIALS } from '../data/catalog';
import {
  generatePackagingTextures,
  type PackagingTextureBundle,
} from '../packaging/textureGenerator';
import { getSmokePuffTexture } from '../utils/proceduralTextures';
import type { FireworkProduct, FireworkType, SizePreset } from '../types/firework';

interface FireworkModelInfo {
  url: string;
  /** Overall height and widest radius in metres, before the size preset */
  height: number;
  radius: number;
  /** Where the effect leaves the model */
  emitY: number;
  /** Fixings that are applied over the finished wrap */
  overWrapParts: string[];
}

export const FIREWORK_MODEL_INFO: Record<FireworkType, FireworkModelInfo> = {
  rocket: { url: '/models/firework_rocket.glb', height: 1.83, radius: 0.12, emitY: 1.05, overWrapParts: ['PaperTape'] },
  fountain: { url: '/models/firework_fountain.glb', height: 1.31, radius: 0.33, emitY: 1.12, overWrapParts: ['BaseTape'] },
  grand: { url: '/models/firework_grand.glb', height: 0.68, radius: 0.56, emitY: 0.66, overWrapParts: ['PaperTape'] },
  shell: { url: '/models/firework_shell.glb', height: 0.87, radius: 0.35, emitY: 0.4, overWrapParts: [] },
  candle: { url: '/models/firework_candle.glb', height: 1.7, radius: 0.1, emitY: 1.56, overWrapParts: [] },
  sparkler: { url: '/models/firework_sparkler.glb', height: 1.38, radius: 0.18, emitY: 1.3, overWrapParts: [] },
};

for (const info of Object.values(FIREWORK_MODEL_INFO)) {
  useGLTF.preload(info.url, false, false);
}

export function getFireworkSize(type: FireworkType, sizePreset: SizePreset) {
  const { height, radius, emitY } = FIREWORK_MODEL_INFO[type];
  const scale = SIZE_PRESET_INFO[sizePreset].scale;
  return { scale, height: height * scale, radius: radius * scale, emitY: emitY * scale };
}

// ---------------------------------------------------------------------------
// Curling paper sheet
// ---------------------------------------------------------------------------
const SHEET_U = 96;
const SHEET_V = 14;
const PAPER_LIFT = 0.005;

interface WrapTarget {
  /** Body surface positions on a regular (u, v) grid, lifted slightly off the body */
  positions: Float32Array;
  /** Unrolled width of each row */
  rowLength: Float32Array;
}

/** Resamples the WrapSurface mesh onto a regular UV grid so the sheet fits any body shape. */
function sampleWrapSurface(geometry: THREE.BufferGeometry): WrapTarget {
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  const index = geometry.index;
  const cols = SHEET_U + 1;
  const rows = SHEET_V + 1;
  const positions = new Float32Array(cols * rows * 3);

  const triCount = (index ? index.count : pos.count) / 3;
  const eps = 1e-3;
  for (let t = 0; t < triCount; t++) {
    const a = index ? index.getX(t * 3) : t * 3;
    const b = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    const ua = uv.getX(a);
    const va = uv.getY(a);
    const ub = uv.getX(b);
    const vb = uv.getY(b);
    const uc = uv.getX(c);
    const vc = uv.getY(c);
    const det = (vb - vc) * (ua - uc) + (uc - ub) * (va - vc);
    if (Math.abs(det) < 1e-10) continue;

    const i0 = Math.max(0, Math.ceil((Math.min(ua, ub, uc) - eps) * SHEET_U));
    const i1 = Math.min(SHEET_U, Math.floor((Math.max(ua, ub, uc) + eps) * SHEET_U));
    const j0 = Math.max(0, Math.ceil((Math.min(va, vb, vc) - eps) * SHEET_V));
    const j1 = Math.min(SHEET_V, Math.floor((Math.max(va, vb, vc) + eps) * SHEET_V));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const u = i / SHEET_U;
        const v = j / SHEET_V;
        const wa = ((vb - vc) * (u - uc) + (uc - ub) * (v - vc)) / det;
        const wb = ((vc - va) * (u - uc) + (ua - uc) * (v - vc)) / det;
        const wc = 1 - wa - wb;
        if (wa < -0.02 || wb < -0.02 || wc < -0.02) continue;
        const o = (j * cols + i) * 3;
        positions[o] =
          pos.getX(a) * wa + pos.getX(b) * wb + pos.getX(c) * wc +
          (nor.getX(a) * wa + nor.getX(b) * wb + nor.getX(c) * wc) * PAPER_LIFT;
        positions[o + 1] = pos.getY(a) * wa + pos.getY(b) * wb + pos.getY(c) * wc;
        positions[o + 2] =
          pos.getZ(a) * wa + pos.getZ(b) * wb + pos.getZ(c) * wc +
          (nor.getZ(a) * wa + nor.getZ(b) * wb + nor.getZ(c) * wc) * PAPER_LIFT;
      }
    }
  }

  const rowLength = new Float32Array(rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < SHEET_U; i++) {
      const o = (j * cols + i) * 3;
      rowLength[j] += Math.hypot(positions[o + 3] - positions[o], positions[o + 5] - positions[o + 2]);
    }
  }
  return { positions, rowLength };
}

function createSheetGeometry(): THREE.BufferGeometry {
  const cols = SHEET_U + 1;
  const rows = SHEET_V + 1;
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      uvs[(j * cols + i) * 2] = i / SHEET_U;
      uvs[(j * cols + i) * 2 + 1] = j / SHEET_V;
      if (i < SHEET_U && j < SHEET_V) {
        const a = j * cols + i;
        indices.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * rows * 3), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * The front of the sheet is pressed onto the body first. The pressed region then spreads to
 * the back while the free wings leave it tangentially with a gentle paper curl.
 */
function updateSheet(geometry: THREE.BufferGeometry, target: WrapTarget, progress: number): void {
  const attr = geometry.attributes.position as THREE.BufferAttribute;
  const cols = SHEET_U + 1;
  const { positions, rowLength } = target;
  const p = THREE.MathUtils.clamp(progress, 0, 1);

  const contact = 0.03 + 0.47 * THREE.MathUtils.smoothstep(p, 0.04, 1);
  const approach = 1 - THREE.MathUtils.smoothstep(p, 0, 0.16);
  const curlAngle = 0.5 + 1.1 * p;

  const sample = (j: number, u: number, axis: 0 | 1 | 2) => {
    const f = THREE.MathUtils.clamp(u, 0, 1) * SHEET_U;
    const i = Math.min(SHEET_U - 1, Math.floor(f));
    const o = (j * cols + i) * 3 + axis;
    return positions[o] + (positions[o + 3] - positions[o]) * (f - i);
  };

  for (let j = 0; j <= SHEET_V; j++) {
    const length = rowLength[j];
    for (let i = 0; i <= SHEET_U; i++) {
      const u = i / SHEET_U;
      const side = u < 0.5 ? -1 : 1;
      const free = Math.abs(u - 0.5) - contact;
      let x: number;
      let z: number;
      const y = sample(j, u, 1);

      if (free <= 0) {
        x = sample(j, u, 0);
        z = sample(j, u, 2);
      } else {
        const edge = 0.5 + side * contact;
        const back = edge - side * 0.012;
        const ex = sample(j, edge, 0);
        const ez = sample(j, edge, 2);
        let tx = ex - sample(j, back, 0);
        let tz = ez - sample(j, back, 2);
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        // Inward direction: the tangent turned towards the body
        const nx = tz * side;
        const nz = -tx * side;
        const s = free * length;
        const wing = Math.max(1e-4, (0.5 - contact) * length);
        const k = curlAngle / wing;
        const forward = Math.sin(s * k) / k;
        const inward = (1 - Math.cos(s * k)) / k;
        x = ex + tx * forward + nx * inward;
        z = ez + tz * forward + nz * inward;
      }
      attr.setXYZ(j * cols + i, x, y, z + approach * 0.22);
    }
  }
  attr.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------
export interface FireworkModel3DProps {
  product: FireworkProduct;
  wrapProgress?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  showMaterialShimmer?: boolean;
  castShadow?: boolean;
  /** Small turned-wood foot that holds the rocket's stick upright on the bench */
  showStand?: boolean;
}

function usePackagingTextures(product: FireworkProduct): PackagingTextureBundle {
  const { packagingDesign, fireworkType, surfaceFinish } = product;
  const [bundle, setBundle] = useState<PackagingTextureBundle>(() =>
    generatePackagingTextures(packagingDesign, {
      fireworkType,
      paperMetalness: SURFACE_FINISH_INFO[surfaceFinish].paperMetalness,
    }),
  );
  const builtFor = useRef({ packagingDesign, fireworkType, surfaceFinish });

  useLayoutEffect(() => {
    const last = builtFor.current;
    if (
      last.packagingDesign === packagingDesign &&
      last.fireworkType === fireworkType &&
      last.surfaceFinish === surfaceFinish
    ) {
      return;
    }
    builtFor.current = { packagingDesign, fireworkType, surfaceFinish };
    setBundle(
      generatePackagingTextures(packagingDesign, {
        fireworkType,
        paperMetalness: SURFACE_FINISH_INFO[surfaceFinish].paperMetalness,
      }),
    );
  }, [packagingDesign, fireworkType, surfaceFinish]);

  useEffect(() => () => bundle.dispose(), [bundle]);
  return bundle;
}

const FireworkModelContent: React.FC<FireworkModel3DProps> = ({
  product,
  wrapProgress = 1,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  showMaterialShimmer = false,
  castShadow = true,
  showStand = false,
}) => {
  const info = FIREWORK_MODEL_INFO[product.fireworkType];
  const { scene } = useGLTF(info.url, false, false);
  const textures = usePackagingTextures(product);
  const finish = SURFACE_FINISH_INFO[product.surfaceFinish];

  const shimmerRef = useRef<THREE.Group>(null);
  const sheetRef = useRef<THREE.Group>(null);
  const shownProgress = useRef(wrapProgress);
  const [wrapped, setWrapped] = useState(wrapProgress >= 0.995);

  // Clone the scene graph and its materials so instances never share mutable state
  const model = useMemo(() => {
    const root = scene.clone(true);
    const owned: THREE.Material[] = [];
    const overWrap: THREE.Object3D[] = [];
    let wrapMesh: THREE.Mesh | null = null;
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = (mesh.material as THREE.Material).clone();
      owned.push(mesh.material as THREE.Material);
      if (mesh.name === 'WrapSurface') wrapMesh = mesh;
      if (info.overWrapParts.includes(mesh.name)) overWrap.push(mesh);
    });
    if (!wrapMesh) throw new Error(`WrapSurface missing in ${info.url}`);
    const surface: THREE.Mesh = wrapMesh;
    const kraft = surface.material as THREE.MeshStandardMaterial;
    // Keeps the authored paper normal map under the printed design
    const printed = new THREE.MeshPhysicalMaterial({
      normalMap: kraft.normalMap,
      normalScale: kraft.normalScale.clone(),
      roughness: 1,
      metalness: 1,
      sheenColor: new THREE.Color('#fff1dc'),
      sheenRoughness: 0.7,
      // Uncoated stock: keeps black and navy papers from greying out under the lamp
      specularIntensity: 0.5,
    });
    owned.push(printed);
    return { root, surface, kraft, printed, overWrap, owned, target: sampleWrapSurface(surface.geometry) };
  }, [scene, info]);

  useEffect(() => () => model.owned.forEach((m) => m.dispose()), [model]);

  useLayoutEffect(() => {
    model.root.traverse((obj) => {
      obj.castShadow = castShadow;
      obj.receiveShadow = true;
    });
  }, [model, castShadow]);

  useLayoutEffect(() => {
    const { printed } = model;
    printed.map = textures.map;
    printed.roughnessMap = textures.roughnessMap;
    printed.metalnessMap = textures.metalnessMap;
    printed.roughness = finish.roughnessScale;
    // Metallic stock has almost no diffuse colour, so it needs brighter surroundings to mirror
    const stock = PACKAGING_TEMPLATES.find((t) => t.id === product.packagingDesign.templateId);
    const isMetallic = Math.max(stock?.paperMetalness ?? 0, finish.paperMetalness) > 0.5;
    printed.envMapIntensity = isMetallic ? 2.4 : 1;
    printed.clearcoat = finish.clearcoat;
    printed.clearcoatRoughness = 0.22;
    printed.sheen = finish.clearcoat > 0 ? 0 : 0.04;
    printed.needsUpdate = true;
  }, [model, textures, finish, product.packagingDesign.templateId]);

  useLayoutEffect(() => {
    model.surface.material = wrapped ? model.printed : model.kraft;
    model.overWrap.forEach((part) => {
      part.visible = wrapped;
    });
  }, [model, wrapped]);

  const sheetGeometry = useMemo(createSheetGeometry, []);
  useEffect(() => () => sheetGeometry.dispose(), [sheetGeometry]);
  useLayoutEffect(() => {
    updateSheet(sheetGeometry, model.target, shownProgress.current);
  }, [sheetGeometry, model]);

  useFrame((_, delta) => {
    if (shimmerRef.current) shimmerRef.current.rotation.y += delta * 0.5;

    // Ease towards the requested progress so taps and slider jumps still curl smoothly
    if (Math.abs(shownProgress.current - wrapProgress) > 1e-4) {
      const next = THREE.MathUtils.damp(shownProgress.current, wrapProgress, 6.5, Math.min(delta, 0.05));
      shownProgress.current = Math.abs(next - wrapProgress) < 0.003 ? wrapProgress : next;
      updateSheet(sheetGeometry, model.target, shownProgress.current);
    }
    const done = shownProgress.current >= 0.995;
    if (done !== wrapped) setWrapped(done);
    if (sheetRef.current) sheetRef.current.visible = !done;
  });

  const shimmerColors = useMemo(
    () =>
      product.virtualMaterialIds
        .map((id) => VIRTUAL_MATERIALS.find((m) => m.id === id)?.color)
        .filter((c): c is string => Boolean(c)),
    [product.virtualMaterialIds],
  );

  return (
    <group
      position={position}
      rotation={rotation}
      scale={SIZE_PRESET_INFO[product.sizePreset].scale * scale}
    >
      <primitive object={model.root} dispose={null} />

      {!wrapped && (
        <group ref={sheetRef}>
          <mesh geometry={sheetGeometry} material={model.printed} castShadow receiveShadow />
          <mesh geometry={sheetGeometry} receiveShadow>
            <meshStandardMaterial color="#E9DDC8" roughness={0.9} side={THREE.BackSide} />
          </mesh>
        </group>
      )}

      {showStand && product.fireworkType === 'rocket' && (
        <group>
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.2, 0.215, 0.04, 48]} />
            <meshStandardMaterial color="#4A2F1E" roughness={0.6} />
          </mesh>
          <mesh position={[0.114, 0.065, 0]} castShadow>
            <cylinderGeometry args={[0.02, 0.026, 0.06, 24]} />
            <meshStandardMaterial color="#D4A857" roughness={0.28} metalness={0.88} />
          </mesh>
        </group>
      )}

      {showMaterialShimmer && shimmerColors.length > 0 && (
        <group ref={shimmerRef} position={[0, info.height * 0.55, 0]}>
          {shimmerColors.map((color, idx) => {
            const angle = (idx / shimmerColors.length) * Math.PI * 2;
            const orbit = info.radius + 0.16;
            return (
              <sprite
                scale={0.045}
                key={`${color}-${idx}`}
                position={[Math.cos(angle) * orbit, ((idx % 3) - 1) * info.height * 0.16, Math.sin(angle) * orbit]}
              >
                <spriteMaterial
                  map={getSmokePuffTexture()}
                  color={color}
                  transparent
                  opacity={0.9}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                  toneMapped={false}
                />
              </sprite>
            );
          })}
        </group>
      )}
    </group>
  );
};

/** Remounts per type so each model starts with its own geometry, layout and textures. */
export const FireworkModel3D: React.FC<FireworkModel3DProps> = (props) => (
  <Suspense fallback={null}>
    <FireworkModelContent key={props.product.fireworkType} {...props} />
  </Suspense>
);
