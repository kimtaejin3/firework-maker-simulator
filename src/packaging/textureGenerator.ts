import * as THREE from 'three';
import { PACKAGING_TEMPLATES, STICKER_LIBRARY } from '../data/catalog';
import type {
  FireworkType,
  PackagingDesign,
  PackagingPatternId,
  PackagingTemplateOption,
} from '../types/firework';

export interface PackagingTextureBundle {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface PackagingTextureOptions {
  fireworkType: FireworkType;
  /** Minimum metalness for unprinted paper (pearl / metallic finishes) */
  paperMetalness?: number;
  /** Called after an async redraw (uploaded photo decoded, web font ready) */
  onUpdated?: () => void;
}

type Ctx = CanvasRenderingContext2D;
type DrawFn = (ctx: Ctx) => void;

// ---------------------------------------------------------------------------
// Wrap layouts: each canvas matches the unrolled proportions of that model's
// WrapSurface, so artwork is never stretched. u = 0.5 faces the viewer.
// ---------------------------------------------------------------------------
interface WrapLayout {
  width: number;
  height: number;
  /** Label zone width as a fraction of the circumference */
  labelWidth: number;
  /** Label zone height as a fraction of the wrap height */
  labelHeight: number;
  /** Vertical centre of the label zone (0 = top) */
  labelV: number;
  /** Fraction of the circumference that sticker x = 0..1 spans */
  stickerSpan: number;
  /** Tall thin tubes set their text vertically */
  vertical: boolean;
}

const WRAP_LAYOUTS: Record<FireworkType, WrapLayout> = {
  rocket: { width: 1088, height: 960, labelWidth: 0.34, labelHeight: 0.52, labelV: 0.5, stickerSpan: 0.9, vertical: false },
  fountain: { width: 1024, height: 1024, labelWidth: 0.3, labelHeight: 0.4, labelV: 0.6, stickerSpan: 0.85, vertical: false },
  grand: { width: 2048, height: 384, labelWidth: 0.19, labelHeight: 0.6, labelV: 0.5, stickerSpan: 0.42, vertical: false },
  shell: { width: 2048, height: 432, labelWidth: 0.22, labelHeight: 0.58, labelV: 0.5, stickerSpan: 0.5, vertical: false },
  candle: { width: 448, height: 1536, labelWidth: 0.34, labelHeight: 0.44, labelV: 0.42, stickerSpan: 0.6, vertical: true },
  sparkler: { width: 1024, height: 864, labelWidth: 0.32, labelHeight: 0.46, labelV: 0.52, stickerSpan: 0.72, vertical: false },
};

const FOIL_ROUGHNESS = 0.22;
const FOIL_METALNESS = 0.85;

const imageCache = new Map<string, HTMLImageElement>();

function hash(i: number, seed: number): number {
  let n = Math.imul(i + 1, 374761393) + Math.imul(seed, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [200, 168, 126];
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shade(hex: string, delta: number): string {
  const [r, g, b] = hexToRgb(hex).map((v) => Math.max(0, Math.min(255, Math.round(v + delta))));
  return `rgb(${r}, ${g}, ${b})`;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function grey(value: number): string {
  const v = Math.round(Math.max(0, Math.min(1, value)) * 255);
  return `rgb(${v}, ${v}, ${v})`;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Paints colour, roughness and metalness together so the three maps always stay registered. */
class PrintSheet {
  readonly color: HTMLCanvasElement;
  readonly rough: HTMLCanvasElement;
  readonly metal: HTMLCanvasElement;
  private readonly c: Ctx;
  private readonly r: Ctx;
  private readonly m: Ctx;
  paperRoughness = 0.86;
  paperMetalness = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.color = makeCanvas(width, height);
    this.rough = makeCanvas(width, height);
    this.metal = makeCanvas(width, height);
    this.c = this.color.getContext('2d')!;
    this.r = this.rough.getContext('2d')!;
    this.m = this.metal.getContext('2d')!;
  }

  private paint(ctx: Ctx, style: string, draw: DrawFn): void {
    ctx.save();
    ctx.fillStyle = style;
    ctx.strokeStyle = style;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    draw(ctx);
    ctx.restore();
  }

  /** Colour only: translucent washes and shading that leave the surface response alone */
  tint(style: string, draw: DrawFn): void {
    this.paint(this.c, style, draw);
  }

  /** Opaque matte ink: covers any foil underneath */
  ink(style: string, draw: DrawFn): void {
    this.surface(style, this.paperRoughness - 0.03, this.paperMetalness, draw);
  }

  /** Hot-stamped foil that catches the studio lights */
  foil(hex: string, draw: DrawFn): void {
    this.surface(hex, FOIL_ROUGHNESS, FOIL_METALNESS, draw);
  }

  surface(style: string, roughness: number, metalness: number, draw: DrawFn): void {
    this.paint(this.c, style, draw);
    this.paint(this.r, grey(roughness), draw);
    this.paint(this.m, grey(metalness), draw);
  }

  photo(image: HTMLImageElement, x: number, y: number, w: number, h: number): void {
    this.surface('#ffffff', 0.46, 0, (ctx) => ctx.fillRect(x, y, w, h));
    this.c.drawImage(image, x, y, w, h);
  }

  overlayGrain(grain: { color: HTMLCanvasElement; rough: HTMLCanvasElement }, strength: number): void {
    this.c.save();
    this.c.globalAlpha = strength;
    this.c.drawImage(grain.color, 0, 0);
    this.c.restore();
    this.r.drawImage(grain.rough, 0, 0);
  }

  measure(font: string, text: string): number {
    this.c.save();
    this.c.font = font;
    const width = this.c.measureText(text).width;
    this.c.restore();
    return width;
  }
}

// ---------------------------------------------------------------------------
// Paper fibres (cached per canvas size — they never depend on the design)
// ---------------------------------------------------------------------------
const grainCache = new Map<string, { color: HTMLCanvasElement; rough: HTMLCanvasElement }>();

function getPaperGrain(width: number, height: number) {
  const key = `${width}x${height}`;
  const cached = grainCache.get(key);
  if (cached) return cached;

  const color = makeCanvas(width, height);
  const rough = makeCanvas(width, height);
  const c = color.getContext('2d')!;
  const r = rough.getContext('2d')!;

  // Soft pulp mottling
  for (let i = 0; i < 90; i++) {
    const x = hash(i, 1) * width;
    const y = hash(i, 2) * height;
    const radius = 40 + hash(i, 3) * 130;
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    const tone = hash(i, 4) > 0.5 ? '255, 244, 224' : '52, 32, 14';
    g.addColorStop(0, `rgba(${tone}, 0.07)`);
    g.addColorStop(1, `rgba(${tone}, 0)`);
    c.fillStyle = g;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // Machine-direction grain: fine, broken, nearly horizontal lines
  for (let i = 0; i < height * 1.4; i++) {
    const x = hash(i, 5) * width;
    const y = hash(i, 6) * height;
    const len = 30 + hash(i, 7) * 170;
    c.strokeStyle = hash(i, 8) > 0.5 ? 'rgba(255, 246, 228, 0.10)' : 'rgba(60, 36, 16, 0.10)';
    c.lineWidth = 0.6 + hash(i, 9) * 0.8;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + len, y + (hash(i, 10) - 0.5) * 4);
    c.stroke();
  }

  // Individual curled pulp fibres with a loose diagonal bias
  const fibres = Math.round((width * height) / 260);
  for (let i = 0; i < fibres; i++) {
    const x = hash(i, 11) * width;
    const y = hash(i, 12) * height;
    const len = 4 + hash(i, 13) * 15;
    const angle = (hash(i, 14) - 0.5) * 1.9 - 0.25;
    const bend = (hash(i, 15) - 0.5) * 7;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const light = hash(i, 16) > 0.52;
    const alpha = 0.08 + hash(i, 17) * 0.2;
    const trace = (ctx: Ctx, style: string) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = 0.5 + hash(i, 18) * 0.7;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + dx * 0.5 - bend, y + dy * 0.5 + bend, x + dx, y + dy);
      ctx.stroke();
    };
    trace(c, light ? `rgba(255, 244, 222, ${alpha})` : `rgba(66, 40, 18, ${alpha})`);
    trace(r, light ? 'rgba(255, 255, 255, 0.10)' : 'rgba(0, 0, 0, 0.07)');
  }

  const grain = { color, rough };
  grainCache.set(key, grain);
  return grain;
}

// ---------------------------------------------------------------------------
// Vector motifs (each only traces a path or strokes with the active style)
// ---------------------------------------------------------------------------
function starPath(ctx: Ctx, cx: number, cy: number, outer: number, inner: number, points: number): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i * Math.PI) / points - Math.PI / 2;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
}

function sparklePath(ctx: Ctx, cx: number, cy: number, s: number): void {
  const k = s * 0.14;
  ctx.beginPath();
  ctx.moveTo(cx, cy - s);
  ctx.quadraticCurveTo(cx + k, cy - k, cx + s, cy);
  ctx.quadraticCurveTo(cx + k, cy + k, cx, cy + s);
  ctx.quadraticCurveTo(cx - k, cy + k, cx - s, cy);
  ctx.quadraticCurveTo(cx - k, cy - k, cx, cy - s);
  ctx.closePath();
}

function circle(ctx: Ctx, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

function diamondPath(ctx: Ctx, cx: number, cy: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

function strokeSnowflake(ctx: Ctx, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const at = (dist: number, off: number) =>
      [cx + Math.cos(a + off) * dist, cy + Math.sin(a + off) * dist] as const;
    ctx.moveTo(cx, cy);
    ctx.lineTo(...at(r, 0));
    for (const [root, tip] of [
      [0.42, 0.62],
      [0.66, 0.86],
    ]) {
      ctx.moveTo(...at(r * tip, 0.3));
      ctx.lineTo(...at(r * root, 0));
      ctx.lineTo(...at(r * tip, -0.3));
    }
  }
  ctx.stroke();
}

/** Traditional 운문: three curled lobes over a trailing tail */
function strokeCloud(ctx: Ctx, cx: number, cy: number, s: number): void {
  const curl = (x: number, y: number, r: number, dir: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const a = Math.PI * (dir > 0 ? 1 : 0) + dir * t * Math.PI * 2.1;
      const rr = r * (1 - t * 0.72);
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.stroke();
  };
  curl(cx - s * 0.42, cy, s * 0.36, 1);
  curl(cx + s * 0.42, cy, s * 0.36, -1);
  curl(cx, cy - s * 0.26, s * 0.42, 1);
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.95, cy + s * 0.42);
  ctx.quadraticCurveTo(cx - s * 0.3, cy + s * 0.2, cx, cy + s * 0.42);
  ctx.quadraticCurveTo(cx + s * 0.3, cy + s * 0.62, cx + s * 0.95, cy + s * 0.38);
  ctx.stroke();
}

/** 번개무늬 (key fret) unit */
function strokeFret(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.lineTo(x, y);
  ctx.lineTo(x + s, y);
  ctx.lineTo(x + s, y + s * 0.7);
  ctx.lineTo(x + s * 0.36, y + s * 0.7);
  ctx.lineTo(x + s * 0.36, y + s * 0.36);
  ctx.lineTo(x + s * 0.68, y + s * 0.36);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Template artwork
// ---------------------------------------------------------------------------
interface Frame {
  w: number;
  h: number;
  /** Motif unit: the shorter canvas side */
  u: number;
  cx: number;
  cy: number;
  labelW: number;
  labelH: number;
  layout: WrapLayout;
}

/** Runs `draw` for a top band and its mirrored bottom twin, both `inset` from the edges */
function bands(f: Frame, inset: number, height: number, draw: (y: number) => void): void {
  draw(inset);
  draw(f.h - inset - height);
}

/** Motif anchor points beside the label, repeated around the wrap (or above/below on tubes) */
function motifSpots(f: Frame): { x: number; y: number }[] {
  if (f.layout.vertical) {
    const gap = f.labelH / 2 + f.u * 0.32;
    return [
      { x: f.cx, y: f.cy - gap },
      { x: f.cx, y: f.cy + gap },
    ];
  }
  const step = f.labelW + f.u * 0.32;
  const count = Math.max(2, Math.floor(f.w / step));
  const spots: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    spots.push({ x: (f.cx + ((i + 0.5) * f.w) / count) % f.w, y: f.cy });
  }
  return spots;
}

function drawPattern(p: PrintSheet, f: Frame, pattern: PackagingPatternId, tpl: PackagingTemplateOption, sec: string): void {
  const { w, h, u } = f;
  switch (pattern) {
    case 'none':
    case 'grid':
      return;
    case 'stripes': {
      // Red / navy barber stripe bands with a whole number of repeats so the seam disappears
      const bandH = u * 0.1;
      const pairs = Math.max(4, Math.round(w / (u * 0.16)));
      const step = w / pairs;
      bands(f, 0, bandH, (y) => {
        for (let i = -1; i <= pairs; i++) {
          const x = i * step;
          const quad = (x0: number): DrawFn => (ctx) => {
            ctx.beginPath();
            ctx.moveTo(x0, y + bandH);
            ctx.lineTo(x0 + step * 0.3, y + bandH);
            ctx.lineTo(x0 + step * 0.3 + bandH * 0.6, y);
            ctx.lineTo(x0 + bandH * 0.6, y);
            ctx.closePath();
            ctx.fill();
          };
          p.ink(sec, quad(x));
          p.ink(tpl.accentColor, quad(x + step * 0.5));
        }
      });
      return;
    }
    case 'dots': {
      const cols = Math.max(4, Math.round(w / (u * 0.24)));
      const step = w / cols;
      const rows = Math.ceil(h / step) + 1;
      const palette = [sec, tpl.accentColor, tpl.foilColor];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = (c + (r % 2) * 0.5) * step;
          p.ink(palette[(c + r * 2) % 3], (ctx) => {
            circle(ctx, x, (r + 0.2) * step, u * (0.02 + hash(c + r * 31, 21) * 0.012));
            ctx.fill();
          });
        }
      }
      return;
    }
    case 'stars': {
      const count = Math.round((w * h) / (u * u * 0.045));
      for (let i = 0; i < count; i++) {
        const x = hash(i, 22) * w;
        const y = hash(i, 23) * h;
        const s = u * (0.008 + Math.pow(hash(i, 24), 3) * 0.04);
        p.foil(tpl.foilColor, (ctx) => {
          sparklePath(ctx, x, y, s);
          ctx.fill();
        });
      }
      return;
    }
    case 'waves': {
      p.foil(tpl.foilColor, (ctx) => {
        ctx.lineWidth = u * 0.006;
        for (let row = 0; row < 5; row++) {
          ctx.beginPath();
          const cycles = Math.round(w / (u * 0.24));
          for (let i = 0; i <= cycles * 12; i++) {
            const x = (i / (cycles * 12)) * w;
            ctx.lineTo(x, h - u * (0.045 + row * 0.042) + Math.sin((i / 12) * Math.PI * 2 + row) * u * 0.011);
          }
          ctx.stroke();
        }
      });
      return;
    }
    case 'sunburst': {
      const horizon = h - u * 0.24;
      const radius = u * 0.19;
      const suns = f.layout.vertical ? 1 : Math.max(1, Math.round(w / (u * 2.4)));
      for (let s = 0; s < suns; s++) {
        const sx = (f.cx + (s * w) / suns) % w;
        for (let i = 0; i <= 12; i++) {
          const a = Math.PI + (i / 12) * Math.PI;
          p.tint(rgba(tpl.accentColor, 0.16), (ctx) => {
            ctx.beginPath();
            ctx.moveTo(sx, horizon);
            ctx.lineTo(sx + Math.cos(a - 0.055) * u * 1.15, horizon + Math.sin(a - 0.055) * u * 1.15);
            ctx.lineTo(sx + Math.cos(a + 0.055) * u * 1.15, horizon + Math.sin(a + 0.055) * u * 1.15);
            ctx.closePath();
            ctx.fill();
          });
        }
        p.ink(sec, (ctx) => {
          ctx.beginPath();
          ctx.arc(sx, horizon, radius, Math.PI, Math.PI * 2);
          ctx.fill();
        });
      }
      p.tint('rgba(6, 14, 32, 0.45)', (ctx) => ctx.fillRect(0, horizon, w, h - horizon));
      drawPattern(p, f, 'waves', tpl, sec);
      return;
    }
    case 'dancheong': {
      const bandH = u * 0.085;
      const colors = [sec, '#3B8C75', tpl.accentColor, '#FAF4E6', '#24568C'];
      const cells = Math.max(1, Math.round(w / (bandH * 1.6 * colors.length))) * colors.length;
      const step = w / cells;
      bands(f, 0, bandH, (y) => {
        for (let i = 0; i < cells; i++) {
          p.ink(colors[i % colors.length], (ctx) => ctx.fillRect(i * step, y, step + 1, bandH));
          p.ink(colors[(i + 2) % colors.length], (ctx) => {
            diamondPath(ctx, (i + 0.5) * step, y + bandH / 2, step * 0.26, bandH * 0.3);
            ctx.fill();
          });
        }
      });
      bands(f, bandH + u * 0.012, u * 0.012, (y) =>
        p.foil(tpl.foilColor, (ctx) => ctx.fillRect(0, y, w, u * 0.012)),
      );
      return;
    }
  }
}

function drawTemplateArtwork(
  p: PrintSheet,
  f: Frame,
  design: PackagingDesign,
  tpl: PackagingTemplateOption,
  hasLabel: boolean,
): void {
  const { w, h, u, cx, cy, labelW, labelH } = f;
  const bg = design.backgroundColor;
  const sec = design.secondaryColor;
  const acc = tpl.accentColor;
  const foil = tpl.foilColor;
  const fine = Math.max(1.5, u * 0.004);

  const foilLines = (inset: number, thickness: number) =>
    bands(f, inset, thickness, (y) => p.foil(foil, (ctx) => ctx.fillRect(0, y, w, thickness)));

  const labelFrame = (style: 'foil' | 'ink', color: string, pad: number, radius: number, lineWidth: number) =>
    p[style](color, (ctx) => {
      ctx.lineWidth = lineWidth;
      roundedRect(ctx, cx - labelW / 2 - pad, cy - labelH / 2 - pad, labelW + pad * 2, labelH + pad * 2, radius);
      ctx.stroke();
    });

  p.surface(bg, p.paperRoughness, p.paperMetalness, (ctx) => ctx.fillRect(0, 0, w, h));

  switch (tpl.id) {
    case 'kraft-natural':
      break;

    case 'korean-retro': {
      drawPattern(p, f, design.patternId, tpl, sec);
      bands(f, u * 0.125, fine * 1.6, (y) => p.ink(sec, (ctx) => ctx.fillRect(0, y, w, fine * 1.6)));
      bands(f, u * 0.142, fine, (y) => p.ink(acc, (ctx) => ctx.fillRect(0, y, w, fine)));
      motifSpots(f).forEach(({ x, y }, i) => {
        p.ink(i % 2 === 0 ? sec : acc, (ctx) => {
          starPath(ctx, x, y, u * 0.13, u * 0.095, 12);
          ctx.fill();
        });
        p.foil(foil, (ctx) => {
          starPath(ctx, x, y, u * 0.105, u * 0.075, 12);
          ctx.fill();
        });
      });
      break;
    }

    case 'red-traditional': {
      p.tint(rgba(sec, 0.5), (ctx) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, rgba(sec, 0));
        g.addColorStop(1, rgba(sec, 0.7));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      foilLines(u * 0.03, u * 0.012);
      foilLines(u * 0.13, u * 0.006);
      const cells = Math.round(w / (u * 0.085));
      const step = w / cells;
      const size = u * 0.05;
      bands(f, u * 0.06, size, (y) =>
        p.foil(foil, (ctx) => {
          ctx.lineWidth = u * 0.007;
          ctx.lineJoin = 'miter';
          for (let i = 0; i < cells; i++) strokeFret(ctx, i * step + (step - size) / 2, y, size);
        }),
      );
      const rx = hasLabel ? labelW * 0.78 : u * 0.2;
      const ry = Math.min(hasLabel ? labelH * 0.78 : u * 0.2, h * 0.34);
      const spots = f.layout.vertical && hasLabel ? [] : [{ x: cx, y: cy }];
      if (!f.layout.vertical) motifSpots(f).forEach((s) => spots.push(s));
      spots.forEach(({ x, y }, i) => {
        const k = i === 0 ? 1 : 0.55;
        const kx = i === 0 ? rx : u * 0.2 * k;
        const ky = i === 0 ? ry : u * 0.2 * k;
        p.tint(rgba(sec, 0.55), (ctx) => {
          diamondPath(ctx, x, y, kx, ky);
          ctx.fill();
        });
        p.foil(foil, (ctx) => {
          ctx.lineWidth = u * 0.009;
          diamondPath(ctx, x, y, kx, ky);
          ctx.stroke();
          ctx.lineWidth = fine;
          diamondPath(ctx, x, y, kx * 0.9, ky * 0.9);
          ctx.stroke();
        });
      });
      break;
    }

    case 'gold-premium': {
      // Seamless soft sheen, then brushed hairlines across the whole foil stock
      p.tint(bg, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 === 0 ? shade(bg, -14) : shade(bg, 26));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      for (let y = 0; y < h; y += 2) {
        const v = hash(y, 31);
        p.surface(
          v > 0.5 ? rgba(acc, 0.05 + v * 0.05) : rgba(sec, 0.06 + v * 0.1),
          p.paperRoughness - 0.04 + v * 0.12,
          p.paperMetalness,
          (ctx) => ctx.fillRect(0, y, w, 1),
        );
      }
      [{ x: cx, y: cy }, ...(f.layout.vertical ? [] : motifSpots(f))].forEach(({ x, y }, i) => {
        const R = Math.min(u * 0.34, h * 0.36) * (i === 0 ? 1 : 0.6);
        p.tint(rgba(sec, 0.5), (ctx) => {
          ctx.lineWidth = Math.max(1, fine * 0.55);
          for (let k = 0; k < 18; k++) {
            const a = (k / 18) * Math.PI;
            ctx.beginPath();
            ctx.ellipse(x, y, R, R * 0.62, a, 0, Math.PI * 2);
            ctx.stroke();
          }
        });
      });
      bands(f, u * 0.05, u * 0.01, (y) => p.foil(acc, (ctx) => ctx.fillRect(0, y, w, u * 0.01)));
      if (hasLabel) {
        p.surface(shade(bg, 18), p.paperRoughness + 0.12, p.paperMetalness, (ctx) => {
          roundedRect(ctx, cx - labelW / 2, cy - labelH / 2, labelW, labelH, u * 0.02);
          ctx.fill();
        });
        labelFrame('foil', acc, 0, u * 0.02, fine * 1.4);
      }
      break;
    }

    case 'black-luxury': {
      const cells = Math.max(6, Math.round(w / (u * 0.07)));
      const step = w / cells;
      p.tint('rgba(255, 255, 255, 0.045)', (ctx) => {
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = -Math.ceil(h / step); i <= cells + Math.ceil(h / step); i++) {
          ctx.moveTo(i * step, 0);
          ctx.lineTo(i * step + h, h);
          ctx.moveTo(i * step, 0);
          ctx.lineTo(i * step - h, h);
        }
        ctx.stroke();
      });
      foilLines(u * 0.07, u * 0.012);
      foilLines(u * 0.095, u * 0.004);
      if (hasLabel) {
        labelFrame('foil', foil, u * 0.01, 0, fine);
      } else {
        p.foil(foil, (ctx) => {
          ctx.lineWidth = fine;
          diamondPath(ctx, cx, cy, u * 0.09, u * 0.13);
          ctx.stroke();
          diamondPath(ctx, cx, cy, u * 0.055, u * 0.08);
          ctx.stroke();
        });
      }
      break;
    }

    case 'cute-character': {
      drawPattern(p, f, design.patternId, tpl, sec);
      const spots = hasLabel ? motifSpots(f) : [{ x: cx, y: cy }, ...motifSpots(f)];
      spots.forEach(({ x, y }) => {
        const r = u * 0.12;
        // A little flame: round body with a curled tip
        p.ink(sec, (ctx) => {
          ctx.beginPath();
          ctx.moveTo(x + r * 0.1, y - r * 1.6);
          ctx.bezierCurveTo(x + r * 0.2, y - r * 0.9, x + r, y - r * 0.8, x + r, y + r * 0.1);
          ctx.arc(x, y + r * 0.1, r, 0, Math.PI);
          ctx.bezierCurveTo(x - r, y - r * 0.8, x - r * 0.3, y - r * 0.8, x + r * 0.1, y - r * 1.6);
          ctx.closePath();
          ctx.fill();
        });
        p.ink('#FFFFFF', (ctx) => {
          ctx.globalAlpha = 0.45;
          circle(ctx, x - r * 0.55, y + r * 0.38, r * 0.15);
          ctx.fill();
          circle(ctx, x + r * 0.55, y + r * 0.38, r * 0.15);
          ctx.fill();
        });
        p.ink(tpl.textColor, (ctx) => {
          circle(ctx, x - r * 0.34, y + r * 0.08, r * 0.1);
          ctx.fill();
          circle(ctx, x + r * 0.34, y + r * 0.08, r * 0.1);
          ctx.fill();
          ctx.lineWidth = r * 0.09;
          ctx.beginPath();
          ctx.arc(x, y + r * 0.2, r * 0.26, 0.15 * Math.PI, 0.85 * Math.PI);
          ctx.stroke();
        });
      });
      if (hasLabel) {
        p.ink('#FFFFFF', (ctx) => {
          roundedRect(ctx, cx - labelW / 2 - u * 0.02, cy - labelH / 2, labelW + u * 0.04, labelH, u * 0.12);
          ctx.fill();
        });
        labelFrame('ink', acc, u * 0.004, u * 0.12, fine * 2);
      }
      break;
    }

    case 'pastel-dream': {
      p.tint(bg, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, w, h * 0.12);
        [bg, sec, acc, bg, sec, acc, bg].forEach((col, i) => g.addColorStop(i / 6, col));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      for (let i = 0; i < 26; i++) {
        const x = hash(i, 41) * w;
        const y = hash(i, 42) * h;
        const r = u * (0.12 + hash(i, 43) * 0.3);
        p.tint('#ffffff', (ctx) => {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
          g.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
      drawPattern(p, f, design.patternId, tpl, sec);
      if (hasLabel) labelFrame('ink', 'rgba(255, 255, 255, 0.95)', u * 0.02, u * 0.14, fine * 1.3);
      break;
    }

    case 'neon-cyber': {
      p.tint(sec, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, rgba(sec, 0));
        g.addColorStop(1, rgba(sec, 0.95));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      const tube = (color: string, path: DrawFn) => {
        p.tint(color, (ctx) => {
          ctx.shadowColor = color;
          ctx.shadowBlur = u * 0.06;
          ctx.globalAlpha = 0.8;
          ctx.lineWidth = u * 0.016;
          path(ctx);
        });
        p.surface(color, 0.3, 0.35, (ctx) => {
          ctx.lineWidth = u * 0.013;
          path(ctx);
        });
        p.tint('rgba(255, 255, 255, 0.85)', (ctx) => {
          ctx.lineWidth = u * 0.004;
          path(ctx);
        });
      };
      const line = (y: number): DrawFn => (ctx) => {
        ctx.beginPath();
        ctx.moveTo(-10, y);
        ctx.lineTo(w + 10, y);
        ctx.stroke();
      };
      tube(acc, line(u * 0.11));
      tube(foil, line(h - u * 0.11));
      motifSpots(f).forEach(({ x, y }, i) => {
        const s = u * 0.13;
        tube(i % 2 === 0 ? foil : acc, (ctx) => {
          ctx.beginPath();
          ctx.moveTo(x + s * 0.35, y - s);
          ctx.lineTo(x - s * 0.4, y + s * 0.12);
          ctx.lineTo(x + s * 0.18, y + s * 0.12);
          ctx.lineTo(x - s * 0.3, y + s);
          ctx.stroke();
        });
      });
      break;
    }

    case 'cosmic-space': {
      for (let i = 0; i < 16; i++) {
        const x = hash(i, 51) * w;
        const y = hash(i, 52) * h;
        const r = u * (0.25 + hash(i, 53) * 0.45);
        const color = [sec, '#3B2A86', '#1C5C86'][i % 3];
        p.tint(color, (ctx) => {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, rgba(color, 0.55));
          g.addColorStop(1, rgba(color, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
      drawPattern(p, f, design.patternId, tpl, sec);
      motifSpots(f).forEach(({ x, y }, i) => {
        if (i % 2 === 0) {
          const r = u * 0.075;
          p.ink(acc, (ctx) => {
            circle(ctx, x, y, r);
            ctx.fill();
          });
          p.foil(foil, (ctx) => {
            ctx.lineWidth = fine * 1.8;
            ctx.beginPath();
            ctx.ellipse(x, y, r * 1.9, r * 0.5, -0.32, -0.15 * Math.PI, 1.15 * Math.PI);
            ctx.stroke();
          });
          return;
        }
        const pts = [
          [-0.16, -0.12],
          [-0.05, -0.02],
          [0.06, -0.11],
          [0.15, 0.02],
          [0.05, 0.14],
        ].map(([dx, dy]) => [x + dx * u, y + dy * u] as const);
        p.tint(rgba(acc, 0.7), (ctx) => {
          ctx.lineWidth = Math.max(1, fine * 0.6);
          ctx.setLineDash([u * 0.012, u * 0.014]);
          ctx.beginPath();
          pts.forEach(([px, py]) => ctx.lineTo(px, py));
          ctx.stroke();
        });
        p.foil(foil, (ctx) => {
          pts.forEach(([px, py]) => {
            sparklePath(ctx, px, py, u * 0.026);
            ctx.fill();
          });
        });
      });
      break;
    }

    case 'christmas': {
      const ribbon = u * 0.1;
      bands(f, u * 0.055, ribbon, (y) => p.ink(sec, (ctx) => ctx.fillRect(0, y, w, ribbon)));
      foilLines(u * 0.045, u * 0.01);
      foilLines(u * 0.055 + ribbon, u * 0.01);
      const spots = hasLabel ? motifSpots(f) : [{ x: cx, y: cy }, ...motifSpots(f)];
      spots.forEach(({ x, y }, i) => {
        const r = u * (i % 2 === 0 ? 0.14 : 0.11);
        if (i % 2 === 0) {
          p.foil(foil, (ctx) => {
            ctx.lineWidth = u * 0.009;
            strokeSnowflake(ctx, x, y, r);
          });
        } else {
          p.ink('rgba(255, 253, 247, 0.85)', (ctx) => {
            ctx.lineWidth = u * 0.007;
            strokeSnowflake(ctx, x, y, r);
          });
        }
      });
      break;
    }

    case 'new-year':
      drawPattern(p, f, design.patternId, tpl, sec);
      foilLines(u * 0.012, u * 0.01);
      break;

    case 'korean-dancheong':
      drawPattern(p, f, design.patternId, tpl, sec);
      (hasLabel ? motifSpots(f) : [{ x: cx, y: cy }, ...motifSpots(f)]).forEach(({ x, y }) =>
        p.foil(foil, (ctx) => {
          ctx.lineWidth = u * 0.009;
          strokeCloud(ctx, x, y, u * 0.15);
        }),
      );
      if (hasLabel) labelFrame('ink', '#3B8C75', u * 0.012, 0, fine * 1.4);
      break;

    case 'minimal-studio':
      p.ink(sec, (ctx) => ctx.fillRect(0, 0, w, u * 0.11));
      p.ink(acc, (ctx) => {
        ctx.fillRect(0, u * 0.2, w, fine * 0.8);
        ctx.fillRect(0, h - u * 0.14, w, fine * 0.8);
      });
      break;
  }
}

// ---------------------------------------------------------------------------
// User content: photo, brand, product name, stickers. Nothing is drawn unless added.
// ---------------------------------------------------------------------------
const HANGUL = /[ㄱ-ㆎ가-힣一-鿿]/;

function wrapLines(p: PrintSheet, font: string, text: string, maxWidth: number): string[] {
  if (p.measure(font, text) <= maxWidth) return [text];
  const words = text.split(/\s+/);
  if (words.length < 2) return [text];
  // Two balanced lines
  let best = [text];
  let bestWidth = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const widest = Math.max(...lines.map((l) => p.measure(font, l)));
    if (widest < bestWidth) {
      bestWidth = widest;
      best = lines;
    }
  }
  return best;
}

function drawUserContent(
  p: PrintSheet,
  f: Frame,
  design: PackagingDesign,
  tpl: PackagingTemplateOption,
  image: HTMLImageElement | null,
): void {
  const { cx, cy, labelW, labelH, u } = f;
  const name = design.productName.trim();
  const brand = design.brandName.trim();
  const fontStack = design.fontFamily || '"Pretendard Variable", sans-serif';

  // Cute and gold templates print on their own light label; otherwise contrast with the paper
  const surfaceHex = tpl.id === 'cute-character' ? '#FFFFFF' : design.backgroundColor;
  const readable = Math.abs(luminance(tpl.textColor) - luminance(surfaceHex)) > 0.35;
  const textColor = readable ? tpl.textColor : luminance(surfaceHex) > 0.5 ? '#1C1712' : '#FFF8EC';
  const useFoil = tpl.foilTitle && readable;
  const printTitle = (draw: DrawFn) =>
    useFoil ? p.foil(tpl.foilColor, draw) : p.ink(textColor, draw);

  let top = cy - labelH / 2 + u * 0.02;
  let available = labelH - u * 0.04;

  if (image) {
    const boxH = name || brand ? available * 0.58 : available;
    const ratio = image.naturalWidth / image.naturalHeight;
    const iw = Math.min(labelW, boxH * ratio);
    const ih = iw / ratio;
    const mat = u * 0.012;
    const y = top + (boxH - ih) / 2;
    p.surface('#FBF7EF', 0.6, 0, (ctx) =>
      ctx.fillRect(cx - iw / 2 - mat, y - mat, iw + mat * 2, ih + mat * 2),
    );
    p.photo(image, cx - iw / 2, y, iw, ih);
    top += boxH + mat * 2;
    available -= boxH + mat * 2;
  }

  if (!name && !brand) return;

  const text = (ctx: Ctx, font: string, value: string, x: number, y: number, align: CanvasTextAlign = 'center') => {
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
  };

  if (f.layout.vertical) {
    // Slim tube: Hangul stacks top to bottom, Latin runs along the tube
    const drawColumn = (value: string, x: number, maxSize: number, weight: number, print: (d: DrawFn) => void) => {
      if (HANGUL.test(value)) {
        const glyphs = [...value];
        const size = Math.min(maxSize, available / (glyphs.length * 1.12));
        const startY = top + available / 2 - ((glyphs.length - 1) * size * 1.12) / 2;
        print((ctx) =>
          glyphs.forEach((g, i) => text(ctx, `${weight} ${size}px ${fontStack}`, g, x, startY + i * size * 1.12)),
        );
        return;
      }
      const width = p.measure(`${weight} 100px ${fontStack}`, value);
      const size = Math.min(maxSize, (available / width) * 100);
      print((ctx) => {
        ctx.translate(x, top + available / 2);
        ctx.rotate(Math.PI / 2);
        text(ctx, `${weight} ${size}px ${fontStack}`, value, 0, 0);
      });
    };
    if (name) drawColumn(name, cx + (brand ? labelW * 0.14 : 0), labelW * 0.62, 700, printTitle);
    if (brand) {
      drawColumn(brand, name ? cx - labelW * 0.4 : cx, labelW * (name ? 0.2 : 0.4), 600, (d) => p.ink(textColor, d));
    }
    return;
  }

  const alignLeft = tpl.id === 'minimal-studio';
  const align: CanvasTextAlign = alignLeft ? 'left' : 'center';
  const x = alignLeft ? cx - labelW / 2 : cx;
  const maxWidth = labelW * 0.92;

  const probe = `700 100px ${fontStack}`;
  const lines = name ? wrapLines(p, probe, name, (maxWidth / (u * 0.13)) * 100) : [];
  const widest = Math.max(1, ...lines.map((l) => p.measure(probe, l)));
  const brandShare = brand ? available * (name ? 0.24 : 0.5) : 0;
  const nameSize = Math.min(
    u * 0.19,
    (maxWidth / widest) * 100,
    (available - brandShare) / (Math.max(1, lines.length) * 1.15),
  );
  const brandSize = brand
    ? Math.min(
        name ? Math.max(u * 0.045, nameSize * 0.32) : u * 0.11,
        (maxWidth / p.measure(`600 100px ${fontStack}`, brand)) * 100,
        brandShare,
      )
    : 0;

  const lineH = nameSize * 1.15;
  const gap = brand && name ? brandSize * 0.9 : 0;
  const blockH = brandSize + gap + lines.length * lineH;
  let y = top + available / 2 - blockH / 2;

  if (brand) {
    p.ink(textColor, (ctx) => {
      ctx.globalAlpha = name ? 0.82 : 1;
      text(ctx, `600 ${brandSize}px ${fontStack}`, brand, x, y + brandSize / 2, align);
    });
    y += brandSize + gap;
  }
  printTitle((ctx) =>
    lines.forEach((line, i) => text(ctx, `700 ${nameSize}px ${fontStack}`, line, x, y + lineH * (i + 0.5), align)),
  );
}

function drawStickers(p: PrintSheet, f: Frame, design: PackagingDesign): void {
  for (const sticker of design.stickers) {
    const x = f.cx + (sticker.x - 0.5) * f.w * f.layout.stickerSpan;
    const y = sticker.y * f.h;
    const r = f.u * 0.085 * Math.max(0.4, Math.min(2.2, sticker.scale || 1));
    const angle = ((sticker.rotation || 0) * Math.PI) / 180;
    const color = STICKER_LIBRARY.find((s) => s.emoji === sticker.emoji)?.accentColor ?? '#D63A2F';

    p.tint('rgba(20, 12, 6, 0.28)', (ctx) => {
      circle(ctx, x, y + r * 0.06, r * 1.05);
      ctx.fill();
    });
    // Die-cut vinyl: satin white border, colour disc, white glyph
    p.surface('#FFFDF8', 0.34, 0, (ctx) => {
      circle(ctx, x, y, r);
      ctx.fill();
    });
    p.surface(color, 0.3, 0, (ctx) => {
      circle(ctx, x, y, r * 0.86);
      ctx.fill();
    });
    p.surface(luminance(color) > 0.72 ? '#4A3420' : '#FFFFFF', 0.3, 0, (ctx) => {
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.font = `700 ${sticker.emoji.length >= 3 ? r * 0.62 : r * 1.1}px "Pretendard Variable", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sticker.emoji, 0, r * 0.06);
    });
  }
}

function render(
  p: PrintSheet,
  design: PackagingDesign,
  layout: WrapLayout,
  minPaperMetalness: number,
  image: HTMLImageElement | null,
): void {
  const tpl = PACKAGING_TEMPLATES.find((t) => t.id === design.templateId) ?? PACKAGING_TEMPLATES[0];
  p.paperRoughness = tpl.paperRoughness;
  p.paperMetalness = Math.max(tpl.paperMetalness, minPaperMetalness);

  const { width: w, height: h } = layout;
  const u = Math.min(w, h);
  const hasLabel = Boolean(design.productName.trim() || design.brandName.trim() || image);
  // The sunrise sits low on the sheet, so its label moves up into the sky
  const lift = tpl.id === 'new-year' && !layout.vertical ? u * 0.13 : 0;
  const frame: Frame = {
    w,
    h,
    u,
    cx: w / 2,
    cy: h * layout.labelV - lift,
    labelW: w * layout.labelWidth,
    labelH: h * layout.labelHeight,
    layout,
  };

  drawTemplateArtwork(p, frame, design, tpl, hasLabel);
  drawUserContent(p, frame, design, tpl, image);
  // Raw kraft shows its fibres clearly; printed stock is smoother
  p.overlayGrain(getPaperGrain(w, h), tpl.id === 'kraft-natural' ? 1 : tpl.paperMetalness > 0.5 ? 0.15 : 0.5);
  drawStickers(p, frame, design);
}

function toTexture(canvas: HTMLCanvasElement, colorSpace: THREE.ColorSpace): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  // glTF UVs start at the top-left, matching the canvas directly
  texture.flipY = false;
  return texture;
}

export function generatePackagingTextures(
  design: PackagingDesign,
  { fireworkType, paperMetalness = 0, onUpdated }: PackagingTextureOptions,
): PackagingTextureBundle {
  const layout = WRAP_LAYOUTS[fireworkType];
  const sheet = new PrintSheet(layout.width, layout.height);
  let image = design.customImage ? (imageCache.get(design.customImage) ?? null) : null;
  render(sheet, design, layout, paperMetalness, image);

  const map = toTexture(sheet.color, THREE.SRGBColorSpace);
  const roughnessMap = toTexture(sheet.rough, THREE.NoColorSpace);
  const metalnessMap = toTexture(sheet.metal, THREE.NoColorSpace);

  let disposed = false;
  const redraw = () => {
    if (disposed) return;
    render(sheet, design, layout, paperMetalness, image);
    map.needsUpdate = true;
    roughnessMap.needsUpdate = true;
    metalnessMap.needsUpdate = true;
    onUpdated?.();
  };

  if (design.customImage && !image) {
    const url = design.customImage;
    const pending = new Image();
    pending.onload = () => {
      imageCache.set(url, pending);
      image = pending;
      redraw();
    };
    pending.src = url;
  }

  // Web fonts load lazily per glyph subset; redraw once the ones we need arrive
  const glyphs = [design.productName, design.brandName, ...design.stickers.map((s) => s.emoji)].join('');
  if (glyphs.trim() && document.fonts) {
    const font = `700 48px ${design.fontFamily}`;
    if (!document.fonts.check(font, glyphs)) {
      document.fonts.load(font, glyphs).then(redraw, () => undefined);
    }
  }

  return {
    map,
    roughnessMap,
    metalnessMap,
    dispose: () => {
      disposed = true;
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
    },
  };
}
