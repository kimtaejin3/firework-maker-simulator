import React, { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Layers,
  Palette,
  RotateCcw,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { FireworkModel3D, getFireworkSize } from '../components/FireworkModel3D';
import { MAT_TOP_Y, WorkshopEnvironment3D } from './WorkshopEnvironment3D';
import {
  PACKAGING_FONTS,
  PACKAGING_TEMPLATES,
  STICKER_LIBRARY,
} from '../data/catalog';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';

const PRIMARY_SWATCHES = [
  '#C8A87E',
  '#F3EFE6',
  '#B81D24',
  '#10203D',
  '#14452F',
  '#121316',
  '#FFE8A3',
  '#E9D8FD',
];

const SECONDARY_SWATCHES = [
  '#D63A2F',
  '#1C4E80',
  '#FF8FAB',
  '#3B8C75',
  '#8C621B',
];

// Celebratory golden sparkle burst ring that plays briefly when wrap completes
const WrapCompleteSparkle: React.FC<{ burstKey: number; height: number; radius: number }> = ({
  burstKey,
  height,
  radius,
}) => {
  const ringRef = useRef<THREE.Mesh>(null);
  const progressRef = useRef(2);

  useEffect(() => {
    if (burstKey > 0) progressRef.current = 0;
  }, [burstKey]);

  useFrame((_, delta) => {
    const mesh = ringRef.current;
    if (!mesh) return;
    if (progressRef.current >= 1) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    progressRef.current += Math.min(delta, 0.05) * 1.65;
    const p = Math.min(1, progressRef.current);
    const scale = (radius + 0.08) * (1 + p * 0.9);
    mesh.scale.set(scale, scale, 1);
    mesh.position.y = height * (0.1 + p * 0.9);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = (1 - p) * 0.9;
  });

  return (
    <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.97, 1, 72]} />
      <meshBasicMaterial
        color="#ffe28a"
        transparent
        opacity={0}
        side={THREE.DoubleSide}
        toneMapped={false}
      />
    </mesh>
  );
};

interface PackagingScene3DProps {
  rotationYRef: React.MutableRefObject<number>;
  wrapSparkleKey: number;
}

export const PackagingScene3D: React.FC<PackagingScene3DProps> = ({
  rotationYRef,
  wrapSparkleKey,
}) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const wrapProgress = useFireworkStore((s) => s.wrapProgress);
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const { camera, size } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const isPortrait = size.height > size.width;
  const { height, radius } = getFireworkSize(product.fireworkType, product.sizePreset);

  useFrame(() => {
    // Camera focused smoothly down onto the workbench packaging mat
    const lookY = height * 0.5 - (isPortrait ? height * 0.1 + 0.06 : 0.04);
    const targetZ = Math.max(height * 1.75, radius * (isPortrait ? 6.6 : 4), 1.6) + (isPortrait ? 0.7 : 0.45);
    const targetY = lookY + targetZ * 0.27;
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, 0.08);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 0.08);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, 0.08);
    camera.lookAt(0, lookY, 0);

    if (groupRef.current) {
      // Three-quarter view shows bare kraft behind the sheet; the front turns to face us as it closes
      const targetRot = wrapProgress < 0.99 ? -0.62 * (1 - wrapProgress) : rotationYRef.current;
      groupRef.current.rotation.y = THREE.MathUtils.lerp(
        groupRef.current.rotation.y,
        targetRot,
        0.16,
      );
    }
  });

  return (
    <group>
      <WorkshopEnvironment3D />

      <group ref={groupRef} position={[0, MAT_TOP_Y, 0]}>
        <FireworkModel3D
          product={product}
          wrapProgress={wrapProgress}
          showStand
        />
        <WrapCompleteSparkle burstKey={wrapSparkleKey} height={height} radius={radius} />
      </group>

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={1.05}
          intensity={qualityTier === 'low' ? 0.4 : 0.6}
          radius={0.55}
        />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </group>
  );
};

interface PackagingOverlayProps {
  rotationYRef: React.MutableRefObject<number>;
  onWrapSparkle: () => void;
}

type PackTab = 'preset' | 'decorate' | 'wrap';

export const PackagingOverlay: React.FC<PackagingOverlayProps> = ({
  rotationYRef,
  onWrapSparkle,
}) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const wrapProgress = useFireworkStore((s) => s.wrapProgress);
  const setWrapProgress = useFireworkStore((s) => s.setWrapProgress);
  const completeWrap = useFireworkStore((s) => s.completeWrap);
  const resetWrap = useFireworkStore((s) => s.resetWrap);
  const applyPackagingTemplate = useFireworkStore((s) => s.applyPackagingTemplate);
  const updatePackaging = useFireworkStore((s) => s.updatePackaging);
  const addSticker = useFireworkStore((s) => s.addSticker);
  const setStage = useFireworkStore((s) => s.setStage);

  const [tab, setTab] = useState<PackTab>('preset');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragActiveRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartWrapRef = useRef(0);
  const dragStartRotRef = useRef(0);
  const completedRef = useRef(wrapProgress >= 0.99);

  useEffect(() => {
    completedRef.current = wrapProgress >= 0.99;
  }, [wrapProgress]);

  const applyWrapValue = (next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    if (clamped >= 0.92 && !completedRef.current) {
      completedRef.current = true;
      completeWrap();
      soundEngine.playStickerPop();
      soundEngine.playInspectComplete();
      onWrapSparkle();
      return;
    }
    setWrapProgress(clamped);
    soundEngine.playPaperWrapTick(clamped);
  };

  // Direct on-canvas horizontal drag: wraps paper when unwrapped, rotates firework when wrapped
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragActiveRef.current = true;
    dragStartXRef.current = e.clientX;
    dragStartWrapRef.current = wrapProgress;
    dragStartRotRef.current = rotationYRef.current;
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragActiveRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (wrapProgress < 0.99) {
      // Smoothly map horizontal swipe (~220px) to 0..1 wrap progress
      applyWrapValue(dragStartWrapRef.current + dx / 220);
    } else {
      rotationYRef.current = dragStartRotRef.current + dx * 0.012;
    }
  };

  const handleStagePointerUp = () => {
    dragActiveRef.current = false;
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        soundEngine.playStickerPop();
        updatePackaging({ customImage: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCycleFont = () => {
    soundEngine.playClick();
    const curIdx = PACKAGING_FONTS.findIndex((f) => f.value === product.packagingDesign.fontFamily);
    const nextFont = PACKAGING_FONTS[(curIdx + 1) % PACKAGING_FONTS.length];
    updatePackaging({ fontFamily: nextFont.value });
  };

  const handleAddSticker = (emoji: string, label: string) => {
    soundEngine.playStickerPop();
    const count = product.packagingDesign.stickers.length;
    const slots = [
      { x: 0.34, y: 0.25 },
      { x: 0.66, y: 0.25 },
      { x: 0.31, y: 0.68 },
      { x: 0.69, y: 0.68 },
      { x: 0.5, y: 0.2 },
    ];
    const slot = slots[count % slots.length];
    addSticker({
      emoji,
      label,
      x: slot.x + (Math.random() - 0.5) * 0.04,
      y: slot.y + (Math.random() - 0.5) * 0.04,
      scale: 0.92,
      rotation: Math.round((Math.random() - 0.5) * 20),
    });
  };

  const goInspection = () => {
    if (wrapProgress < 0.99) {
      completeWrap();
    }
    soundEngine.playClick();
    setStage('inspection');
  };

  const activeFontName =
    PACKAGING_FONTS.find((f) => f.value === product.packagingDesign.fontFamily)?.name ?? '폰트';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-safe pt-safe pb-safe">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            setStage('workshop');
          }}
          aria-label="제작으로 돌아가기"
          className="pointer-events-auto glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="glass-pill flex items-center gap-2 rounded-full px-3.5 py-1.5">
          {['제작', '포장', '검사', '발사'].map((label, idx) => (
            <div key={label} className="flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  idx === 1
                    ? 'bg-amber-300 shadow-[0_0_8px_#fcd34d]'
                    : idx < 1
                      ? 'bg-amber-300/55'
                      : 'bg-white/25'
                }`}
              />
              {idx === 1 && <span className="text-[11px] font-medium text-amber-200">{label}</span>}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={goInspection}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-spark px-4 py-2 text-xs font-semibold text-stone-950 shadow-[0_0_20px_rgba(251,191,36,0.35)] transition hover:brightness-110 active:scale-95"
        >
          검사하기
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Interactive Center Gesture Zone (direct drag-to-wrap or spin) */}
      <div
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        className="pointer-events-auto relative flex flex-1 touch-none flex-col items-center justify-end pb-3 cursor-grab active:cursor-grabbing"
      >
        {wrapProgress < 0.99 ? (
          <div className="glass-pill inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium text-amber-200 animate-pulse-soft">
            <span>밀어서 포장지 감기 →</span>
            <span className="tabular-nums text-[11px] text-amber-300/80">
              {Math.round(wrapProgress * 100)}%
            </span>
          </div>
        ) : (
          <div className="rounded-full bg-black/30 px-3 py-1 text-[11px] text-stone-300/80 backdrop-blur-sm">
            포장 완료 · 좌우로 돌려 확인하세요
          </div>
        )}
      </div>

      {/* Bottom Minimal Glass Dock */}
      <div className="pointer-events-auto mx-auto w-full max-w-lg glass-pill rounded-[24px] p-2.5">
        {/* 3 Compact Icon Tabs */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-full bg-white/5 p-0.5">
            {([
              { id: 'preset', label: '프리셋', Icon: Palette },
              { id: 'decorate', label: '꾸미기', Icon: Sparkles },
              { id: 'wrap', label: '감기', Icon: Layers },
            ] as const).map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setTab(id);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-spark text-stone-950'
                      : 'text-stone-300 hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {label}
                </button>
              );
            })}
          </div>

          {wrapProgress < 0.99 && (
            <button
              type="button"
              onClick={() => applyWrapValue(1)}
              className="rounded-full bg-amber-400/20 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-400/30 active:scale-95"
            >
              한 번에 감기
            </button>
          )}
        </div>

        {/* TAB 1: PACKAGING PRESET SWATCH CHIPS */}
        {tab === 'preset' && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {PACKAGING_TEMPLATES.map((tpl) => {
              const active = product.packagingDesign.templateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playPaperUnfold();
                    applyPackagingTemplate(tpl.id);
                  }}
                  className={`flex h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition active:scale-95 ${
                    active
                      ? 'border-amber-300/75 bg-white/15 text-white'
                      : 'border-white/10 bg-white/5 text-stone-300 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="flex h-4 w-4 overflow-hidden rounded-full border border-white/30"
                    style={{
                      background: `linear-gradient(135deg, ${tpl.backgroundColor} 55%, ${tpl.secondaryColor} 55%)`,
                    }}
                  />
                  <span>{tpl.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 2: DECORATE (Name, Brand, Colors, Font, Stickers, Photo) */}
        {tab === 'decorate' && (
          <div className="flex flex-col gap-2">
            {/* Inline Name & Brand Inputs */}
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                maxLength={22}
                value={product.packagingDesign.productName}
                onChange={(e) => updatePackaging({ productName: e.target.value })}
                placeholder="이름 (선택)"
                aria-label="제품 이름"
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white placeholder-stone-400 outline-none focus:border-amber-300/60"
              />
              <input
                type="text"
                maxLength={22}
                value={product.packagingDesign.brandName}
                onChange={(e) => updatePackaging({ brandName: e.target.value })}
                placeholder="브랜드 (선택)"
                aria-label="브랜드 이름"
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white placeholder-stone-400 outline-none focus:border-amber-300/60"
              />
            </div>

            {/* Color Dots + Font Toggle + Photo Upload */}
            <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
              <div className="flex shrink-0 items-center gap-1">
                {PRIMARY_SWATCHES.map((hex) => (
                  <button
                    key={`p-${hex}`}
                    type="button"
                    aria-label={`배경색 ${hex}`}
                    onClick={() => {
                      soundEngine.playClick();
                      updatePackaging({ backgroundColor: hex });
                    }}
                    style={{ backgroundColor: hex }}
                    className={`h-5 w-5 rounded-full border transition ${
                      product.packagingDesign.backgroundColor === hex
                        ? 'scale-110 border-amber-300 ring-1 ring-amber-300'
                        : 'border-white/25'
                    }`}
                  />
                ))}
                <span className="mx-0.5 h-3.5 w-px bg-white/15" />
                {SECONDARY_SWATCHES.map((hex) => (
                  <button
                    key={`s-${hex}`}
                    type="button"
                    aria-label={`포인트색 ${hex}`}
                    onClick={() => {
                      soundEngine.playClick();
                      updatePackaging({ secondaryColor: hex });
                    }}
                    style={{ backgroundColor: hex }}
                    className={`h-4 w-4 rounded-full border transition ${
                      product.packagingDesign.secondaryColor === hex
                        ? 'scale-110 border-white ring-1 ring-amber-300'
                        : 'border-white/25'
                    }`}
                  />
                ))}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={handleCycleFont}
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-stone-200 transition hover:bg-white/15 active:scale-95"
                >
                  <Type className="h-3 w-3 text-amber-300" />
                  {activeFontName.split(' ')[0]}
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
                {product.packagingDesign.customImage ? (
                  <button
                    type="button"
                    onClick={() => updatePackaging({ customImage: null })}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-500/25 px-2.5 py-1 text-[11px] text-rose-200"
                  >
                    <X className="h-3 w-3" />
                    사진 제거
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-stone-200 transition hover:bg-white/15 active:scale-95"
                  >
                    <ImagePlus className="h-3 w-3 text-amber-300" />
                    사진 올리기
                  </button>
                )}
              </div>
            </div>

            {/* Tap-to-Add Sticker Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {STICKER_LIBRARY.map((stk) => (
                <button
                  key={stk.id}
                  type="button"
                  title={stk.label}
                  onClick={() => handleAddSticker(stk.emoji, stk.label)}
                  className="flex h-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 px-2.5 text-xs text-stone-100 transition hover:bg-white/15 active:scale-90"
                >
                  {stk.emoji}
                </button>
              ))}
              {product.packagingDesign.stickers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    updatePackaging({ stickers: [] });
                  }}
                  className="shrink-0 rounded-full bg-white/5 px-2.5 py-1 text-[10px] text-stone-400 hover:text-stone-200"
                >
                  초기화
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: WRAP SLIDER & RE-WRAP */}
        {tab === 'wrap' && (
          <div className="flex items-center gap-3 px-1 py-1">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={wrapProgress}
              onChange={(e) => applyWrapValue(parseFloat(e.target.value))}
              aria-label="포장지 감기 정도"
              className="fw-slider flex-1"
            />
            <span className="w-10 text-right text-xs font-medium tabular-nums text-amber-200">
              {Math.round(wrapProgress * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                soundEngine.playPaperUnfold();
                completedRef.current = false;
                rotationYRef.current = 0;
                resetWrap();
              }}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs text-stone-200 transition hover:bg-white/15 active:scale-95"
            >
              <RotateCcw className="h-3 w-3" />
              다시 감기
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
