import React from 'react';
import { Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import { useFireworkStore } from '../store/useFireworkStore';
import { soundEngine } from '../audio/soundEngine';
import type { QualityTier } from '../types/firework';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const qualityTier = useFireworkStore((s) => s.qualityTier);
  const setQualityTier = useFireworkStore((s) => s.setQualityTier);
  const soundEnabled = useFireworkStore((s) => s.soundEnabled);
  const setSoundEnabled = useFireworkStore((s) => s.setSoundEnabled);
  const hapticEnabled = useFireworkStore((s) => s.hapticEnabled);
  const setHapticEnabled = useFireworkStore((s) => s.setHapticEnabled);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-fade-in-up"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-panel w-full max-w-sm rounded-3xl p-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">설정</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-stone-300 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-3.5">
          {/* Graphics Quality */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-stone-200">그래픽 품질</span>
            <div className="flex items-center gap-1 rounded-full bg-white/10 p-1">
              {([
                { id: 'low', label: '저' },
                { id: 'medium', label: '중' },
                { id: 'high', label: '고' },
              ] as { id: QualityTier; label: string }[]).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setQualityTier(q.id);
                  }}
                  className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                    qualityTier === q.id
                      ? 'bg-amber-400 text-stone-950'
                      : 'text-stone-300 hover:text-white'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sound Toggle */}
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm text-stone-200">
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-amber-300" />
              ) : (
                <VolumeX className="h-4 w-4 text-stone-400" />
              )}
              사운드
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) soundEngine.playClick();
              }}
              className={`rounded-full px-4 py-1 text-xs font-semibold transition ${
                soundEnabled
                  ? 'bg-amber-400 text-stone-950'
                  : 'bg-white/10 text-stone-400'
              }`}
            >
              {soundEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Haptic Toggle */}
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm text-stone-200">
              <Smartphone className="h-4 w-4 text-amber-300" />
              진동 (햅틱)
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !hapticEnabled;
                setHapticEnabled(next);
                soundEngine.playClick();
                if (next) soundEngine.vibrate(14);
              }}
              className={`rounded-full px-4 py-1 text-xs font-semibold transition ${
                hapticEnabled
                  ? 'bg-amber-400 text-stone-950'
                  : 'bg-white/10 text-stone-400'
              }`}
            >
              {hapticEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Clear unobtrusive virtual simulation notice */}
        <p className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-[11px] leading-relaxed text-stone-400">
          본 시뮬레이터는 순수 가상 그래픽 체험이며, 실제 폭죽 제조를 위한 교육 도구가 아닙니다.
          모든 재료는 가상 재료이며 실제 제조 구조는 포함되지 않습니다.
        </p>
      </div>
    </div>
  );
};
