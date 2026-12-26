import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  SIZE_PRESET_INFO,
  SURFACE_FINISH_INFO,
  VIRTUAL_MATERIALS,
} from '../data/catalog';
import {
  disposePackagingTextures,
  generatePackagingTextures,
} from '../packaging/textureGenerator';
import {
  getBrushedMetalTextures,
  getPaperFiberTextures,
  getWoodWorkbenchTextures,
} from '../utils/proceduralTextures';
import type { FireworkProduct, FireworkType } from '../types/firework';

interface BodyDimensions {
  topRadius: number;
  bottomRadius: number;
  height: number;
  bodyCenterY: number;
}

function getBodyDimensions(type: FireworkType): BodyDimensions {
  switch (type) {
    case 'rocket':
      return {
        topRadius: 0.24,
        bottomRadius: 0.24,
        height: 1.18,
        bodyCenterY: 0.92,
      };
    case 'fountain':
      return {
        topRadius: 0.175,
        bottomRadius: 0.34,
        height: 1.06,
        bodyCenterY: 0.66,
      };
    case 'grand':
      return {
        topRadius: 0.56,
        bottomRadius: 0.58,
        height: 0.92,
        bodyCenterY: 0.58,
      };
  }
}

interface WrappingPaperSheetProps {
  dimensions: BodyDimensions;
  wrapProgress: number;
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  roughness: number;
  metalness: number;
}

const SHEET_SEGS_U = 48;
const SHEET_SEGS_V = 12;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const WrappingPaperSheet: React.FC<WrappingPaperSheetProps> = ({
  dimensions,
  wrapProgress,
  map,
  roughnessMap,
  roughness,
  metalness,
}) => {
  const geometry = useMemo(() => {
    const geom = new THREE.PlaneGeometry(1, 1, SHEET_SEGS_U, SHEET_SEGS_V);
    return geom;
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  // Morph sheet smoothly from a flat artisan wrapping paper sheet into a tight cylinder/cone around the casing
  useEffect(() => {
    const p = Math.max(0, Math.min(1, wrapProgress));
    const eased = easeInOutCubic(p);

    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const uv = geometry.attributes.uv as THREE.BufferAttribute;

    const { topRadius, bottomRadius, height, bodyCenterY } = dimensions;
    const midR = (topRadius + bottomRadius) * 0.5 + 0.014;
    const fullArcWidth = Math.PI * 2.03 * midR;

    // Swept angular span grows smoothly from near-flat (0.14 rad) to full wrap (2π + tiny overlap)
    const sweepAngle = 0.14 + eased * (Math.PI * 2.03 - 0.14);
    const flatLiftZ = (1 - eased) * (midR + 0.22);

    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i); // 0..1 across width (u=0.5 is front hero center)
      const v = uv.getY(i); // 0..1 bottom to top

      const localY = (v - 0.5) * height + bodyCenterY;
      const targetR = bottomRadius + (topRadius - bottomRadius) * v + 0.014;

      // Distance from center along paper width
      const centeredU = u - 0.5; // -0.5..+0.5
      // At eased=0: sheet extends gracefully along X in front/side; as eased->1 it hugs around Z+ centered at angle 0
      const arcR = fullArcWidth / sweepAngle;
      const theta = centeredU * sweepAngle;

      // Natural paper curl lifting slightly at outer edges when unwrapped
      const edgeCurl = (1 - eased) * Math.pow(Math.abs(centeredU) * 2, 2.2) * 0.14;

      const x = Math.sin(theta) * arcR;
      const zCurve = Math.cos(theta) * arcR - (arcR - targetR);
      const z = zCurve + flatLiftZ - edgeCurl;

      // Subtle tilt as the sheet rises from table to hug the body
      const dropY = (1 - eased) * -0.06 * Math.abs(centeredU);

      pos.setXYZ(i, x, localY + dropY, z);
    }

    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }, [dimensions, wrapProgress, geometry]);

  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial
        map={map}
        roughnessMap={roughnessMap}
        roughness={roughness}
        metalness={metalness}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
};

export interface FireworkModel3DProps {
  product: FireworkProduct;
  wrapProgress?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  animateIdle?: boolean;
  showMaterialShimmer?: boolean;
  castShadow?: boolean;
}

export const FireworkModel3D: React.FC<FireworkModel3DProps> = ({
  product,
  wrapProgress = 1,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  animateIdle = false,
  showMaterialShimmer = true,
  castShadow = true,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const shimmerGroupRef = useRef<THREE.Group>(null);
  const [, setTextureVersion] = useState(0);

  const dims = useMemo(() => getBodyDimensions(product.fireworkType), [product.fireworkType]);
  const finish = SURFACE_FINISH_INFO[product.surfaceFinish];
  const sizeScale = SIZE_PRESET_INFO[product.sizePreset].scale * scale;

  // Procedural studio PBR micro-textures
  const paperMicro = useMemo(() => getPaperFiberTextures(), []);
  const metalMicro = useMemo(() => getBrushedMetalTextures(), []);
  const woodTex = useMemo(() => getWoodWorkbenchTextures(), []);

  // Generate high-res 1024x1024 CanvasTexture bundle whenever packaging design changes
  const packagingKey = useMemo(
    () =>
      JSON.stringify({
        design: product.packagingDesign,
        num: product.collectionNumber,
      }),
    [product.packagingDesign, product.collectionNumber],
  );

  const packagingTextures = useMemo(() => {
    return generatePackagingTextures(
      product.packagingDesign,
      product.collectionNumber,
      () => setTextureVersion((v) => v + 1),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packagingKey]);

  useEffect(() => {
    return () => {
      disposePackagingTextures(packagingTextures);
    };
  }, [packagingTextures]);

  // Accent color derived from selected virtual materials or packaging secondary color
  const shimmerColors = useMemo(() => {
    const list = product.virtualMaterialIds
      .map((id) => VIRTUAL_MATERIALS.find((m) => m.id === id)?.color)
      .filter((c): c is string => Boolean(c));
    return list;
  }, [product.virtualMaterialIds]);

  const trimColor = product.packagingDesign.secondaryColor || '#e2bd6b';
  const isFullyWrapped = wrapProgress >= 0.995;

  useFrame((state, delta) => {
    if (animateIdle && groupRef.current) {
      groupRef.current.rotation.y += delta * 0.28;
      groupRef.current.position.y =
        position[1] + Math.sin(state.clock.elapsedTime * 1.4) * 0.025;
    }
    if (shimmerGroupRef.current && shimmerColors.length > 0) {
      shimmerGroupRef.current.rotation.y += delta * 0.65;
    }
  });

  // Bare kraft casing appearance (visible while wrapping)
  const bareKraftColor = '#c8a77e';

  return (
    <group ref={groupRef} position={position} rotation={rotation} scale={sizeScale}>
      {/* ================================================================= */}
      {/* ROCKET MODEL                                                      */}
      {/* ================================================================= */}
      {product.fireworkType === 'rocket' && (
        <group>
          {/* Main cylindrical casing (rotated PI so u=0.5 front label faces +Z) */}
          <mesh
            position={[0, dims.bodyCenterY, 0]}
            rotation={[0, Math.PI, 0]}
            castShadow={castShadow}
            receiveShadow
          >
            <cylinderGeometry args={[dims.topRadius, dims.bottomRadius, dims.height, 40, 1, false]} />
            {isFullyWrapped ? (
              <meshStandardMaterial
                map={packagingTextures.map}
                roughnessMap={packagingTextures.roughnessMap}
                bumpMap={paperMicro.bumpMap}
                bumpScale={0.004}
                roughness={finish.roughness}
                metalness={finish.metalness}
              />
            ) : (
              <meshStandardMaterial
                color={bareKraftColor}
                roughnessMap={paperMicro.roughnessMap}
                bumpMap={paperMicro.bumpMap}
                bumpScale={0.006}
                roughness={0.9}
                metalness={0.02}
              />
            )}
          </mesh>

          {/* Tapered aerodynamic nose cone */}
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.29, 0]} castShadow={castShadow}>
            <coneGeometry args={[dims.topRadius + 0.015, 0.58, 40]} />
            <meshStandardMaterial
              color={product.baseColor}
              roughnessMap={
                product.surfaceFinish === 'metallic'
                  ? metalMicro.roughnessMap
                  : paperMicro.roughnessMap
              }
              roughness={Math.max(0.22, finish.roughness - 0.14)}
              metalness={Math.min(0.85, finish.metalness + 0.22)}
            />
          </mesh>

          {/* Metallic nose tip finial */}
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.58, 0]} castShadow={castShadow}>
            <sphereGeometry args={[0.028, 16, 16]} />
            <meshStandardMaterial color={trimColor} roughness={0.25} metalness={0.85} />
          </mesh>

          {/* Upper & lower metallic stabilizer collars */}
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.01, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[dims.topRadius + 0.02, dims.topRadius + 0.02, 0.048, 36]} />
            <meshStandardMaterial
              color={trimColor}
              roughnessMap={metalMicro.roughnessMap}
              roughness={0.28}
              metalness={0.78}
            />
          </mesh>
          <mesh position={[0, dims.bodyCenterY - dims.height / 2 - 0.01, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[dims.bottomRadius + 0.016, dims.bottomRadius + 0.016, 0.052, 36]} />
            <meshStandardMaterial
              color={trimColor}
              roughnessMap={metalMicro.roughnessMap}
              roughness={0.32}
              metalness={0.72}
            />
          </mesh>

          {/* Base decorative cap */}
          <mesh position={[0, dims.bodyCenterY - dims.height / 2 - 0.06, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[dims.bottomRadius * 0.82, dims.bottomRadius * 0.65, 0.08, 28]} />
            <meshStandardMaterial color="#272932" roughness={0.72} metalness={0.2} />
          </mesh>

          {/* Natural artisan wooden launch dowel stick */}
          <mesh position={[dims.bottomRadius + 0.036, 0.72, -0.02]} castShadow={castShadow}>
            <boxGeometry args={[0.046, 1.44, 0.046]} />
            <meshStandardMaterial
              map={woodTex.map}
              roughnessMap={woodTex.roughnessMap}
              color="#d8b489"
              roughness={0.84}
              metalness={0.02}
            />
          </mesh>

          {/* Two brass stick clamping rings */}
          {[dims.bodyCenterY + 0.34, dims.bodyCenterY - 0.36].map((ringY, idx) => (
            <mesh key={idx} position={[dims.bottomRadius + 0.02, ringY, -0.02]}>
              <boxGeometry args={[0.08, 0.036, 0.068]} />
              <meshStandardMaterial color={trimColor} roughness={0.32} metalness={0.78} />
            </mesh>
          ))}
        </group>
      )}

      {/* ================================================================= */}
      {/* FOUNTAIN MODEL                                                    */}
      {/* ================================================================= */}
      {product.fireworkType === 'fountain' && (
        <group>
          {/* Sturdy octagonal craft pedestal plinth */}
          <mesh position={[0, 0.065, 0]} castShadow={castShadow} receiveShadow>
            <cylinderGeometry args={[0.45, 0.5, 0.13, 8]} />
            <meshStandardMaterial
              color={product.baseColor}
              roughnessMap={paperMicro.roughnessMap}
              roughness={0.68}
              metalness={0.14}
            />
          </mesh>
          <mesh position={[0, 0.135, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[0.37, 0.44, 0.036, 8]} />
            <meshStandardMaterial
              color={trimColor}
              roughnessMap={metalMicro.roughnessMap}
              roughness={0.3}
              metalness={0.75}
            />
          </mesh>

          {/* Tapered conical wrapped fountain body (rotated PI so u=0.5 faces +Z) */}
          <mesh
            position={[0, dims.bodyCenterY, 0]}
            rotation={[0, Math.PI, 0]}
            castShadow={castShadow}
            receiveShadow
          >
            <cylinderGeometry args={[dims.topRadius, dims.bottomRadius, dims.height, 40, 1, false]} />
            {isFullyWrapped ? (
              <meshStandardMaterial
                map={packagingTextures.map}
                roughnessMap={packagingTextures.roughnessMap}
                bumpMap={paperMicro.bumpMap}
                bumpScale={0.004}
                roughness={finish.roughness}
                metalness={finish.metalness}
              />
            ) : (
              <meshStandardMaterial
                color={bareKraftColor}
                roughnessMap={paperMicro.roughnessMap}
                bumpMap={paperMicro.bumpMap}
                bumpScale={0.006}
                roughness={0.9}
                metalness={0.02}
              />
            )}
          </mesh>

          {/* Decorative metallic collar & top fountain nozzle rim */}
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.02, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[dims.topRadius + 0.018, dims.topRadius + 0.026, 0.065, 36]} />
            <meshStandardMaterial
              color={trimColor}
              roughnessMap={metalMicro.roughnessMap}
              roughness={0.28}
              metalness={0.82}
            />
          </mesh>
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.062, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[dims.topRadius * 0.72, dims.topRadius * 0.86, 0.05, 32]} />
            <meshStandardMaterial color="#1f232c" roughness={0.62} metalness={0.35} />
          </mesh>
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.088, 0]}>
            <cylinderGeometry args={[dims.topRadius * 0.5, dims.topRadius * 0.5, 0.012, 24]} />
            <meshStandardMaterial color="#0b0d12" roughness={0.9} metalness={0.1} />
          </mesh>
        </group>
      )}

      {/* ================================================================= */}
      {/* GRAND MULTI-TUBE SHOWCASE CAKE MODEL                              */}
      {/* ================================================================= */}
      {product.fireworkType === 'grand' && (
        <group>
          {/* Heavy luxury display pedestal base */}
          <mesh position={[0, 0.06, 0]} castShadow={castShadow} receiveShadow>
            <cylinderGeometry args={[0.63, 0.66, 0.12, 36]} />
            <meshStandardMaterial color="#191b22" roughness={0.52} metalness={0.35} />
          </mesh>
          <mesh position={[0, 0.13, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[0.6, 0.62, 0.035, 36]} />
            <meshStandardMaterial
              color={trimColor}
              roughnessMap={metalMicro.roughnessMap}
              roughness={0.26}
              metalness={0.82}
            />
          </mesh>

          {/* Grand cylindrical showcase drum body (rotated PI so u=0.5 faces +Z) */}
          <mesh
            position={[0, dims.bodyCenterY, 0]}
            rotation={[0, Math.PI, 0]}
            castShadow={castShadow}
            receiveShadow
          >
            <cylinderGeometry args={[dims.topRadius, dims.bottomRadius, dims.height, 44, 1, false]} />
            {isFullyWrapped ? (
              <meshStandardMaterial
                map={packagingTextures.map}
                roughnessMap={packagingTextures.roughnessMap}
                bumpMap={paperMicro.bumpMap}
                bumpScale={0.004}
                roughness={finish.roughness}
                metalness={finish.metalness}
              />
            ) : (
              <meshStandardMaterial
                color={bareKraftColor}
                roughnessMap={paperMicro.roughnessMap}
                bumpMap={paperMicro.bumpMap}
                bumpScale={0.006}
                roughness={0.9}
                metalness={0.02}
              />
            )}
          </mesh>

          {/* Top gold crown lid rim */}
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.02, 0]} castShadow={castShadow}>
            <cylinderGeometry args={[dims.topRadius + 0.025, dims.topRadius + 0.025, 0.06, 44]} />
            <meshStandardMaterial
              color={trimColor}
              roughnessMap={metalMicro.roughnessMap}
              roughness={0.26}
              metalness={0.82}
            />
          </mesh>

          {/* Decorative 7-port ceremonial stage top plate (purely ornamental exterior) */}
          <mesh position={[0, dims.bodyCenterY + dims.height / 2 + 0.052, 0]}>
            <cylinderGeometry args={[dims.topRadius - 0.02, dims.topRadius - 0.02, 0.02, 36]} />
            <meshStandardMaterial color="#181b24" roughness={0.68} metalness={0.28} />
          </mesh>
          {[
            [0, 0],
            [0.29, 0],
            [-0.29, 0],
            [0.145, 0.25],
            [-0.145, 0.25],
            [0.145, -0.25],
            [-0.145, -0.25],
          ].map(([tx, tz], idx) => (
            <group key={idx} position={[tx, dims.bodyCenterY + dims.height / 2 + 0.078, tz]}>
              <mesh castShadow={castShadow}>
                <cylinderGeometry args={[0.105, 0.11, 0.045, 20]} />
                <meshStandardMaterial color={trimColor} roughness={0.32} metalness={0.76} />
              </mesh>
              <mesh position={[0, 0.018, 0]}>
                <cylinderGeometry args={[0.078, 0.078, 0.016, 18]} />
                <meshStandardMaterial color="#0b0d14" roughness={0.9} metalness={0.1} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* ================================================================= */}
      {/* DYNAMIC BENDING 3D WRAPPING PAPER SHEET (wrapProgress < 1)        */}
      {/* ================================================================= */}
      {!isFullyWrapped && (
        <WrappingPaperSheet
          dimensions={dims}
          wrapProgress={wrapProgress}
          map={packagingTextures.map}
          roughnessMap={packagingTextures.roughnessMap}
          roughness={finish.roughness}
          metalness={finish.metalness}
        />
      )}

      {/* ================================================================= */}
      {/* VIRTUAL MATERIAL LUMINOUS SHIMMER ORNAMENTS                       */}
      {/* ================================================================= */}
      {showMaterialShimmer && shimmerColors.length > 0 && (
        <group ref={shimmerGroupRef} position={[0, dims.bodyCenterY, 0]}>
          {shimmerColors.map((col, idx) => {
            const angle = (idx / shimmerColors.length) * Math.PI * 2;
            const orbitR = Math.max(dims.topRadius, dims.bottomRadius) + 0.16;
            const orbitY = ((idx % 3) - 1) * 0.26;
            return (
              <mesh
                key={`${col}-${idx}`}
                position={[Math.cos(angle) * orbitR, orbitY, Math.sin(angle) * orbitR]}
              >
                <octahedronGeometry args={[0.036, 0]} />
                <meshStandardMaterial
                  color={col}
                  emissive={col}
                  emissiveIntensity={1.6}
                  roughness={0.15}
                  metalness={0.4}
                  toneMapped={false}
                />
              </mesh>
            );
          })}
        </group>
      )}
    </group>
  );
};
