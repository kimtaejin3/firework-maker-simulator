import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  PenTool,
  SlidersHorizontal,
} from 'lucide-react';
import { FireworkModel3D } from '../components/FireworkModel3D';
import { MiniFireworkPreview } from '../fireworks/FireworkEngine';
import { WorkshopEnvironment3D } from './WorkshopEnvironment3D';
import { CustomPatternDrawer } from '../components/CustomPatternDrawer';
import {
  FIREWORK_COLORS,
  FIREWORK_PATTERNS,
  VIRTUAL_MATERIALS,
  isRainbowColor,
} from '../data/catalog';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';
import type {
  FireworkType,
  SizePreset,
  SurfaceFinish,
  VirtualMaterialId,
  WorkshopStep,
} from '../types/firework';

// Positions of the 6 glowing virtual material jars along the left & right workbench edges
const JAR_POSITIONS: [number, number, number][] = [
  [-1.38, 0.14, 0.56],
  [-1.56, 0.14, 0.04],
  [-1.34, 0.14, -0.48],
  [1.38, 0.14, 0.56],
  [1.56, 0.14, 0.04],
  [1.34, 0.14, -0.48],
];

const BASE_COLOR_SWATCHES = [
  '#182442',
  '#9e1922',
  '#d4a84b',
  '#1a4a44',
  '#14151c',
  '#f3e5c8',
];

export interface PourEvent {
  id: number;
  jarIndex: number;
  color: string;
}

// 3D glowing swirl particle arc pouring from a tapped jar into the center firework
const MaterialPourSwirl: React.FC<{ pour: PourEvent | null }> = ({ pour }) => {
  const count = 42;
  const pointsRef = useRef<THREE.Points>(null);
  const progressRef = useRef(1.2);
  const activeColorRef = useRef(new THREE.Color('#ffd166'));
  const startPosRef = useRef(new THREE.Vector3(-1.3, 0.3, 0.4));

  const { geometry, positions } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { geometry: geo, positions: pos };
  }, []);

  useEffect(() => {
    return () => geometry.dispose();
  }, [geometry]);

  useEffect(() => {
    if (!pour) return;
    const jp = JAR_POSITIONS[pour.jarIndex] ?? JAR_POSITIONS[0];
    startPosRef.current.set(jp[0], jp[1] + 0.18, jp[2]);
    activeColorRef.current.set(pour.color);
    progressRef.current = 0;
  }, [pour]);

  useFrame((_, delta) => {
    const pts = pointsRef.current;
    if (!pts) return;
    if (progressRef.current >= 1.15) {
      pts.visible = false;
      return;
    }
    pts.visible = true;
    progressRef.current += Math.min(delta, 0.05) * 1.45;
    const p = progressRef.current;
    const sx = startPosRef.current.x;
    const sy = startPosRef.current.y;
    const sz = startPosRef.current.z;

    for (let i = 0; i < count; i++) {
      const lag = (i / count) * 0.42;
      const t = Math.max(0, Math.min(1, p - lag));
      // Parabolic swirl arc from jar mouth to firework center (0, 0.9, 0)
      const swirlAngle = t * Math.PI * 5 + i * 0.4;
      const swirlR = Math.sin(t * Math.PI) * 0.22;
      const x = THREE.MathUtils.lerp(sx, 0, t) + Math.cos(swirlAngle) * swirlR;
      const y = THREE.MathUtils.lerp(sy, 0.92, t) + Math.sin(t * Math.PI) * 0.78;
      const z = THREE.MathUtils.lerp(sz, 0, t) + Math.sin(swirlAngle) * swirlR;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
    }
    geometry.attributes.position.needsUpdate = true;
    const mat = pts.material as THREE.PointsMaterial;
    mat.color.copy(activeColorRef.current);
    mat.opacity = Math.max(0, 1 - Math.max(0, p - 0.65) / 0.5);
  });

  return (
    <points ref={pointsRef} geometry={geometry} visible={false}>
      <pointsMaterial
        size={0.075}
        transparent
        opacity={0.95}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
};

interface MaterialJar3DProps {
  index: number;
  position: [number, number, number];
  color: string;
  selected: boolean;
  onSelect: () => void;
}

const MaterialJar3D: React.FC<MaterialJar3DProps> = ({
  index,
  position,
  color,
  selected,
  onSelect,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [hovered, setHovered] = useState(false);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    const targetY = position[1] + (selected ? 0.08 + Math.sin(t * 2.6 + index) * 0.025 : hovered ? 0.04 : 0);
    groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, targetY, 0.14);
    const targetScale = selected ? 1.12 : hovered ? 1.06 : 1.0;
    groupRef.current.scale.setScalar(
      THREE.MathUtils.lerp(groupRef.current.scale.x, targetScale, 0.14),
    );
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    dragStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (dragStartRef.current) {
      dragStartRef.current = null;
      onSelect();
    }
  };

  return (
    <group
      ref={groupRef}
      position={position}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      {/* Glass Jar Outer Shell */}
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[0.105, 0.115, 0.28, 22]} />
        <meshPhysicalMaterial
          color="#ffffff"
          roughness={0.14}
          metalness={0.05}
          transparent
          opacity={0.42}
        />
      </mesh>
      {/* Glowing Virtual Material Dust Inside */}
      <mesh position={[0, -0.025, 0]}>
        <cylinderGeometry args={[0.085, 0.095, 0.19, 20]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={selected ? 2.1 : 1.1}
          roughness={0.28}
          toneMapped={false}
        />
      </mesh>
      {/* Cork Stopper */}
      <mesh position={[0, 0.165, 0]} castShadow>
        <cylinderGeometry args={[0.072, 0.08, 0.065, 18]} />
        <meshStandardMaterial color="#9c7248" roughness={0.86} />
      </mesh>
      {/* Selection Luminous Base Ring */}
      {selected && (
        <mesh position={[0, -0.132, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.135, 0.165, 28]} />
          <meshBasicMaterial color={color} transparent opacity={0.9} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
};

interface WorkshopScene3DProps {
  pourEvent: PourEvent | null;
  onTriggerMaterial: (id: VirtualMaterialId, idx: number) => void;
}

export const WorkshopScene3D: React.FC<WorkshopScene3DProps> = ({
  pourEvent,
  onTriggerMaterial,
}) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const workshopStep = useFireworkStore((s) => s.workshopStep);
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const { camera, size } = useThree();

  const rotatableRef = useRef<THREE.Group>(null);
  const draggingRef = useRef(false);
  const lastXRef = useRef(0);
  const velocityRef = useRef(0);

  const isPortrait = size.height > size.width;

  useFrame((_, delta) => {
    // Responsive framing: portrait zooms out slightly so 3D jars + firework + preview all shine
    const baseZ = isPortrait ? 4.35 : 3.45;
    const targetZ = workshopStep === 'design' ? baseZ + 0.35 : workshopStep === 'materials' ? baseZ + 0.18 : baseZ;
    const targetY = workshopStep === 'design' ? 1.56 : 1.38;
    const lookY = workshopStep === 'design' ? 1.18 : 0.72;

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, 0.08);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 0.08);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, 0.08);
    camera.lookAt(0, lookY, 0);

    // Smooth horizontal inertia rotation on the center firework
    if (rotatableRef.current) {
      if (!draggingRef.current) {
        rotatableRef.current.rotation.y += velocityRef.current;
        velocityRef.current *= Math.exp(-5.5 * delta);
      }
    }
  });

  const handleModelPointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    draggingRef.current = true;
    lastXRef.current = e.clientX;
    velocityRef.current = 0;
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current || !rotatableRef.current) return;
      const dx = e.clientX - lastXRef.current;
      lastXRef.current = e.clientX;
      rotatableRef.current.rotation.y += dx * 0.011;
      velocityRef.current = dx * 0.0025;
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  return (
    <group>
      <WorkshopEnvironment3D />

      {/* Center Interactive Firework on Workbench */}
      <group
        ref={rotatableRef}
        position={[0, 0.01, 0.08]}
        onPointerDown={handleModelPointerDown}
      >
        <FireworkModel3D product={product} wrapProgress={1} showMaterialShimmer />
      </group>

      {/* 6 Direct 3D Virtual Material Jars along workbench left/right */}
      {VIRTUAL_MATERIALS.map((mat, idx) => (
        <MaterialJar3D
          key={mat.id}
          index={idx}
          position={JAR_POSITIONS[idx]}
          color={mat.color}
          selected={product.virtualMaterialIds.includes(mat.id)}
          onSelect={() => onTriggerMaterial(mat.id, idx)}
        />
      ))}

      {/* Glowing Particle Swirl pouring from jar into firework */}
      <MaterialPourSwirl pour={pourEvent} />

      {/* Floating Live 3D Firework Preview right above firework during 'design' step */}
      {workshopStep === 'design' && (
        <MiniFireworkPreview
          product={product}
          position={[0, 2.22, -0.35]}
          scale={0.048}
        />
      )}

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.78}
          intensity={qualityTier === 'low' ? 0.55 : 0.85}
          radius={0.6}
        />
      </EffectComposer>
    </group>
  );
};

interface WorkshopOverlayProps {
  onTriggerMaterial: (id: VirtualMaterialId, idx: number) => void;
}

const PROGRESS_LABELS = ['제작', '포장', '검사', '발사'];

export const WorkshopOverlay: React.FC<WorkshopOverlayProps> = ({ onTriggerMaterial }) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const workshopStep = useFireworkStore((s) => s.workshopStep);
  const setWorkshopStep = useFireworkStore((s) => s.setWorkshopStep);
  const setStage = useFireworkStore((s) => s.setStage);
  const setFireworkType = useFireworkStore((s) => s.setFireworkType);
  const setSizePreset = useFireworkStore((s) => s.setSizePreset);
  const setSurfaceFinish = useFireworkStore((s) => s.setSurfaceFinish);
  const setBaseColor = useFireworkStore((s) => s.setBaseColor);
  const toggleColor = useFireworkStore((s) => s.toggleColor);
  const setPattern = useFireworkStore((s) => s.setPattern);
  const setCustomPatternPoints = useFireworkStore((s) => s.setCustomPatternPoints);
  const updateVisualEffects = useFireworkStore((s) => s.updateVisualEffects);
  const resetWrap = useFireworkStore((s) => s.resetWrap);

  const [showSliders, setShowSliders] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const fx = product.visualEffectSettings;

  const goPackaging = () => {
    soundEngine.playPaperUnfold();
    resetWrap();
    setStage('packaging');
  };

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-safe pt-safe pb-safe">
        {/* Top Minimal Navigation Bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setStage('main');
            }}
            aria-label="메인으로"
            className="pointer-events-auto glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          {/* 4-Dot Stage Progress Pill */}
          <div className="glass-pill flex items-center gap-2 rounded-full px-3.5 py-1.5">
            {PROGRESS_LABELS.map((label, idx) => (
              <div key={label} className="flex items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    idx === 0 ? 'bg-amber-300 shadow-[0_0_8px_#fcd34d]' : 'bg-white/25'
                  }`}
                />
                {idx === 0 && (
                  <span className="text-[11px] font-medium text-amber-200">{label}</span>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={goPackaging}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-amber-400/95 px-4 py-2 text-xs font-semibold text-stone-950 shadow-[0_0_20px_rgba(251,191,36,0.35)] transition hover:bg-amber-300 active:scale-95"
          >
            포장하기
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bottom Ultra-Minimal Glass Dock */}
        <div className="mx-auto flex w-full max-w-lg flex-col gap-2">
          {/* Collapsible 4-Slider Popover (Design Step Only) */}
          {workshopStep === 'design' && showSliders && (
            <div className="pointer-events-auto glass-pill grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl px-4 py-3 animate-fade-in-up">
              {[
                { label: '밝기', key: 'brightness' as const, min: 0.5, max: 1.5, val: fx.brightness },
                { label: '확산', key: 'visualSpread' as const, min: 0.6, max: 1.5, val: fx.visualSpread },
                { label: '잔상', key: 'trailLength' as const, min: 0.4, max: 1.5, val: fx.trailLength },
                { label: '반짝임', key: 'sparkleIntensity' as const, min: 0.1, max: 1.4, val: fx.sparkleIntensity },
              ].map((s) => (
                <label key={s.key} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-stone-300">
                    <span>{s.label}</span>
                    <span className="tabular-nums text-amber-200/80">{Math.round(s.val * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={0.05}
                    value={s.val}
                    onChange={(e) => updateVisualEffects({ [s.key]: parseFloat(e.target.value) })}
                    className="fw-slider w-full"
                  />
                </label>
              ))}
            </div>
          )}

          {/* Main Compact Dock Card */}
          <div className="pointer-events-auto glass-pill rounded-[24px] p-2.5">
            {/* Sub-step Tabs: 외형 · 재료 · 불꽃 */}
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-full bg-white/5 p-0.5">
                {([
                  { id: 'body', label: '외형' },
                  { id: 'materials', label: '재료' },
                  { id: 'design', label: '불꽃' },
                ] as { id: WorkshopStep; label: string }[]).map((tab) => {
                  const active = workshopStep === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setWorkshopStep(tab.id);
                      }}
                      className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'bg-amber-400 text-stone-950 shadow-sm'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {workshopStep === 'design' ? (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setShowSliders((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    showSliders
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-300/35'
                      : 'bg-white/10 text-stone-300 hover:bg-white/15'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  효과
                </button>
              ) : (
                <span className="pr-1 text-[11px] text-stone-400">
                  {workshopStep === 'materials' ? '유리병 탭으로 재료 투입' : '드래그로 360° 회전'}
                </span>
              )}
            </div>

            {/* SUB-STEP 1: BODY */}
            {workshopStep === 'body' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  {/* 3 Firework Type Pills */}
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'rocket', label: '로켓형' },
                      { id: 'fountain', label: '분수형' },
                      { id: 'grand', label: '대형' },
                    ] as { id: FireworkType; label: string }[]).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playWoodPlace();
                          setFireworkType(t.id);
                        }}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                          product.fireworkType === t.id
                            ? 'bg-white text-stone-950'
                            : 'bg-white/10 text-stone-300 hover:bg-white/15'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Size 소/중/대 */}
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'compact', label: '소' },
                      { id: 'standard', label: '중' },
                      { id: 'grand', label: '대' },
                    ] as { id: SizePreset; label: string }[]).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playClick();
                          setSizePreset(sz.id);
                        }}
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-medium transition ${
                          product.sizePreset === sz.id
                            ? 'bg-amber-300/90 text-stone-950'
                            : 'bg-white/10 text-stone-300 hover:bg-white/15'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Finish & Base Color Row */}
                <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
                  <div className="flex shrink-0 items-center gap-1">
                    {([
                      { id: 'kraft', label: '크라프트' },
                      { id: 'matte', label: '무광' },
                      { id: 'glossy', label: '유광' },
                      { id: 'metallic', label: '메탈릭' },
                    ] as { id: SurfaceFinish; label: string }[]).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playClick();
                          setSurfaceFinish(f.id);
                        }}
                        className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                          product.surfaceFinish === f.id
                            ? 'border border-amber-300/60 bg-amber-400/20 text-amber-200'
                            : 'bg-white/5 text-stone-300 hover:bg-white/15'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 pl-1">
                    {BASE_COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`기본 색상 ${hex}`}
                        onClick={() => {
                          soundEngine.playClick();
                          setBaseColor(hex);
                        }}
                        style={{ backgroundColor: hex }}
                        className={`h-5 w-5 rounded-full border transition ${
                          product.baseColor === hex
                            ? 'scale-110 border-amber-300 ring-2 ring-amber-300/50'
                            : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* SUB-STEP 2: VIRTUAL MATERIALS */}
            {workshopStep === 'materials' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {VIRTUAL_MATERIALS.map((mat, idx) => {
                  const selected = product.virtualMaterialIds.includes(mat.id);
                  return (
                    <button
                      key={mat.id}
                      type="button"
                      onClick={() => onTriggerMaterial(mat.id, idx)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95 ${
                        selected
                          ? 'border-amber-300/60 bg-white/15 text-white shadow-[0_0_12px_rgba(255,209,102,0.2)]'
                          : 'border-white/10 bg-white/5 text-stone-300 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shadow-sm"
                        style={{
                          backgroundColor: mat.color,
                          boxShadow: `0 0 8px ${mat.color}`,
                        }}
                      />
                      <span>{mat.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* SUB-STEP 3: FIREWORK DESIGN */}
            {workshopStep === 'design' && (
              <div className="flex flex-col gap-2">
                {/* 11 Multi-Color Dots incl. Rainbow */}
                <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 no-scrollbar">
                  {FIREWORK_COLORS.map((col) => {
                    const active = product.colors.includes(col.hex);
                    return (
                      <button
                        key={col.id}
                        type="button"
                        title={col.name}
                        aria-label={col.name}
                        onClick={() => {
                          soundEngine.playClick();
                          toggleColor(col.hex);
                        }}
                        style={{ background: col.swatch }}
                        className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition active:scale-90 ${
                          active
                            ? 'scale-105 border-white ring-2 ring-amber-300/75'
                            : 'border-white/25 opacity-80 hover:opacity-100'
                        }`}
                      >
                        {active && (
                          <Check
                            className={`h-3.5 w-3.5 ${
                              col.id === 'white' || col.id === 'yellow' || col.id === 'silver' || isRainbowColor(col.hex)
                                ? 'text-stone-950'
                                : 'text-white'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* 9 Pattern Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                  {FIREWORK_PATTERNS.map((pat) => {
                    const active = product.pattern === pat.id;
                    return (
                      <button
                        key={pat.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playClick();
                          if (pat.id === 'custom') {
                            setPattern('custom');
                            setDrawerOpen(true);
                          } else {
                            setPattern(pat.id);
                          }
                        }}
                        className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition active:scale-95 ${
                          active
                            ? 'bg-amber-400 text-stone-950'
                            : 'bg-white/10 text-stone-200 hover:bg-white/15'
                        }`}
                      >
                        {pat.id === 'custom' ? (
                          <PenTool className="h-3 w-3" />
                        ) : (
                          <span className="text-[11px]">{pat.symbol}</span>
                        )}
                        <span>{pat.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Floating Custom Pattern Drawing Modal */}
      <CustomPatternDrawer
        open={drawerOpen}
        initialPoints={product.customPatternPoints}
        onClose={() => setDrawerOpen(false)}
        onApply={(points) => setCustomPatternPoints(points)}
      />
    </>
  );
};
