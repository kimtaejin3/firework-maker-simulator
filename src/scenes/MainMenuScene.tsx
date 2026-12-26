import React, { useCallback, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import { Settings, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { AmbientSkyFireworks } from '../fireworks/FireworkEngine';
import { KoreanNightSeaBackdrop } from './KoreanNightSeaBackdrop';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';

export const MainMenuScene3D: React.FC = () => {
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const flashIntensityRef = useRef(0);
  const flashColorRef = useRef(new THREE.Color('#ffd15c'));
  const flashPositionRef = useRef(new THREE.Vector3(0, 21, -50));
  const { camera } = useThree();

  const handleFlashChange = useCallback((intensity: number, color: THREE.Color, position: THREE.Vector3) => {
    flashIntensityRef.current = intensity;
    flashColorRef.current.copy(color);
    flashPositionRef.current.copy(position);
  }, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    // Gentle cinematic seaside breathing drift
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, Math.sin(t * 0.14) * 1.4, 0.04);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, 4.2 + Math.sin(t * 0.22) * 0.18, 0.04);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, 10.5, 0.04);
    camera.lookAt(0, 12.5, -36);
  });

  return (
    <group>
      <color attach="background" args={['#030712']} />
      <ambientLight intensity={0.22} color="#8ab0e6" />
      <KoreanNightSeaBackdrop
        flashIntensityRef={flashIntensityRef}
        flashColorRef={flashColorRef}
        flashPositionRef={flashPositionRef}
        oceanStartZ={-4}
      />
      <AmbientSkyFireworks qualityTier={qualityTier} onFlashChange={handleFlashChange} />

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.34}
          intensity={qualityTier === 'low' ? 1.0 : 1.42}
          radius={0.74}
        />
      </EffectComposer>
    </group>
  );
};

interface MainMenuOverlayProps {
  onOpenSettings: () => void;
}

export const MainMenuOverlay: React.FC<MainMenuOverlayProps> = ({ onOpenSettings }) => {
  const startNewFirework = useFireworkStore((s) => s.startNewFirework);
  const setStage = useFireworkStore((s) => s.setStage);
  const collectionCount = useFireworkStore((s) => s.collection.length);
  const soundEnabled = useFireworkStore((s) => s.soundEnabled);
  const setSoundEnabled = useFireworkStore((s) => s.setSoundEnabled);

  const handleStart = () => {
    soundEngine.playClick();
    startNewFirework();
  };

  const handleCollection = () => {
    soundEngine.playClick();
    setStage('collection');
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) soundEngine.playClick();
  };

  return (
    <div className="theme-night pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-safe pt-safe pb-safe">
      {/* Top-right subtle icon actions */}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleToggleSound}
          aria-label={soundEnabled ? '사운드 끄기' : '사운드 켜기'}
          className="pointer-events-auto glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
        >
          {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-stone-400" />}
        </button>
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onOpenSettings();
          }}
          aria-label="설정"
          className="pointer-events-auto glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      {/* Center-bottom minimal title & primary CTA */}
      <div className="mx-auto flex w-full max-w-sm flex-col items-center pb-2 text-center animate-fade-in-up">
        <span className="mb-1.5 text-[10px] font-medium tracking-[0.38em] text-amber-200/75">
          FIREWORK MAKER
        </span>
        <h1 className="font-serif text-4xl font-semibold tracking-tight text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.8)] sm:text-5xl">
          폭죽 공방
        </h1>

        <button
          type="button"
          onClick={handleStart}
          className="pointer-events-auto mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 px-9 py-3.5 text-base font-semibold text-stone-950 shadow-[0_0_32px_rgba(251,191,36,0.45)] transition hover:brightness-105 active:scale-[0.97]"
        >
          <Sparkles className="h-4 w-4" />
          폭죽 만들기
        </button>

        <div className="mt-4 flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={handleCollection}
            className="pointer-events-auto rounded-full px-3.5 py-1.5 text-sm font-medium text-stone-200/90 transition hover:bg-white/10 hover:text-amber-200 active:scale-95"
          >
            내 컬렉션 ({collectionCount})
          </button>
        </div>

        <p className="mt-5 text-[11px] tracking-tight text-stone-400/75">
          가상 시뮬레이션 · 실제 제조 교육 도구가 아닙니다
        </p>
      </div>
    </div>
  );
};
