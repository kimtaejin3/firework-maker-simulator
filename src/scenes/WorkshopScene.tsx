import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  PenTool,
  SlidersHorizontal,
} from 'lucide-react';
import { FireworkModel3D, getFireworkSize } from '../components/FireworkModel3D';
import { MiniFireworkPreview } from '../fireworks/FireworkEngine';
import {
  MAT_TOP_Y,
  MaterialJarModel,
  WorkshopEnvironment3D,
  getJarPositions,
} from './WorkshopEnvironment3D';
import { CustomPatternDrawer } from '../components/CustomPatternDrawer';
import {
  FIREWORK_COLORS,
  FIREWORK_PATTERNS,
  FIREWORK_TYPE_INFO,
  FIREWORK_TYPE_ORDER,
  VIRTUAL_MATERIALS,
  isRainbowColor,
} from '../data/catalog';
import { useFireworkStore } from '../store/useFireworkStore';
import { getSmokePuffTexture } from '../utils/proceduralTextures';
import { soundEngine } from '../audio/soundEngine';
import type {
  SizePreset,
  SurfaceFinish,
  VirtualMaterialId,
  WorkshopStep,
} from '../types/firework';

const BASE_COLOR_SWATCHES = [
  { hex: '#C8A87E', name: '크라프트' },
  { hex: '#F3EFE6', name: '미색' },
  { hex: '#B81D24', name: '진홍' },
  { hex: '#10203D', name: '남색' },
  { hex: '#14452F', name: '짙은 초록' },
  { hex: '#121316', name: '검정' },
];

export interface PourEvent {
  id: number;
  jarIndex: number;
  color: string;
}

// 3D glowing swirl particle arc pouring from a tapped jar into the center firework
const MaterialPourSwirl: React.FC<{
  pour: PourEvent | null;
  jars: [number, number, number][];
  targetY: number;
}> = ({ pour, jars, targetY }) => {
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
    const jp = jars[pour.jarIndex] ?? jars[0];
    startPosRef.current.set(jp[0], jp[1] + 0.32, jp[2]);
    activeColorRef.current.set(pour.color);
    progressRef.current = 0;
    // Only a new pour restarts the arc, not a layout change
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      // Parabolic swirl arc from jar mouth to firework center
      const swirlAngle = t * Math.PI * 5 + i * 0.4;
      const swirlR = Math.sin(t * Math.PI) * 0.12;
      const x = THREE.MathUtils.lerp(sx, 0, t) + Math.cos(swirlAngle) * swirlR;
      const y = THREE.MathUtils.lerp(sy, targetY, t) + Math.sin(t * Math.PI) * 0.45;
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
        size={0.028}
        map={getSmokePuffTexture()}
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
    const targetY = position[1] + (selected ? 0.03 + Math.sin(t * 2.2 + index) * 0.01 : hovered ? 0.015 : 0);
    groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, targetY, 0.14);
    const targetScale = selected ? 1.08 : hovered ? 1.04 : 1.0;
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
      <MaterialJarModel color={color} glow={selected ? 0.9 : hovered ? 0.5 : 0.25} />
      {/* Finger-sized invisible hit area */}
      <mesh position={[0, 0.17, 0]} visible={false}>
        <cylinderGeometry args={[0.16, 0.16, 0.42, 12]} />
      </mesh>
      {selected && (
        <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.118, 0.13, 48]} />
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
  const jarPositions = getJarPositions(isPortrait);
  const { height, radius } = getFireworkSize(product.fireworkType, product.sizePreset);

  useFrame((_, delta) => {
    // Frame whatever is on the bench: the model, plus headroom for the live preview
    const isDesign = workshopStep === 'design';
    const headroom = !isDesign ? 0 : product.fireworkType === 'sparkler' ? 0.3 : 1;
    const subject = height + headroom;
    const jarsWidth = isPortrait ? 0.95 : workshopStep === 'materials' ? 1.75 : 1.2;
    const aspect = size.width / size.height;
    const halfFov = Math.tan(THREE.MathUtils.degToRad(23));
    const targetZ = Math.max(
      (subject * 0.72) / halfFov,
      workshopStep === 'materials' || !isPortrait ? jarsWidth / (halfFov * aspect) - 0.45 : 0,
      (radius * 1.5) / (halfFov * aspect),
      1.9,
    ) + 0.25;
    // Look below the middle of the subject so it clears the dock
    const lookY = subject * 0.5 - targetZ * halfFov * (isPortrait ? 0.16 : 0.14);
    const targetY = lookY + targetZ * (isDesign ? 0.16 : 0.24);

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
      <WorkshopEnvironment3D showJars={false} />

      {/* Center Interactive Firework on Workbench */}
      <group
        ref={rotatableRef}
        position={[0, MAT_TOP_Y, 0]}
        onPointerDown={handleModelPointerDown}
      >
        <FireworkModel3D product={product} wrapProgress={1} showMaterialShimmer showStand />
      </group>

      {/* 6 Direct 3D Virtual Material Jars along workbench left/right */}
      {VIRTUAL_MATERIALS.map((mat, idx) => (
        <MaterialJar3D
          key={mat.id}
          index={idx}
          position={jarPositions[idx]}
          color={mat.color}
          selected={product.virtualMaterialIds.includes(mat.id)}
          onSelect={() => onTriggerMaterial(mat.id, idx)}
        />
      ))}

      {/* Glowing Particle Swirl pouring from jar into firework */}
      <MaterialPourSwirl pour={pourEvent} jars={jarPositions} targetY={height * 0.6} />

      {/* Floating Live 3D Firework Preview right above firework during 'design' step */}
      {workshopStep === 'design' && (
        <MiniFireworkPreview product={product} position={[0, MAT_TOP_Y, 0]} />
      )}

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={1.05}
          intensity={qualityTier === 'low' ? 0.4 : 0.6}
          radius={0.6}
        />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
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
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-spark px-4 py-2 text-xs font-semibold text-stone-950 shadow-[0_0_20px_rgba(251,191,36,0.35)] transition hover:brightness-110 active:scale-95"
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
                          ? 'bg-spark text-stone-950 shadow-sm'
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
                  {workshopStep === 'materials' ? '유리병을 탭해 가상 재료 담기' : '드래그로 360° 회전'}
                </span>
              )}
            </div>

            {/* SUB-STEP 1: BODY */}
            {workshopStep === 'body' && (
              <div className="flex flex-col gap-2">
                {/* Six firework types in one thumb-scrollable strip */}
                <div className="-mx-2.5 flex items-center gap-1.5 overflow-x-auto px-2.5 no-scrollbar">
                  {FIREWORK_TYPE_ORDER.map((type) => {
                    const active = product.fireworkType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        aria-pressed={active}
                        onClick={(e) => {
                          soundEngine.playWoodPlace();
                          setFireworkType(type);
                          e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                        }}
                        className={`h-11 shrink-0 rounded-full px-2.5 text-[13px] font-semibold transition active:scale-95 ${
                          active
                            ? 'bg-spark text-stone-950'
                            : 'bg-black/25 text-ink hover:bg-black/35'
                        }`}
                      >
                        {FIREWORK_TYPE_INFO[type].name}
                      </button>
                    );
                  })}
                </div>

                {/* Finish & Base Color Row */}
                <div className="-mx-2.5 flex items-center gap-3 overflow-x-auto px-2.5 no-scrollbar">
                  <div className="flex shrink-0 items-center gap-1">
                    {([
                      { id: 'compact', label: '소' },
                      { id: 'standard', label: '중' },
                      { id: 'grand', label: '대' },
                    ] as { id: SizePreset; label: string }[]).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        aria-label={`크기 ${sz.label}`}
                        aria-pressed={product.sizePreset === sz.id}
                        onClick={() => {
                          soundEngine.playClick();
                          setSizePreset(sz.id);
                        }}
                        className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-medium transition ${
                          product.sizePreset === sz.id
                            ? 'bg-white/85 text-stone-950'
                            : 'bg-black/25 text-ink hover:bg-black/35'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>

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
                        className={`h-8 rounded-full px-3 text-[11px] transition ${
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
                    {BASE_COLOR_SWATCHES.map(({ hex, name }) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`종이 색상 ${name}`}
                        title={name}
                        onClick={() => {
                          soundEngine.playClick();
                          setBaseColor(hex);
                        }}
                        style={{ backgroundColor: hex }}
                        className={`h-7 w-7 rounded-full border transition ${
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
                      className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition active:scale-95 ${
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
                            ? 'bg-spark text-stone-950'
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
