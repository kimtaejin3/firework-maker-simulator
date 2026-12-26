import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import { ArrowLeft, ArrowRight, CheckCircle2, ScanLine } from 'lucide-react';
import { FireworkModel3D } from '../components/FireworkModel3D';
import { WorkshopEnvironment3D } from './WorkshopEnvironment3D';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';

// Vertical golden scanning ring that sweeps smoothly across the firework during quality inspection
const GoldenScanRing: React.FC<{ scanning: boolean; onScanDone: () => void }> = ({
  scanning,
  onScanDone,
}) => {
  const ringRef = useRef<THREE.Group>(null);
  const progressRef = useRef(0);
  const notifiedRef = useRef(false);

  useEffect(() => {
    if (scanning) {
      progressRef.current = 0;
      notifiedRef.current = false;
    }
  }, [scanning]);

  useFrame((_, delta) => {
    const grp = ringRef.current;
    if (!grp) return;
    if (!scanning) {
      grp.visible = false;
      return;
    }
    grp.visible = true;
    progressRef.current += Math.min(delta, 0.05) * 0.72;
    const p = Math.min(1, progressRef.current);

    // Smooth up-and-down sweep from y=0.12 -> y=1.85 -> y=0.25
    const y = p < 0.6 ? 0.12 + (p / 0.6) * 1.75 : 1.87 - ((p - 0.6) / 0.4) * 1.55;
    grp.position.y = y;
    grp.rotation.y += delta * 2.4;

    if (p >= 1 && !notifiedRef.current) {
      notifiedRef.current = true;
      onScanDone();
    }
  });

  return (
    <group ref={ringRef} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.78, 0.016, 12, 64]} />
        <meshStandardMaterial
          color="#ffe38a"
          emissive="#ffd15c"
          emissiveIntensity={2.6}
          toneMapped={false}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.78, 48]} />
        <meshBasicMaterial
          color="#ffd15c"
          transparent
          opacity={0.18}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <pointLight color="#ffd15c" intensity={4.5} distance={3} />
    </group>
  );
};

interface InspectionScene3DProps {
  scanning: boolean;
  onScanDone: () => void;
}

export const InspectionScene3D: React.FC<InspectionScene3DProps> = ({
  scanning,
  onScanDone,
}) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const { camera, size } = useThree();
  const initializedRef = useRef(false);
  const isPortrait = size.height > size.width;

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      camera.position.set(0.45, 1.38, isPortrait ? 3.55 : 2.85);
      camera.lookAt(0, 0.85, 0);
    }
  }, [camera, isPortrait]);

  return (
    <group>
      <WorkshopEnvironment3D showPedestal />

      {/* Crisp Studio Key & Rim Lighting for Product Showcase */}
      <spotLight
        position={[-2.2, 3.0, 2.2]}
        angle={0.55}
        penumbra={0.6}
        intensity={16}
        color="#fff6e6"
      />
      <spotLight
        position={[2.4, 2.6, -1.8]}
        angle={0.55}
        penumbra={0.7}
        intensity={14}
        color="#9ec5ff"
      />

      <group position={[0, 0.065, 0]}>
        <FireworkModel3D product={product} wrapProgress={1} showMaterialShimmer={false} />
        <GoldenScanRing scanning={scanning} onScanDone={onScanDone} />
      </group>

      <OrbitControls
        makeDefault
        target={[0, 0.85, 0]}
        enablePan={false}
        enableDamping
        dampingFactor={0.07}
        minDistance={1.9}
        maxDistance={5.2}
        minPolarAngle={Math.PI * 0.16}
        maxPolarAngle={Math.PI * 0.56}
      />

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.82}
          intensity={qualityTier === 'low' ? 0.5 : 0.82}
          radius={0.6}
        />
      </EffectComposer>
    </group>
  );
};

interface InspectionOverlayProps {
  scanning: boolean;
  inspected: boolean;
  onStartScan: () => void;
  onProceedToBeach: () => void;
}

export const InspectionOverlay: React.FC<InspectionOverlayProps> = ({
  scanning,
  inspected,
  onStartScan,
  onProceedToBeach,
}) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const setStage = useFireworkStore((s) => s.setStage);

  const dateStr = new Date(product.updatedAt || Date.now()).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-safe pt-safe pb-safe">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            setStage('packaging');
          }}
          aria-label="포장으로 돌아가기"
          className="pointer-events-auto glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="glass-pill flex items-center gap-2 rounded-full px-3.5 py-1.5">
          {['제작', '포장', '검사', '발사'].map((label, idx) => (
            <div key={label} className="flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  idx === 2
                    ? 'bg-amber-300 shadow-[0_0_8px_#fcd34d]'
                    : idx < 2
                      ? 'bg-amber-300/55'
                      : 'bg-white/25'
                }`}
              />
              {idx === 2 && <span className="text-[11px] font-medium text-amber-200">{label}</span>}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onProceedToBeach}
          className="pointer-events-auto glass-pill rounded-full px-3.5 py-2 text-xs font-medium text-stone-200 transition hover:bg-white/15 active:scale-95"
        >
          건너뛰기
        </button>
      </div>

      {/* Bottom Compact Product Branding & Inspection CTA */}
      <div className="mx-auto flex w-full max-w-md flex-col items-center gap-2.5 pb-1">
        {/* Minimal Product Branding Pill */}
        <div className="glass-pill flex flex-col items-center rounded-2xl px-5 py-2.5 text-center">
          <div className="flex items-center gap-2 text-[10px] tracking-[0.2em] text-amber-200/80">
            <span>{product.packagingDesign.brandName || product.brandName}</span>
            <span className="opacity-40">·</span>
            <span>{product.collectionNumber}</span>
          </div>
          <h2 className="mt-0.5 text-sm font-semibold tracking-wide text-white">
            {product.packagingDesign.productName || product.name}
          </h2>
          <span className="mt-0.5 text-[10px] text-stone-400">
            {dateStr} · 360° 드래그 & 핀치 확대
          </span>
        </div>

        {/* Inspection Action / Verified Result */}
        {!inspected ? (
          <button
            type="button"
            disabled={scanning}
            onClick={onStartScan}
            className="pointer-events-auto inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-7 py-3 text-sm font-semibold text-stone-950 shadow-[0_0_26px_rgba(251,191,36,0.4)] transition hover:brightness-105 disabled:opacity-70 active:scale-95"
          >
            <ScanLine className={`h-4 w-4 ${scanning ? 'animate-pulse' : ''}`} />
            {scanning ? '품질 스캔 중...' : '품질 검사'}
          </button>
        ) : (
          <div className="flex flex-col items-center gap-2 animate-fade-in-up">
            <div className="glass-pill inline-flex items-center gap-1.5 rounded-full border-emerald-400/35 px-3.5 py-1 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              디자인 완성도 확인 완료
            </div>
            <button
              type="button"
              onClick={onProceedToBeach}
              className="pointer-events-auto inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 px-8 py-3 text-sm font-semibold text-stone-950 shadow-[0_0_30px_rgba(251,191,36,0.48)] transition hover:brightness-105 active:scale-95"
            >
              밤바다로 이동
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
