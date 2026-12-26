import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import {
  ArrowLeft,
  Camera,
  Eye,
  EyeOff,
  Flame,
  Gauge,
  MapPin,
  RotateCcw,
  Sparkles,
  Square,
  Video,
  VideoOff,
} from 'lucide-react';
import { FireworkEngine } from '../fireworks/FireworkEngine';
import { FireworkModel3D } from '../components/FireworkModel3D';
import { KoreanNightSeaBackdrop } from './KoreanNightSeaBackdrop';
import { getCoastalSandTextures } from '../utils/proceduralTextures';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';
import type { CameraMode } from '../types/firework';

const LAUNCH_ORIGIN: [number, number, number] = [0, 0.04, -3.2];

const CAMERA_MODE_LABELS: Record<CameraMode, string> = {
  firstPerson: '1인칭',
  free: '자유',
  track: '추적',
  cinematic: '시네마틱',
};

const CAMERA_ORDER: CameraMode[] = ['firstPerson', 'free', 'track', 'cinematic'];

interface NightBeachScene3DProps {
  launchTrigger: number;
  onPlaceFirework: () => void;
  onPeakBurstCapture: () => void;
  onSequenceComplete: () => void;
}

export const NightBeachScene3D: React.FC<NightBeachScene3DProps> = ({
  launchTrigger,
  onPlaceFirework,
  onPeakBurstCapture,
  onSequenceComplete,
}) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const launchState = useFireworkStore((s) => s.launchState);
  const cameraMode = useFireworkStore((s) => s.cameraMode);
  const slowMotion = useFireworkStore((s) => s.slowMotion);
  const stage = useFireworkStore((s) => s.stage);

  const sandTex = useMemo(() => getCoastalSandTextures(), []);
  const { camera, size } = useThree();
  const isPortrait = size.height > size.width;

  const flashIntensityRef = useRef(0);
  const flashColorRef = useRef(new THREE.Color('#ffd15c'));
  const flashLightRef = useRef<THREE.PointLight>(null);
  const ambientFlashRef = useRef<THREE.AmbientLight>(null);
  const padRingRef = useRef<THREE.Mesh>(null);
  const fireworkGroupRef = useRef<THREE.Group>(null);
  const dropProgressRef = useRef(0);
  const rocketLiftoffRef = useRef(0);
  const apexTargetRef = useRef(new THREE.Vector3(0, 21, -20));
  const lookTargetRef = useRef(new THREE.Vector3(0, 1.2, -3.2));
  const desiredPosRef = useRef(new THREE.Vector3(0, 2.75, 2.8));
  const desiredLookRef = useRef(new THREE.Vector3(0, 0.25, -3.2));

  useEffect(() => {
    if (launchState === 'placing') {
      dropProgressRef.current = 0;
      rocketLiftoffRef.current = 0;
    } else if (launchState === 'ready') {
      rocketLiftoffRef.current = 0;
    } else if (launchState === 'launching') {
      rocketLiftoffRef.current = 0;
    }
  }, [launchState, launchTrigger]);

  const handleFlashChange = useCallback((intensity: number, color: THREE.Color) => {
    flashIntensityRef.current = intensity;
    flashColorRef.current.copy(color);
  }, []);

  const handleApexReached = useCallback(
    (pos: THREE.Vector3) => {
      apexTargetRef.current.copy(pos);
      onPeakBurstCapture();
    },
    [onPeakBurstCapture],
  );

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;

    // 1. Dynamic firework flash illuminating beach sand & environment (restrained so sky stays deep midnight)
    const fi = Math.min(flashIntensityRef.current, 1.2);
    if (flashLightRef.current) {
      flashLightRef.current.intensity = fi * 52;
      flashLightRef.current.color.copy(flashColorRef.current);
    }
    if (ambientFlashRef.current) {
      ambientFlashRef.current.intensity = 0.20 + Math.min(fi, 1.0) * 0.14;
    }

    // 2. Pulsing launch pad ring during 'placing'
    if (padRingRef.current) {
      const pulse = 1 + Math.sin(t * 3.4) * 0.08;
      padRingRef.current.scale.set(pulse, pulse, 1);
    }

    // 3. Firework drop animation on sand & rocket liftoff
    if (fireworkGroupRef.current) {
      if (launchState === 'placing') {
        fireworkGroupRef.current.visible = false;
      } else {
        fireworkGroupRef.current.visible = true;
        if (dropProgressRef.current < 1) {
          dropProgressRef.current = Math.min(1, dropProgressRef.current + dt * 3.6);
          const p = dropProgressRef.current;
          // Crisp gravity drop with tiny sand bounce
          const eased = 1 - Math.pow(1 - p, 3);
          const bounce = p > 0.78 ? Math.sin(((p - 0.78) / 0.22) * Math.PI) * 0.08 : 0;
          fireworkGroupRef.current.position.y = LAUNCH_ORIGIN[1] + (1 - eased) * 1.9 + bounce;
        } else if (launchState === 'launching' && product.fireworkType === 'rocket') {
          rocketLiftoffRef.current += dt * (slowMotion ? 0.35 : 1);
          if (rocketLiftoffRef.current > 0.35) {
            fireworkGroupRef.current.visible = false;
          } else {
            fireworkGroupRef.current.position.y =
              LAUNCH_ORIGIN[1] + rocketLiftoffRef.current * rocketLiftoffRef.current * 45;
          }
        } else {
          fireworkGroupRef.current.position.y = LAUNCH_ORIGIN[1];
        }
      }
    }

    // 4. Camera Choreography (skipped when user is freely orbiting in 'free' mode)
    if (cameraMode === 'free' && launchState !== 'placing') {
      return;
    }

    const portraitDistBoost = isPortrait ? 1.24 : 1.0;

    if (launchState === 'placing') {
      desiredPosRef.current.set(0, 2.75, isPortrait ? 3.8 : 2.6);
      desiredLookRef.current.set(0, 0.2, LAUNCH_ORIGIN[2]);
    } else if (cameraMode === 'cinematic') {
      const angle = t * 0.22;
      const radius = 26 * portraitDistBoost;
      desiredPosRef.current.set(
        Math.sin(angle) * radius * 0.72,
        4.4 + Math.sin(t * 0.35) * 1.1,
        Math.cos(angle) * 6 + 24 * portraitDistBoost,
      );
      const aimY =
        product.fireworkType === 'fountain'
          ? 5.2
          : launchState === 'countdown' ||
              launchState === 'launching' ||
              launchState === 'finished' ||
              stage === 'result'
            ? 17.8
            : 11.5;
      desiredLookRef.current.set(0, aimY, -28.0);
    } else if (cameraMode === 'track') {
      desiredPosRef.current.set(2.8, 4.0, isPortrait ? 36.0 : 27.0);
      const aim =
        launchState === 'launching'
          ? apexTargetRef.current
          : new THREE.Vector3(0, product.fireworkType === 'fountain' ? 4.5 : 14.5, -24.0);
      desiredLookRef.current.copy(aim);
    } else {
      // 'firstPerson' coastal framing:
      // Lower third: dark coastal ocean reflection + distant Korean city skyline & bridge
      // Upper two-thirds: full dramatic firework burst filling the deep midnight sky
      if (product.fireworkType === 'fountain') {
        desiredPosRef.current.set(0, isPortrait ? 2.5 : 2.2, isPortrait ? 13.5 : 10.2);
        desiredLookRef.current.set(0, 4.4, -14.0);
      } else {
        const isShowActive =
          launchState === 'countdown' ||
          launchState === 'launching' ||
          launchState === 'finished' ||
          stage === 'result';
        const camY = isPortrait ? (isShowActive ? 4.4 : 4.2) : isShowActive ? 3.8 : 3.6;
        const camZ = isPortrait ? (isShowActive ? 38.0 : 34.0) : isShowActive ? 28.0 : 25.5;
        const lookY = isPortrait ? (isShowActive ? 19.2 : 14.5) : isShowActive ? 17.5 : 13.0;
        desiredPosRef.current.set(0, camY, camZ);
        desiredLookRef.current.set(0, lookY, -35.0);
      }
    }

    const lerpSpeed = Math.min(1, dt * 3.2);
    camera.position.lerp(desiredPosRef.current, lerpSpeed);
    lookTargetRef.current.lerp(desiredLookRef.current, lerpSpeed);
    camera.lookAt(lookTargetRef.current);
  });

  return (
    <group>
      <color attach="background" args={['#030712']} />

      {/* Moonlight + Dynamic Firework Sky Flash */}
      <ambientLight ref={ambientFlashRef} intensity={0.20} color="#8fb4e8" />
      <directionalLight position={[20, 26, -32]} intensity={0.62} color="#c9ddff" />
      <pointLight
        ref={flashLightRef}
        position={[0, 22, -18]}
        intensity={0}
        distance={140}
        decay={1.4}
        color="#ffd15c"
      />

      {/* Starry Sky, Moon, GLSL Ocean & Distant Korean Coastal Skyline */}
      <KoreanNightSeaBackdrop
        flashIntensityRef={flashIntensityRef}
        flashColorRef={flashColorRef}
        oceanStartZ={-7.2}
      />

      {/* Textured Dark Coastal Sand Beach Foreground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 42.8]} receiveShadow>
        <planeGeometry args={[240, 100, 24, 16]} />
        <meshStandardMaterial
          map={sandTex.map}
          roughnessMap={sandTex.roughnessMap}
          bumpMap={sandTex.bumpMap}
          bumpScale={0.04}
          roughness={0.92}
          metalness={0.04}
        />
      </mesh>

      {/* Subtle Glowing Circular Launch Pad Marker on the Sand */}
      <group position={[LAUNCH_ORIGIN[0], 0.025, LAUNCH_ORIGIN[2]]}>
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            if (launchState === 'placing') {
              onPlaceFirework();
            }
          }}
          onPointerOver={() => {
            if (launchState === 'placing') document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            document.body.style.cursor = 'auto';
          }}
        >
          <circleGeometry args={[1.15, 48]} />
          <meshBasicMaterial
            color="#ffd15c"
            transparent
            opacity={launchState === 'placing' ? 0.14 : 0.04}
            depthWrite={false}
          />
        </mesh>

        <mesh ref={padRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
          <ringGeometry args={[0.88, 0.98, 48]} />
          <meshBasicMaterial
            color={launchState === 'placing' ? '#ffd15c' : '#8ab8ff'}
            transparent
            opacity={launchState === 'placing' ? 0.85 : 0.22}
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Placed 3D Firework on the Beach Sand */}
      <group ref={fireworkGroupRef} position={[LAUNCH_ORIGIN[0], LAUNCH_ORIGIN[1], LAUNCH_ORIGIN[2]]}>
        <FireworkModel3D product={product} wrapProgress={1} showMaterialShimmer={false} />
      </group>

      {/* GPU Firework Particle Show Engine */}
      <FireworkEngine
        product={product}
        launchTrigger={launchTrigger}
        qualityTier={qualityTier}
        slowMotion={slowMotion}
        origin={[LAUNCH_ORIGIN[0], LAUNCH_ORIGIN[1] + 0.25, LAUNCH_ORIGIN[2]]}
        seawardDrift={-16.8}
        enableAudio
        onFlashChange={handleFlashChange}
        onApexReached={handleApexReached}
        onSequenceComplete={onSequenceComplete}
      />

      {cameraMode === 'free' && launchState !== 'placing' && (
        <OrbitControls
          makeDefault
          target={[0, product.fireworkType === 'fountain' ? 4.5 : 17, -18]}
          enablePan={false}
          enableDamping
          dampingFactor={0.07}
          minDistance={6}
          maxDistance={60}
          maxPolarAngle={Math.PI * 0.49}
        />
      )}

      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.30}
          intensity={qualityTier === 'low' ? 1.05 : 1.48}
          radius={0.76}
        />
      </EffectComposer>
    </group>
  );
};

interface NightBeachOverlayProps {
  countdownNumber: number | null;
  onPlaceFirework: () => void;
  onStartCountdown: () => void;
  onRelaunch: () => void;
  onOpenResult: () => void;
  canvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
}

export const NightBeachOverlay: React.FC<NightBeachOverlayProps> = ({
  countdownNumber,
  onPlaceFirework,
  onStartCountdown,
  onRelaunch,
  onOpenResult,
  canvasRef,
}) => {
  const launchState = useFireworkStore((s) => s.launchState);
  const cameraMode = useFireworkStore((s) => s.cameraMode);
  const setCameraMode = useFireworkStore((s) => s.setCameraMode);
  const slowMotion = useFireworkStore((s) => s.slowMotion);
  const setSlowMotion = useFireworkStore((s) => s.setSlowMotion);
  const uiHidden = useFireworkStore((s) => s.uiHidden);
  const setUiHidden = useFireworkStore((s) => s.setUiHidden);
  const setStage = useFireworkStore((s) => s.setStage);
  const product = useFireworkStore((s) => s.currentProduct);

  const [recording, setRecording] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const supportsRecording =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

  // Stop any active recording cleanly on unmount
  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const handleCycleCamera = () => {
    soundEngine.playClick();
    const idx = CAMERA_ORDER.indexOf(cameraMode);
    setCameraMode(CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length]);
  };

  const handleSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    soundEngine.playClick();
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(product.name || 'firework').replace(/\s+/g, '_')}.png`;
      a.click();
      showToast('스냅샷을 저장했습니다');
    } catch {
      showToast('스냅샷 저장에 실패했습니다');
    }
  };

  const handleToggleRecord = () => {
    if (!supportsRecording) {
      showToast('이 브라우저에서는 녹화가 지원되지 않습니다');
      return;
    }

    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(product.name || 'firework').replace(/\s+/g, '_')}.webm`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        showToast('영상을 저장했습니다');
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      soundEngine.playClick();
      showToast('화면 녹화 중...');
    } catch {
      showToast('녹화를 시작할 수 없습니다');
    }
  };

  // Minimal corner restore button when UI is hidden (Reels/Shorts capture mode)
  if (uiHidden) {
    return (
      <div className="pointer-events-none fixed inset-0 z-10 flex items-start justify-end px-safe pt-safe">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            setUiHidden(false);
          }}
          aria-label="UI 보이기"
          className="pointer-events-auto glass-pill flex h-9 w-9 items-center justify-center rounded-full text-stone-300/75 opacity-60 transition hover:opacity-100"
        >
          <Eye className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-safe pt-safe pb-safe">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            setStage('inspection');
          }}
          aria-label="검사로 돌아가기"
          className="pointer-events-auto glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        {/* Minimal Floating Utility Pills */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {launchState !== 'placing' && (
            <>
              <button
                type="button"
                onClick={handleCycleCamera}
                className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-medium text-stone-200 transition hover:bg-white/15 active:scale-95"
              >
                <Camera className="h-3.5 w-3.5 text-amber-300" />
                {CAMERA_MODE_LABELS[cameraMode]}
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setSlowMotion(!slowMotion);
                }}
                aria-label="슬로모션"
                className={`glass-pill inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-medium transition active:scale-95 ${
                  slowMotion
                    ? 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                    : 'text-stone-200 hover:bg-white/15'
                }`}
              >
                <Gauge className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">슬로모션</span>
                <span className="sm:hidden">0.35x</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleSnapshot}
            aria-label="스냅샷 저장"
            title="스냅샷 (PNG)"
            className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
          >
            <Camera className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleToggleRecord}
            disabled={!supportsRecording}
            aria-label="화면 녹화"
            title={supportsRecording ? '녹화 (WebM)' : '이 브라우저에서는 녹화가 지원되지 않습니다'}
            className={`glass-pill flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-35 ${
              recording
                ? 'border-rose-400/70 bg-rose-500/30 text-rose-200'
                : 'text-stone-200 hover:bg-white/15'
            }`}
          >
            {recording ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : supportsRecording ? (
              <Video className="h-4 w-4" />
            ) : (
              <VideoOff className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setUiHidden(true);
            }}
            aria-label="UI 숨기기"
            title="UI 숨기기"
            className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
          >
            <EyeOff className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Crisp 3-2-1 Countdown Center Overlay */}
      {launchState === 'countdown' && countdownNumber !== null && (
        <div className="flex flex-1 items-center justify-center">
          <div
            key={countdownNumber}
            className="font-serif text-8xl font-bold text-amber-200 drop-shadow-[0_0_38px_rgba(251,191,36,0.8)] animate-countdown"
          >
            {countdownNumber}
          </div>
        </div>
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="mx-auto mb-2 glass-pill rounded-full px-4 py-1.5 text-xs font-medium text-amber-100 animate-fade-in-up">
          {toast}
        </div>
      )}

      {/* Bottom Launch Flow Action Pill */}
      <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-2 pb-2">
        {launchState === 'placing' && (
          <>
            <span className="rounded-full bg-black/35 px-3 py-1 text-xs text-stone-200/90 backdrop-blur-sm">
              모래 위 발사 패드를 탭하세요
            </span>
            <button
              type="button"
              onClick={onPlaceFirework}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-7 py-3 text-sm font-semibold text-stone-950 shadow-[0_0_26px_rgba(251,191,36,0.45)] transition hover:brightness-105 active:scale-95"
            >
              <MapPin className="h-4 w-4" />
              여기에 배치
            </button>
          </>
        )}

        {launchState === 'ready' && (
          <button
            type="button"
            onClick={onStartCountdown}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 px-10 py-3.5 text-base font-bold text-white shadow-[0_0_36px_rgba(249,115,22,0.6)] transition hover:brightness-110 active:scale-95"
          >
            <Flame className="h-5 w-5" />
            발사
          </button>
        )}

        {launchState === 'finished' && (
          <div className="pointer-events-auto flex items-center gap-2 animate-fade-in-up">
            <button
              type="button"
              onClick={onRelaunch}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-medium text-stone-100 transition hover:bg-white/15 active:scale-95"
            >
              <RotateCcw className="h-4 w-4" />
              다시 발사
            </button>
            <button
              type="button"
              onClick={onOpenResult}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-6 py-2.5 text-sm font-semibold text-stone-950 shadow-[0_0_26px_rgba(251,191,36,0.45)] transition hover:brightness-105 active:scale-95"
            >
              <Sparkles className="h-4 w-4" />
              결과 보기
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
