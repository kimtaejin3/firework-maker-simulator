import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eraser, X } from 'lucide-react';
import type { CustomPatternPoint } from '../types/firework';
import { soundEngine } from '../audio/soundEngine';

interface CustomPatternDrawerProps {
  open: boolean;
  initialPoints: CustomPatternPoint[];
  onClose: () => void;
  onApply: (points: CustomPatternPoint[]) => void;
}

const CANVAS_SIZE = 280;

type Stroke = { x: number; y: number }[];

function samplePresetStamp(kind: '2027' | 'heart' | 'star'): Stroke[] {
  const cx = CANVAS_SIZE / 2;
  const cy = CANVAS_SIZE / 2;
  if (kind === 'heart') {
    const pts: Stroke = [];
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push({
        x: cx + (hx / 18) * 104,
        y: cy - ((hy + 2) / 18) * 104,
      });
    }
    return [pts];
  }

  if (kind === 'star') {
    const pts: Stroke = [];
    const spikes = 5;
    for (let i = 0; i <= spikes * 2; i++) {
      const r = i % 2 === 0 ? 105 : 44;
      const a = (i * Math.PI) / spikes - Math.PI / 2;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return [pts];
  }

  // "2027" crisp vector strokes
  const lerpLine = (x1: number, y1: number, x2: number, y2: number, steps = 8): Stroke => {
    const arr: Stroke = [];
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      arr.push({ x: x1 + (x2 - x1) * f, y: y1 + (y2 - y1) * f });
    }
    return arr;
  };
  const digit2 = (ox: number): Stroke => [
    ...lerpLine(ox, 108, ox + 36, 108, 5),
    ...lerpLine(ox + 36, 108, ox + 36, 138, 5),
    ...lerpLine(ox + 36, 138, ox, 138, 5),
    ...lerpLine(ox, 138, ox, 174, 5),
    ...lerpLine(ox, 174, ox + 38, 174, 5),
  ];
  const digit0 = (ox: number): Stroke => [
    ...lerpLine(ox, 108, ox + 34, 108, 5),
    ...lerpLine(ox + 34, 108, ox + 34, 174, 6),
    ...lerpLine(ox + 34, 174, ox, 174, 5),
    ...lerpLine(ox, 174, ox, 108, 6),
  ];
  const digit7 = (ox: number): Stroke => [
    ...lerpLine(ox, 108, ox + 38, 108, 5),
    ...lerpLine(ox + 38, 108, ox + 12, 174, 8),
  ];

  return [digit2(38), digit0(94), digit2(146), digit7(202)];
}

export const CustomPatternDrawer: React.FC<CustomPatternDrawerProps> = ({
  open,
  initialPoints,
  onClose,
  onApply,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);

  // Restore existing custom points as a single dotted stroke if reopening
  useEffect(() => {
    if (!open) return;
    if (initialPoints.length >= 3) {
      const restored: Stroke = initialPoints.map((pt) => ({
        x: ((pt.x + 1) * 0.5) * (CANVAS_SIZE - 40) + 20,
        y: ((1 - pt.y) * 0.5) * (CANVAS_SIZE - 40) + 20,
      }));
      setStrokes([restored]);
    } else {
      setStrokes([]);
    }
  }, [open, initialPoints]);

  const redraw = useCallback((currentStrokes: Stroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Night sky backdrop
    const grad = ctx.createRadialGradient(
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2,
      10,
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2,
      CANVAS_SIZE * 0.65,
    );
    grad.addColorStop(0, '#101a34');
    grad.addColorStop(1, '#070b15');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Subtle night sky cross-grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const p = (CANVAS_SIZE / 4) * i;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, CANVAS_SIZE);
      ctx.moveTo(0, p);
      ctx.lineTo(CANVAS_SIZE, p);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(CANVAS_SIZE / 2, CANVAS_SIZE / 2, 108, 0, Math.PI * 2);
    ctx.stroke();

    // Glowing golden firework strokes
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of currentStrokes) {
      if (stroke.length === 0) continue;

      // Outer golden halo
      ctx.shadowColor = '#ffd15c';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      for (let i = 0; i < stroke.length; i++) {
        const pt = stroke[i];
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();

      // Bright incandescent core dots
      ctx.shadowBlur = 6;
      ctx.fillStyle = '#fff9df';
      for (let i = 0; i < stroke.length; i += 2) {
        ctx.beginPath();
        ctx.arc(stroke[i].x, stroke[i].y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }, []);

  useEffect(() => {
    if (open) redraw(strokes);
  }, [open, strokes, redraw]);

  if (!open) return null;

  const getLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getLocalPoint(e);
    setStrokes((prev) => [...prev, [pt]]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = getLocalPoint(e);
    setStrokes((prev) => {
      if (prev.length === 0) return [[pt]];
      const last = prev[prev.length - 1];
      const prevPt = last[last.length - 1];
      if (prevPt && Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y) < 5) return prev;
      const updated = [...prev];
      updated[updated.length - 1] = [...last, pt];
      return updated;
    });
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleApply = () => {
    const sampled: CustomPatternPoint[] = [];
    for (const stroke of strokes) {
      for (let i = 0; i < stroke.length; i++) {
        const p = stroke[i];
        // Normalize to [-1, 1] with Y pointing UP for 3D sky projection
        const nx = (p.x / CANVAS_SIZE) * 2 - 1;
        const ny = 1 - (p.y / CANVAS_SIZE) * 2;
        sampled.push({ x: nx, y: ny });
      }
    }
    if (sampled.length >= 3) {
      soundEngine.playStickerPop();
      onApply(sampled.slice(0, 240));
    }
    onClose();
  };

  const totalPoints = strokes.reduce((acc, s) => acc + s.length, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in-up">
      <div className="glass-panel flex w-full max-w-[332px] flex-col items-center rounded-3xl p-4">
        <div className="mb-3 flex w-full items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">나만의 불꽃 그리기</h3>
            <p className="text-[11px] text-stone-400">손가락으로 밤하늘 패턴을 그려보세요</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-stone-300 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 280x280 Touch/Mouse Drawing Canvas */}
        <canvas
          ref={canvasRef}
          width={CANVAS_SIZE}
          height={CANVAS_SIZE}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="h-[280px] w-[280px] touch-none rounded-2xl border border-amber-300/25 shadow-inner cursor-crosshair"
        />

        {/* Quick Preset Stamps */}
        <div className="mt-3 flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {([
              { id: '2027', label: '2027' },
              { id: 'heart', label: '♥' },
              { id: 'star', label: '★' },
            ] as const).map((stamp) => (
              <button
                key={stamp.id}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setStrokes(samplePresetStamp(stamp.id));
                }}
                className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-amber-200 transition hover:bg-white/15 active:scale-95"
              >
                {stamp.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setStrokes([]);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-stone-300 transition hover:bg-white/10 active:scale-95"
          >
            <Eraser className="h-3.5 w-3.5" />
            지우기
          </button>
        </div>

        <button
          type="button"
          disabled={totalPoints < 3}
          onClick={handleApply}
          className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 py-2.5 text-sm font-semibold text-stone-950 shadow-[0_0_20px_rgba(251,191,36,0.35)] transition disabled:opacity-40 active:scale-[0.98]"
        >
          <Check className="h-4 w-4" />
          적용
        </button>
      </div>
    </div>
  );
};
