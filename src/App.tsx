import React, { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { MainMenuOverlay, MainMenuScene3D } from './scenes/MainMenuScene';
import {
  WorkshopOverlay,
  WorkshopScene3D,
  type PourEvent,
} from './scenes/WorkshopScene';
import { PackagingOverlay, PackagingScene3D } from './scenes/PackagingScene';
import { InspectionOverlay, InspectionScene3D } from './scenes/InspectionScene';
import { NightBeachOverlay, NightBeachScene3D } from './scenes/NightBeachScene';
import { ResultModal } from './components/ResultModal';
import { CollectionView } from './components/CollectionView';
import { SettingsModal } from './components/SettingsModal';
import { useFireworkStore } from './store/useFireworkStore';
import { VIRTUAL_MATERIALS } from './data/catalog';
import { soundEngine } from './audio/soundEngine';
import type { VirtualMaterialId } from './types/firework';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || '알 수 없는 오류가 발생했습니다.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#070b14] p-6 text-center text-stone-100">
          <h1 className="font-serif text-xl font-semibold text-amber-200">폭죽 공방</h1>
          <p className="mt-2 max-w-xs text-xs text-stone-400">
            3D 장면을 불러오는 중 문제가 발생했습니다. ({this.state.message})
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full bg-amber-400 px-6 py-2.5 text-xs font-semibold text-stone-950"
          >
            다시 시도
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const FireworkSimulatorApp: React.FC = () => {
  const stage = useFireworkStore((s) => s.stage);
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const soundEnabled = useFireworkStore((s) => s.soundEnabled);
  const launchCount = useFireworkStore((s) => s.launchCount);
  const productType = useFireworkStore((s) => s.currentProduct.fireworkType);

  const hydrateCollection = useFireworkStore((s) => s.hydrateCollection);
  const toggleVirtualMaterial = useFireworkStore((s) => s.toggleVirtualMaterial);
  const setStage = useFireworkStore((s) => s.setStage);
  const setLaunchState = useFireworkStore((s) => s.setLaunchState);
  const triggerLaunch = useFireworkStore((s) => s.triggerLaunch);
  const setThumbnail = useFireworkStore((s) => s.setThumbnail);
  const setLaunchSnapshot = useFireworkStore((s) => s.setLaunchSnapshot);
  const evaluateCurrentProduct = useFireworkStore((s) => s.evaluateCurrentProduct);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const packagingRotYRef = useRef(0);
  const countdownTimersRef = useRef<number[]>([]);
  const snapshotTimerRef = useRef<number | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pourEvent, setPourEvent] = useState<PourEvent | null>(null);
  const [wrapSparkleKey, setWrapSparkleKey] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [inspected, setInspected] = useState(false);
  const [countdownNumber, setCountdownNumber] = useState<number | null>(null);

  // Hydrate saved fireworks from IndexedDB on mount
  useEffect(() => {
    void hydrateCollection();
  }, [hydrateCollection]);

  // Unlock Web Audio API on first user pointer interaction
  useEffect(() => {
    const unlockOnce = () => {
      soundEngine.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    return () => window.removeEventListener('pointerdown', unlockOnce);
  }, []);

  // Reset inspection state whenever entering inspection
  useEffect(() => {
    if (stage === 'inspection') {
      setScanning(false);
      setInspected(false);
    }
    if (stage === 'packaging') {
      packagingRotYRef.current = 0;
    }
  }, [stage]);

  // Manage Night Beach ambience & initial 'placing' state
  useEffect(() => {
    if (stage === 'launch') {
      setLaunchState('placing');
      setCountdownNumber(null);
    }
    if (stage === 'launch' || stage === 'result') {
      if (soundEnabled) soundEngine.startBeachAmbience();
    } else {
      soundEngine.stopBeachAmbience();
    }
    return () => {
      if (stage !== 'launch' && stage !== 'result') {
        soundEngine.stopBeachAmbience();
      }
    };
  }, [stage, soundEnabled, setLaunchState]);

  // Cleanup any pending timers on unmount
  useEffect(() => {
    return () => {
      countdownTimersRef.current.forEach((id) => window.clearTimeout(id));
      if (snapshotTimerRef.current !== null) window.clearTimeout(snapshotTimerRef.current);
      soundEngine.stopBeachAmbience();
    };
  }, []);

  const captureCanvasDataUrl = useCallback((): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    try {
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }, []);

  // Workshop: toggle virtual material + trigger 3D pouring particle swirl + chime
  const handleTriggerMaterial = useCallback(
    (id: VirtualMaterialId, idx: number) => {
      const mat = VIRTUAL_MATERIALS[idx] ?? VIRTUAL_MATERIALS.find((m) => m.id === id);
      toggleVirtualMaterial(id);
      soundEngine.playMaterialChime(idx);
      if (mat) {
        setPourEvent({ id: Date.now() + Math.random(), jarIndex: idx, color: mat.color });
      }
    },
    [toggleVirtualMaterial],
  );

  // Inspection: trigger golden scan ring + capture clean product thumbnail
  const handleStartScan = useCallback(() => {
    soundEngine.playClick();
    setScanning(true);
  }, []);

  const handleScanDone = useCallback(() => {
    setScanning(false);
    setInspected(true);
    soundEngine.playInspectComplete();
    const thumb = captureCanvasDataUrl();
    if (thumb) setThumbnail(thumb);
  }, [captureCanvasDataUrl, setThumbnail]);

  const handleProceedToBeach = useCallback(() => {
    soundEngine.playClick();
    if (!useFireworkStore.getState().currentProduct.thumbnail) {
      const thumb = captureCanvasDataUrl();
      if (thumb) setThumbnail(thumb);
    }
    setStage('launch');
  }, [captureCanvasDataUrl, setThumbnail, setStage]);

  // Night Beach Launch Flow
  const handlePlaceFirework = useCallback(() => {
    soundEngine.playWoodPlace();
    setLaunchState('ready');
  }, [setLaunchState]);

  const clearCountdownTimers = () => {
    countdownTimersRef.current.forEach((id) => window.clearTimeout(id));
    countdownTimersRef.current = [];
  };

  const handleStartCountdown = useCallback(() => {
    clearCountdownTimers();
    setLaunchState('countdown');
    setCountdownNumber(3);
    soundEngine.playCountdownBeep(false);

    const t1 = window.setTimeout(() => {
      setCountdownNumber(2);
      soundEngine.playCountdownBeep(false);
    }, 700);

    const t2 = window.setTimeout(() => {
      setCountdownNumber(1);
      soundEngine.playCountdownBeep(false);
    }, 1400);

    const t3 = window.setTimeout(() => {
      setCountdownNumber(null);
      soundEngine.playCountdownBeep(true);
      triggerLaunch();
    }, 2100);

    countdownTimersRef.current = [t1, t2, t3];
  }, [setLaunchState, triggerLaunch]);

  const handlePeakBurstCapture = useCallback(() => {
    if (snapshotTimerRef.current !== null) {
      window.clearTimeout(snapshotTimerRef.current);
    }
    // Wait until the effect is at its fullest
    const delayMs = {
      rocket: 480,
      shell: 620,
      grand: 520,
      candle: 380,
      fountain: 2600,
      sparkler: 2200,
    }[productType];
    snapshotTimerRef.current = window.setTimeout(() => {
      const shot = captureCanvasDataUrl();
      if (shot) setLaunchSnapshot(shot);
    }, delayMs);
  }, [productType, captureCanvasDataUrl, setLaunchSnapshot]);

  const handleSequenceComplete = useCallback(() => {
    evaluateCurrentProduct();
    setLaunchState('finished');
  }, [evaluateCurrentProduct, setLaunchState]);

  const handleOpenResult = useCallback(() => {
    soundEngine.playInspectComplete();
    evaluateCurrentProduct();
    setStage('result');
  }, [evaluateCurrentProduct, setStage]);

  const handleRelaunch = useCallback(() => {
    if (stage === 'result') {
      setStage('launch');
    }
    // Keep firework placed on beach and go straight into countdown
    window.setTimeout(() => {
      handleStartCountdown();
    }, 60);
  }, [stage, setStage, handleStartCountdown]);

  const showCanvas = stage !== 'collection';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070b14]">
      {/* Persistent Fullscreen WebGL 3D Canvas */}
      {showCanvas && (
        <Canvas
          shadows
          dpr={qualityTier === 'high' ? [1, 2] : qualityTier === 'medium' ? [1, 1.5] : [1, 1]}
          camera={{ fov: 46, near: 0.1, far: 420, position: [0, 4.2, 10.5] }}
          gl={{
            antialias: qualityTier !== 'low',
            preserveDrawingBuffer: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.15,
          }}
          onCreated={({ gl }) => {
            canvasRef.current = gl.domElement;
          }}
          className="block h-full w-full"
        >
          <Suspense fallback={null}>
            {stage === 'main' && <MainMenuScene3D />}
            {stage === 'workshop' && (
              <WorkshopScene3D
                pourEvent={pourEvent}
                onTriggerMaterial={handleTriggerMaterial}
              />
            )}
            {stage === 'packaging' && (
              <PackagingScene3D
                rotationYRef={packagingRotYRef}
                wrapSparkleKey={wrapSparkleKey}
              />
            )}
            {stage === 'inspection' && (
              <InspectionScene3D scanning={scanning} onScanDone={handleScanDone} />
            )}
            {(stage === 'launch' || stage === 'result') && (
              <NightBeachScene3D
                launchTrigger={launchCount}
                onPlaceFirework={handlePlaceFirework}
                onPeakBurstCapture={handlePeakBurstCapture}
                onSequenceComplete={handleSequenceComplete}
              />
            )}
          </Suspense>
        </Canvas>
      )}

      {/* Stage Minimal Overlays */}
      {stage === 'main' && (
        <MainMenuOverlay onOpenSettings={() => setSettingsOpen(true)} />
      )}

      {stage === 'workshop' && (
        <WorkshopOverlay onTriggerMaterial={handleTriggerMaterial} />
      )}

      {stage === 'packaging' && (
        <PackagingOverlay
          rotationYRef={packagingRotYRef}
          onWrapSparkle={() => setWrapSparkleKey((k) => k + 1)}
        />
      )}

      {stage === 'inspection' && (
        <InspectionOverlay
          scanning={scanning}
          inspected={inspected}
          onStartScan={handleStartScan}
          onProceedToBeach={handleProceedToBeach}
        />
      )}

      {stage === 'launch' && (
        <NightBeachOverlay
          countdownNumber={countdownNumber}
          onPlaceFirework={handlePlaceFirework}
          onStartCountdown={handleStartCountdown}
          onRelaunch={handleRelaunch}
          onOpenResult={handleOpenResult}
          canvasRef={canvasRef}
        />
      )}

      {stage === 'result' && <ResultModal onRelaunch={handleRelaunch} />}

      {stage === 'collection' && <CollectionView />}

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};

export function App() {
  return (
    <AppErrorBoundary>
      <FireworkSimulatorApp />
    </AppErrorBoundary>
  );
}

export default App;
