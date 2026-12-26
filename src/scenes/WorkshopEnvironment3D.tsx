import React, { useMemo } from 'react';
import { getWoodWorkbenchTextures } from '../utils/proceduralTextures';

interface WorkshopEnvironment3DProps {
  showPackagingMat?: boolean;
  showPedestal?: boolean;
}

export const WorkshopEnvironment3D: React.FC<WorkshopEnvironment3DProps> = ({
  showPackagingMat = false,
  showPedestal = false,
}) => {
  const woodTex = useMemo(() => getWoodWorkbenchTextures(), []);

  return (
    <group>
      {/* Cozy Night Workshop Warm Background */}
      <color attach="background" args={['#110d0b']} />
      <fog attach="fog" args={['#110d0b', 5.5, 13.5]} />

      {/* Warm Craftsman Overhead Pendant Light & Rim Accents */}
      <ambientLight intensity={0.42} color="#ffd9b3" />
      <spotLight
        position={[0, 4.4, 1.1]}
        angle={0.68}
        penumbra={0.68}
        intensity={46}
        distance={11}
        color="#ffdfb2"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
      />
      <pointLight position={[-2.6, 2.2, 1.5]} intensity={7} color="#ffaa66" distance={8} />
      <pointLight position={[2.6, 2.0, -1.2]} intensity={8} color="#7aa7ff" distance={8} />
      <directionalLight position={[1.4, 3.0, 2.8]} intensity={0.65} color="#fff1dc" />

      {/* Warm Overhead Hanging Pendant Lamp */}
      <group position={[0, 3.35, 0.2]}>
        <mesh position={[0, 0.7, 0]}>
          <cylinderGeometry args={[0.014, 0.014, 1.4, 10]} />
          <meshStandardMaterial color="#1d1a18" roughness={0.6} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0, 0]}>
          <coneGeometry args={[0.42, 0.26, 28, 1, true]} />
          <meshStandardMaterial color="#2a221d" roughness={0.45} metalness={0.55} side={2} />
        </mesh>
        <mesh position={[0, -0.06, 0]}>
          <sphereGeometry args={[0.085, 16, 16]} />
          <meshStandardMaterial
            color="#fff6d6"
            emissive="#ffcf7d"
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Artisan Wooden Workbench Tabletop */}
      <mesh position={[0, -0.14, 0.2]} receiveShadow>
        <boxGeometry args={[6.8, 0.28, 3.4]} />
        <meshStandardMaterial
          map={woodTex.map}
          roughnessMap={woodTex.roughnessMap}
          bumpMap={woodTex.bumpMap}
          bumpScale={0.012}
          roughness={0.78}
          metalness={0.04}
        />
      </mesh>

      {/* Front brass inlay trim on workbench edge */}
      <mesh position={[0, -0.01, 1.91]}>
        <boxGeometry args={[6.8, 0.035, 0.025]} />
        <meshStandardMaterial color="#a6834b" roughness={0.35} metalness={0.78} />
      </mesh>

      {/* Optional Cutting/Packaging Mat on Tabletop */}
      {showPackagingMat && (
        <group position={[0, 0.006, 0.06]}>
          <mesh receiveShadow>
            <boxGeometry args={[2.5, 0.012, 1.55]} />
            <meshStandardMaterial color="#1b2b29" roughness={0.86} metalness={0.04} />
          </mesh>
          <mesh position={[0, 0.007, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.56, 0.585, 48]} />
            <meshBasicMaterial color="#e8c87d" transparent opacity={0.42} />
          </mesh>
        </group>
      )}

      {/* Optional Studio Inspection Pedestal */}
      {showPedestal && (
        <group position={[0, 0, 0]}>
          <mesh position={[0, 0.03, 0]} receiveShadow castShadow>
            <cylinderGeometry args={[0.92, 0.98, 0.06, 48]} />
            <meshStandardMaterial color="#181a22" roughness={0.35} metalness={0.55} />
          </mesh>
          <mesh position={[0, 0.062, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.84, 0.88, 48]} />
            <meshStandardMaterial
              color="#f2c45a"
              emissive="#f2c45a"
              emissiveIntensity={0.65}
              roughness={0.25}
              metalness={0.8}
            />
          </mesh>
        </group>
      )}

      {/* Back Dark Workshop Wall */}
      <mesh position={[0, 2.2, -1.75]} receiveShadow>
        <planeGeometry args={[12, 7]} />
        <meshStandardMaterial color="#1a1411" roughness={0.95} metalness={0.02} />
      </mesh>

      {/* Wooden Back Shelf with Artisan Sample Jars & Paper Rolls */}
      <group position={[0, 1.45, -1.48]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[5.2, 0.08, 0.42]} />
          <meshStandardMaterial
            map={woodTex.map}
            roughnessMap={woodTex.roughnessMap}
            roughness={0.82}
            metalness={0.04}
          />
        </mesh>

        {/* Decorative glowing sample jars on left shelf */}
        {[
          { x: -1.9, c: '#ff5274' },
          { x: -1.55, c: '#48b0ff' },
          { x: -1.2, c: '#ffd166' },
        ].map((jar, idx) => (
          <group key={idx} position={[jar.x, 0.17, 0]}>
            <mesh>
              <cylinderGeometry args={[0.075, 0.08, 0.24, 18]} />
              <meshPhysicalMaterial
                color="#ffffff"
                transmission={0.65}
                roughness={0.14}
                transparent
                opacity={0.55}
              />
            </mesh>
            <mesh position={[0, -0.03, 0]}>
              <cylinderGeometry args={[0.06, 0.065, 0.14, 16]} />
              <meshStandardMaterial
                color={jar.c}
                emissive={jar.c}
                emissiveIntensity={0.95}
                roughness={0.3}
              />
            </mesh>
            <mesh position={[0, 0.135, 0]}>
              <cylinderGeometry args={[0.064, 0.068, 0.05, 16]} />
              <meshStandardMaterial color="#9e7448" roughness={0.85} />
            </mesh>
          </group>
        ))}

        {/* Decorative artisan wrapping paper rolls on right shelf */}
        {[
          { x: 1.25, z: -0.02, c: '#9e1922', r: 0.065 },
          { x: 1.48, z: 0.04, c: '#101d3b', r: 0.065 },
          { x: 1.72, z: -0.01, c: '#d4a84b', r: 0.065 },
          { x: 1.96, z: 0.03, c: '#1a4a44', r: 0.065 },
        ].map((roll, idx) => (
          <mesh
            key={idx}
            position={[roll.x, 0.28, roll.z]}
            rotation={[0.08, 0, (idx - 1.5) * 0.06]}
            castShadow
          >
            <cylinderGeometry args={[roll.r, roll.r, 0.52, 18]} />
            <meshStandardMaterial color={roll.c} roughness={0.62} metalness={0.15} />
          </mesh>
        ))}
      </group>
    </group>
  );
};
