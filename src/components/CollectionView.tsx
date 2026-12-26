import React from 'react';
import {
  ArrowLeft,
  Copy,
  Flame,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useFireworkStore } from '../store/useFireworkStore';
import { FIREWORK_TYPE_INFO, getPreviewFocus, getProductDisplayName } from '../data/catalog';
import { soundEngine } from '../audio/soundEngine';

export const CollectionView: React.FC = () => {
  const collection = useFireworkStore((s) => s.collection);
  const setStage = useFireworkStore((s) => s.setStage);
  const startNewFirework = useFireworkStore((s) => s.startNewFirework);
  const loadFromCollection = useFireworkStore((s) => s.loadFromCollection);
  const duplicateFromCollection = useFireworkStore((s) => s.duplicateFromCollection);
  const deleteFromCollection = useFireworkStore((s) => s.deleteFromCollection);

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-[#070b14] text-stone-100">
      {/* Top Header */}
      <header className="flex items-center justify-between border-b border-white/10 px-safe pt-safe pb-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setStage('main');
            }}
            aria-label="메인으로"
            className="glass-pill flex h-10 w-10 items-center justify-center rounded-full text-stone-200 transition hover:bg-white/15 active:scale-95"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="font-serif text-lg font-semibold text-white">내 컬렉션</h1>
            <p className="text-[11px] text-stone-400">저장된 폭죽 {collection.length}개</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            startNewFirework();
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-2 text-xs font-semibold text-stone-950 transition hover:bg-amber-300 active:scale-95"
        >
          <Plus className="h-3.5 w-3.5" />
          새 폭죽
        </button>
      </header>

      {/* Main Grid / Empty State */}
      <main className="flex-1 overflow-y-auto px-safe py-5 pb-safe no-scrollbar">
        {collection.length === 0 ? (
          <div className="flex h-full min-h-[360px] flex-col items-center justify-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-400/10 text-amber-300">
              <Sparkles className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-medium text-white">아직 보관된 폭죽이 없어요</h2>
            <p className="mt-1 text-xs text-stone-400">
              공방에서 나만의 폭죽을 만들고 밤바다에 쏘아 올려보세요
            </p>
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                startNewFirework();
              }}
              className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-6 py-2.5 text-sm font-semibold text-stone-950 shadow-[0_0_24px_rgba(251,191,36,0.35)] transition active:scale-95"
            >
              <Sparkles className="h-4 w-4" />
              첫 폭죽 만들기
            </button>
          </div>
        ) : (
          <div className="mx-auto grid max-w-5xl grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {collection.map((item) => {
              const previewImg = item.launchSnapshot || item.thumbnail;
              const dateText = new Date(item.updatedAt || item.createdAt).toLocaleDateString('ko-KR', {
                month: '2-digit',
                day: '2-digit',
              });

              return (
                <article
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] transition hover:border-amber-300/35"
                >
                  {/* Visual Preview */}
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#0a1020]">
                    {previewImg ? (
                      <img
                        src={previewImg}
                        alt={getProductDisplayName(item)}
                        style={{ objectPosition: getPreviewFocus(item) }}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full flex-col items-center justify-center p-3 text-center"
                        style={{
                          background: `linear-gradient(135deg, ${item.packagingDesign.backgroundColor}, ${item.packagingDesign.secondaryColor}44)`,
                        }}
                      >
                        <span className="text-[10px] tracking-[0.22em] text-amber-200/80">
                          {item.collectionNumber}
                        </span>
                        <span className="mt-1 line-clamp-1 font-serif text-xs font-semibold text-white">
                          {getProductDisplayName(item)}
                        </span>
                      </div>
                    )}

                    {/* Grade / Score Badge */}
                    {item.score && (
                      <span className="absolute right-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold text-amber-300 backdrop-blur-md">
                        {item.score.grade} · {item.score.total}
                      </span>
                    )}

                    <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-stone-200 backdrop-blur-md">
                      {item.collectionNumber}
                    </span>
                  </div>

                  {/* Metadata */}
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      {item.packagingDesign.brandName && (
                        <p className="truncate text-[10px] text-amber-200/75">
                          {item.packagingDesign.brandName}
                        </p>
                      )}
                      <h3 className="truncate text-xs font-semibold text-white">
                        {getProductDisplayName(item)}
                      </h3>
                      <p className="mt-0.5 text-[10px] text-stone-400">
                        {FIREWORK_TYPE_INFO[item.fireworkType].name} · {dateText}
                      </p>
                    </div>

                    {/* Quick Actions: 발사하기, 수정, 복제, 삭제 */}
                    <div className="mt-3 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playClick();
                          loadFromCollection(item.id, 'launch');
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-amber-400/90 py-1.5 text-[11px] font-semibold text-stone-950 transition hover:bg-amber-300 active:scale-95"
                      >
                        <Flame className="h-3 w-3" />
                        발사
                      </button>

                      <button
                        type="button"
                        aria-label="수정"
                        title="수정"
                        onClick={() => {
                          soundEngine.playClick();
                          loadFromCollection(item.id, 'workshop');
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-stone-200 transition hover:bg-white/15 active:scale-90"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        aria-label="복제"
                        title="복제"
                        onClick={() => {
                          soundEngine.playClick();
                          void duplicateFromCollection(item.id);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-stone-200 transition hover:bg-white/15 active:scale-90"
                      >
                        <Copy className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        aria-label="삭제"
                        title="삭제"
                        onClick={() => {
                          soundEngine.playClick();
                          void deleteFromCollection(item.id);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-stone-400 transition hover:bg-rose-500/25 hover:text-rose-300 active:scale-90"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
