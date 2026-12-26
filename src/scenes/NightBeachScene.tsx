import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls, useGLTF } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import { GroundContactShadows } from '../components/GroundContactShadows';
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
import { FireworkModel3D, getFireworkSize } from '../components/FireworkModel3D';
import { KoreanNightSeaBackdrop } from './KoreanNightSeaBackdrop';
import { getCoastalSandTextures } from '../utils/proceduralTextures';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';
import { getProductDisplayName } from '../data/catalog';
import type { CameraMode, FireworkType } from '../types/firework';

const LAUNCH_ORIGIN: [number, number, number] = [0, 0.02, -3.2];
const OCEAN_START_Z = -7.2;

const MORTAR_URL = '/models/launch_mortar.glb';
useGLTF.preload(MORTAR_URL, false, false);
/** Sized so the shell's 0.35 m radius slides into the bore */
const MORTAR_SCALE = 1.5;
const MORTAR_HEIGHT = 1.15 * MORTAR_SCALE;
/** The rocket's stick is pushed into the sand */
const ROCKET_SINK = 0.24;

const isGroundType = (type: FireworkType) => type === 'fountain' || type === 'sparkler';

const LaunchMortar: React.FC<{ scale: number }> = ({ scale }) => {
  const { scene } = useGLTF(MORTAR_URL, false, false);
  const mortar = useMemo(() => {
    const root = scene.clone(true);
    root.traverse((obj) => {
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
    return root;
  }, [scene]);
  return <primitive object={mortar} scale={MORTAR_SCALE * scale} dispose={null} />;
};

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
  launchTrigger: launchCount,
  onPlaceFirework,
  onPeakBurstCapture,
  onSequenceComplete,
}) => {
  // The count carries over between visits; only launches made during this one may fire
  const [countOnArrival] = useState(launchCount);
  const launchTrigger = launchCount - countOnArrival;
  const product = useFireworkStore((s) => s.currentProduct);
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const launchState = useFireworkStore((s) => s.launchState);
  const cameraMode = useFireworkStore((s) => s.cameraMode);
  const slowMotion = useFireworkStore((s) => s.slowMotion);
  const stage = useFireworkStore((s) => s.stage);

  const sandTex = useMemo(() => getCoastalSandTextures(), []);
  const { camera, size } = useThree();
  const isPortrait = size.height > size.width;

  const type = product.fireworkType;
  const { scale: sizeScale, height: modelHeight, emitY } = getFireworkSize(type, product.sizePreset);

  // Resting height of the model on the sand (the shell sits in the mortar mouth)
  const restY =
    LAUNCH_ORIGIN[1] +
    (type === 'shell' ? (MORTAR_HEIGHT - 0.36) * sizeScale : type === 'rocket' ? -ROCKET_SINK : 0);
  const launchY =
    LAUNCH_ORIGIN[1] +
    (type === 'shell' ? MORTAR_HEIGHT * sizeScale : type === 'rocket' ? emitY - ROCKET_SINK : emitY);

  const padLightTarget = useMemo(() => {
    const target = new THREE.Object3D();
    target.position.set(LAUNCH_ORIGIN[0], 0.6, LAUNCH_ORIGIN[2]);
    return target;
  }, []);

  const flashIntensityRef = useRef(0);
  const flashColorRef = useRef(new THREE.Color('#ffd15c'));
  const flashPositionRef = useRef(new THREE.Vector3(0, 21, -20));
  const flashLightRef = useRef<THREE.PointLight>(null);
  const ambientFlashRef = useRef<THREE.HemisphereLight>(null);
  const padRingRef = useRef<THREE.Mesh>(null);
  const fireworkGroupRef = useRef<THREE.Group>(null);
  const dropProgressRef = useRef(0);
  const launchClockRef = useRef(0);
  const apexTargetRef = useRef(new THREE.Vector3(0, 21, -20));
  const lookTargetRef = useRef(new THREE.Vector3(0, 0.9, LAUNCH_ORIGIN[2]));
  const desiredPosRef = useRef(new THREE.Vector3());
  const desiredLookRef = useRef(new THREE.Vector3());

  // Arrive already standing on the sand instead of flying in from the workshop camera
  useEffect(() => {
    camera.position.set(0, 1.9, 2.4);
  }, [camera]);

  useEffect(() => {
    if (launchState === 'placing') dropProgressRef.current = 0;
    launchClockRef.current = 0;
  }, [launchState, launchTrigger]);

  const handleFlashChange = useCallback((intensity: number, color: THREE.Color, position: THREE.Vector3) => {
    flashIntensityRef.current = intensity;
    flashColorRef.current.copy(color);
    flashPositionRef.current.copy(position);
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
    const ground = isGroundType(type);

    // 1. Firework light on the sand. Nearby ground effects need far less power than sky bursts.
    const fi = Math.min(flashIntensityRef.current, 1.2);
    // Muzzle flashes near the sand would burn it out at sky-burst power
    const skyPower = THREE.MathUtils.clamp(flashPositionRef.current.y ** 2 * 1.4, 6, 420);
    if (flashLightRef.current) {
      flashLightRef.current.intensity = fi * (type === 'sparkler' ? 2.6 : ground ? 11 : skyPower);
      flashLightRef.current.color.copy(flashColorRef.current);
      flashLightRef.current.position.copy(flashPositionRef.current);
    }
    if (ambientFlashRef.current) {
      ambientFlashRef.current.intensity = 0.7 + fi * 0.25;
    }

    // 2. Launch pad pulse
    if (padRingRef.current) {
      const pulse = 1 + Math.sin(t * 3.4) * 0.05;
      padRingRef.current.scale.set(pulse, pulse, 1);
    }

    // 3. Placement drop and lift-off
    const model = fireworkGroupRef.current;
    if (model) {
      launchClockRef.current += dt * (slowMotion ? 0.35 : 1);
      const clock = launchClockRef.current;
      model.visible = launchState !== 'placing';
      if (dropProgressRef.current < 1) {
        if (model.visible) dropProgressRef.current = Math.min(1, dropProgressRef.current + dt * 3.2);
        const p = dropProgressRef.current;
        const bounce = p > 0.78 && type !== 'rocket' ? Math.sin(((p - 0.78) / 0.22) * Math.PI) * 0.03 : 0;
        model.position.y = restY + Math.pow(1 - p, 3) * 1.2 + bounce;
      } else if (type === 'shell' && launchState === 'countdown') {
        // Slides down the bore before it is thrown out
        model.position.y = restY - Math.min(1, clock / 0.8) * 0.75 * sizeScale;
      } else if (launchState === 'launching' && type === 'rocket') {
        model.position.y = restY + clock * clock * 46;
        model.visible = clock < 0.4;
      } else if ((launchState === 'launching' || launchState === 'finished') && type === 'shell') {
        model.visible = false;
      } else if (launchState === 'finished' && type === 'rocket') {
        model.visible = false;
      } else {
        model.position.y = restY;
      }
    }

    // 4. Camera
    if (cameraMode === 'free' && launchState !== 'placing') return;

    const pos = desiredPosRef.current;
    const look = desiredLookRef.current;
    const showActive = launchState === 'launching' || launchState === 'finished' || stage === 'result';
    const padZ = LAUNCH_ORIGIN[2];
    let speed = 3.2;

    if (launchState === 'placing' || !showActive) {
      // Close to the pad: see the real object (and mortar) against the bay
      const subject = type === 'shell' ? MORTAR_HEIGHT * sizeScale + 0.3 : modelHeight;
      const reach = Math.max(isPortrait ? 3.7 : 3.1, subject * (isPortrait ? 2.3 : 2));
      pos.set(isPortrait ? 0.35 : 0.8, subject * 0.55 + 0.75, padZ + reach);
      look.set(0, subject * 0.5 + (isPortrait ? 0.12 : 0.1), padZ);
    } else if (type === 'sparkler') {
      const sway = Math.sin(t * 0.35) * 0.12;
      const orbit = cameraMode === 'cinematic' ? Math.sin(t * 0.3) * 1.3 : sway;
      const near = cameraMode === 'track' ? 1.55 : isPortrait ? 2.5 : 2.1;
      pos.set(orbit, modelHeight * 0.86 + 0.12, padZ + near);
      look.set(0, modelHeight * 0.8, padZ);
    } else if (type === 'fountain') {
      const orbit = cameraMode === 'cinematic' ? Math.sin(t * 0.25) * 4 : 0;
      const far = cameraMode === 'track' ? 8 : isPortrait ? 14.5 : 12;
      pos.set(orbit, 2.1, padZ + far);
      look.set(0, isPortrait ? 4.1 : 3.9, padZ);
    } else if (cameraMode === 'track') {
      pos.set(2.8, 3.6, isPortrait ? 32 : 22);
      look.copy(launchState === 'launching' ? apexTargetRef.current : look.set(0, 17, -20));
    } else {
      // Horizon on the lower third, burst across the upper two-thirds
      const nearShow = type === 'candle';
      const distance = nearShow ? (isPortrait ? 26 : 19) : isPortrait ? 38 : 27;
      const eye = 3.4;
      const tilt = Math.tan(THREE.MathUtils.degToRad(isPortrait ? 11.5 : 10.5));
      if (cameraMode === 'cinematic') {
        pos.set(Math.sin(t * 0.22) * 9, eye + 0.8 + Math.sin(t * 0.35) * 0.8, distance + 1);
      } else {
        pos.set(0, eye, distance);
      }
      look.set(0, eye + tilt * 60, distance - 60);
      speed = 2.3;
    }

    const k = 1 - Math.exp(-speed * dt);
    camera.position.lerp(pos, k);
    lookTargetRef.current.lerp(look, k);
    camera.lookAt(lookTargetRef.current);
  });

  return (
    <group>
      <color attach="background" args={['#050814']} />

      {/* Cool moonlight; a faint warm fill keeps the paper wrap readable on the pad */}
      <hemisphereLight ref={ambientFlashRef} args={['#5b7bb0', '#2a2018', 0.7]} />
      <directionalLight position={[12, 18, -20]} intensity={0.9} color="#A9C6F0" />
      <primitive object={padLightTarget} />
      <spotLight position={[1.8, 4.2, 1.4]} target={padLightTarget} angle={0.5} penumbra={1} intensity={16} distance={11} color="#FFD9A8" />
      <pointLight ref={flashLightRef} position={[0, 22, -18]} intensity={0} distance={140} decay={1.6} color="#ffd15c" />

      <Environment resolution={64} frames={1} environmentIntensity={0.35}>
        <color attach="background" args={['#0a1122']} />
        <Lightformer form="rect" intensity={1.6} color="#A9C6F0" position={[2, 3, -4]} scale={[4, 1.4, 1]} />
        <Lightformer form="rect" intensity={1.6} color="#FFC98A" position={[3, 2, 3]} rotation={[0, Math.PI, 0]} scale={[2, 2, 1]} />
      </Environment>

      <KoreanNightSeaBackdrop
        flashIntensityRef={flashIntensityRef}
        flashColorRef={flashColorRef}
        flashPositionRef={flashPositionRef}
        oceanStartZ={OCEAN_START_Z}
      />

      {/* Dry sand, with a glossy wet band where the waves run up */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, OCEAN_START_Z + 50]} receiveShadow>
        <planeGeometry args={[240, 100]} />
        <meshStandardMaterial
          map={sandTex.map}
          roughnessMap={sandTex.roughnessMap}
          bumpMap={sandTex.bumpMap}
          bumpScale={0.8}
          roughness={1}
          metalness={0}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, OCEAN_START_Z + 0.9]}>
        <planeGeometry args={[240, 1.9]} />
        <meshStandardMaterial color="#1B1918" roughness={0.2} metalness={0.06} envMapIntensity={1.2} transparent opacity={0.8} />
      </mesh>

      {/* Launch pad marker */}
      <group position={[LAUNCH_ORIGIN[0], 0.012, LAUNCH_ORIGIN[2]]}>
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            if (launchState === 'placing') onPlaceFirework();
          }}
          onPointerOver={() => {
            if (launchState === 'placing') document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            document.body.style.cursor = 'auto';
          }}
        >
          <circleGeometry args={[1.15, 48]} />
          <meshBasicMaterial color="#ffd15c" transparent opacity={launchState === 'placing' ? 0.1 : 0} depthWrite={false} />
        </mesh>
        {launchState === 'placing' && (
          <mesh ref={padRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
            <ringGeometry args={[0.9, 0.93, 64]} />
            <meshBasicMaterial color="#ffd15c" transparent opacity={0.8} depthWrite={false} />
          </mesh>
        )}
      </group>

      {type === 'shell' && (
        <group position={LAUNCH_ORIGIN}>
          <LaunchMortar scale={sizeScale} />
        </group>
      )}

      <group ref={fireworkGroupRef} position={[LAUNCH_ORIGIN[0], restY, LAUNCH_ORIGIN[2]]}>
        <FireworkModel3D product={product} wrapProgress={1} />
      </group>
      <GroundContactShadows
        position={[LAUNCH_ORIGIN[0], 0.01, LAUNCH_ORIGIN[2]]}
        scale={3}
        far={1}
        blur={2}
        opacity={0.6}
        resolution={256}
        frames={qualityTier === 'low' ? 60 : Infinity}
        color="#05060a"
      />

      <FireworkEngine
        product={product}
        launchTrigger={launchTrigger}
        qualityTier={qualityTier}
        slowMotion={slowMotion}
        origin={[LAUNCH_ORIGIN[0], launchY, LAUNCH_ORIGIN[2]]}
        seawardDrift={-16.8}
        spreadScale={isPortrait ? 0.68 : 0.92}
        enableAudio
        onFlashChange={handleFlashChange}
        onApexReached={handleApexReached}
        onSequenceComplete={onSequenceComplete}
      />

      {cameraMode === 'free' && launchState !== 'placing' && (
        <OrbitControls
          makeDefault
          target={type === 'sparkler' ? [0, modelHeight * 0.8, LAUNCH_ORIGIN[2]] : [0, type === 'fountain' ? 3.8 : 15, type === 'fountain' ? LAUNCH_ORIGIN[2] : -18]}
          enablePan={false}
          enableDamping
          dampingFactor={0.07}
          minDistance={type === 'sparkler' ? 1.2 : 6}
          maxDistance={type === 'sparkler' ? 6 : 60}
          maxPolarAngle={Math.PI * 0.49}
        />
      )}

      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={0.55} intensity={qualityTier === 'low' ? 0.75 : 0.95} radius={0.7} />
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
      a.download = `${getProductDisplayName(product).replace(/\s+/g, '_')}.png`;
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
        a.download = `${getProductDisplayName(product).replace(/\s+/g, '_')}.webm`;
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
      <div className="theme-night pointer-events-none fixed inset-0 z-10 flex items-start justify-end px-safe pt-safe">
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
    <div className="theme-night pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-safe pt-safe pb-safe">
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
