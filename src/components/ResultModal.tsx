import React, { useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Plus,
  RotateCcw,
  Share2,
} from 'lucide-react';
import { useFireworkStore } from '../store/useFireworkStore';
import { getPreviewFocus, getProductDisplayName } from '../data/catalog';
import { soundEngine } from '../audio/soundEngine';

interface ResultModalProps {
  onRelaunch: () => void;
}

const GRADE_STYLE: Record<'S' | 'A' | 'B' | 'C', string> = {
  S: 'from-amber-200 via-amber-400 to-orange-400 text-stone-950 shadow-[0_0_24px_rgba(251,191,36,0.55)]',
  A: 'from-sky-300 to-indigo-400 text-stone-950 shadow-[0_0_20px_rgba(96,165,250,0.45)]',
  B: 'from-emerald-300 to-teal-400 text-stone-950',
  C: 'from-stone-300 to-stone-400 text-stone-950',
};

export const ResultModal: React.FC<ResultModalProps> = ({ onRelaunch }) => {
  const product = useFireworkStore((s) => s.currentProduct);
  const saveCurrentToCollection = useFireworkStore((s) => s.saveCurrentToCollection);
  const startNewFirework = useFireworkStore((s) => s.startNewFirework);
  const collection = useFireworkStore((s) => s.collection);

  const [saved, setSaved] = useState(() => collection.some((c) => c.id === product.id));
  const [sharing, setSharing] = useState(false);

  const score = product.score;
  if (!score) return null;
  const displayName = getProductDisplayName(product);

  const breakdown = [
    { label: '아름다움', value: score.beauty },
    { label: '색상 조화', value: score.colorHarmony },
    { label: '패턴 표현력', value: score.patternClarity },
    { label: '연출 완성도', value: score.showmanship },
    { label: '포장 디자인', value: score.packagingDesign },
    { label: '독창성', value: score.originality },
  ];

  const handleSave = async () => {
    soundEngine.playInspectComplete();
    await saveCurrentToCollection();
    setSaved(true);
  };

  const handleShare = async () => {
    setSharing(true);
    soundEngine.playClick();
    try {
      const imgData = product.launchSnapshot || product.thumbnail;
      const filename = `${displayName.replace(/\s+/g, '_')}.png`;

      if (imgData && typeof navigator !== 'undefined' && navigator.share) {
        const res = await fetch(imgData);
        const blob = await res.blob();
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${displayName} · 폭죽 공방`,
            text: `내 폭죽 "${displayName}" — ${score.grade}등급 (${score.total}점)`,
            files: [file],
          });
          setSharing(false);
          return;
        }
      }

      // Clean PNG download fallback
      if (imgData) {
        const a = document.createElement('a');
        a.href = imgData;
        a.download = filename;
        a.click();
      }
    } catch {
      // User cancelled share sheet or unsupported
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="theme-night fixed inset-0 z-30 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md animate-fade-in-up">
      <div className="glass-panel flex max-h-[90vh] w-full max-w-md flex-col overflow-y-auto rounded-[28px] p-5 no-scrollbar">
        {/* Header: Brand, Name, Collection #, Grade Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] tracking-[0.2em] text-amber-200/80">
              {product.packagingDesign.brandName && (
                <>
                  <span className="truncate">{product.packagingDesign.brandName}</span>
                  <span className="opacity-40">·</span>
                </>
              )}
              <span>{product.collectionNumber}</span>
            </div>
            <h2 className="mt-0.5 truncate font-serif text-xl font-semibold text-white">
              {displayName}
            </h2>
          </div>

          <div
            className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br ${GRADE_STYLE[score.grade]}`}
          >
            <span className="text-xl font-black leading-none">{score.grade}</span>
            <span className="mt-0.5 text-[10px] font-bold tabular-nums">{score.total}점</span>
          </div>
        </div>

        {/* Peak Burst Launch Snapshot */}
        {(product.launchSnapshot || product.thumbnail) && (
          <div className="mt-3.5 overflow-hidden rounded-2xl border border-white/10 bg-[#060a14]">
            <img
              src={product.launchSnapshot || product.thumbnail || ''}
              alt={displayName}
              style={{ objectPosition: getPreviewFocus(product) }}
              className="aspect-[16/10] w-full object-cover"
            />
          </div>
        )}

        {/* Encouraging Comment */}
        <p className="mt-3 text-xs leading-relaxed text-stone-200/90">{score.comment}</p>

        {/* Clean 6-Bar Visual Score Breakdown */}
        <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
          {breakdown.map((item) => (
            <div key={item.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-stone-300">{item.label}</span>
                <span className="font-semibold tabular-nums text-amber-200">{item.value}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-400 transition-all duration-700"
                  style={{ width: `${item.value}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Compact Action Buttons */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleSave}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-semibold transition active:scale-95 ${
              saved
                ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                : 'bg-gradient-to-r from-amber-300 to-amber-400 text-stone-950 shadow-[0_0_20px_rgba(251,191,36,0.3)]'
            }`}
          >
            {saved ? (
              <>
                <BookmarkCheck className="h-4 w-4" />
                저장 완료
              </>
            ) : (
              <>
                <BookmarkPlus className="h-4 w-4" />
                컬렉션 저장
              </>
            )}
          </button>

          <button
            type="button"
            disabled={sharing}
            onClick={handleShare}
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/10 py-2.5 text-xs font-medium text-stone-100 transition hover:bg-white/15 active:scale-95 disabled:opacity-50"
          >
            <Share2 className="h-3.5 w-3.5" />
            이미지 공유
          </button>

          <button
            type="button"
            onClick={onRelaunch}
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/5 py-2.5 text-xs font-medium text-stone-200 transition hover:bg-white/15 active:scale-95"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            다시 발사
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              startNewFirework();
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/5 py-2.5 text-xs font-medium text-stone-200 transition hover:bg-white/15 active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            새 폭죽 만들기
          </button>
        </div>
      </div>
    </div>
  );
};
