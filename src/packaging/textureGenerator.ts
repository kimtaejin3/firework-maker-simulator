import * as THREE from 'three';
import type { PackagingDesign, PackagingPatternId } from '../types/firework';

export interface PackagingTextureBundle {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const TEX_SIZE = 1024;
const imageCache = new Map<string, HTMLImageElement>();

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 24, g: 32, b: 56 };
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function getLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function adjustHex(hex: string, delta: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clampByte(r + delta)}, ${clampByte(g + delta)}, ${clampByte(b + delta)})`;
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawStarShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points = 5,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawFourPointSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx + size * 0.16, cy - size * 0.16, cx + size, cy);
  ctx.quadraticCurveTo(cx + size * 0.16, cy + size * 0.16, cx, cy + size);
  ctx.quadraticCurveTo(cx - size * 0.16, cy + size * 0.16, cx - size, cy);
  ctx.quadraticCurveTo(cx - size * 0.16, cy - size * 0.16, cx, cy - size);
  ctx.closePath();
}

function drawSnowflake(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.22, -r * 0.78);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(r * 0.22, -r * 0.78);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCloudMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(-48, 12);
  ctx.bezierCurveTo(-48, -10, -24, -14, -16, -2);
  ctx.bezierCurveTo(-12, -24, 18, -24, 22, -4);
  ctx.bezierCurveTo(36, -12, 52, -2, 46, 12);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawDancheongLotus(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
): void {
  const petals = 8;
  ctx.save();
  ctx.translate(cx, cy);

  // Outer petal ring (vermilion & gold)
  for (let i = 0; i < petals; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / petals);
    ctx.fillStyle = i % 2 === 0 ? '#d9483b' : '#2a7b6f';
    ctx.beginPath();
    ctx.ellipse(0, -radius * 0.58, radius * 0.22, radius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f5d27a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Middle blue ring
  ctx.fillStyle = '#254e8a';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff5d6';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Golden center
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPatternOverlay(
  ctx: CanvasRenderingContext2D,
  patternId: PackagingPatternId,
  secondaryColor: string,
  subtleAlpha: number,
): void {
  if (patternId === 'none') return;
  ctx.save();
  ctx.strokeStyle = rgba(secondaryColor, subtleAlpha);
  ctx.fillStyle = rgba(secondaryColor, subtleAlpha);

  switch (patternId) {
    case 'stripes': {
      ctx.lineWidth = 10;
      for (let i = -TEX_SIZE; i < TEX_SIZE * 2; i += 48) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + TEX_SIZE * 0.5, TEX_SIZE);
        ctx.stroke();
      }
      break;
    }
    case 'dots': {
      for (let y = 24; y < TEX_SIZE; y += 52) {
        for (let x = 24; x < TEX_SIZE; x += 52) {
          const offsetX = (Math.floor(y / 52) % 2) * 26;
          ctx.beginPath();
          ctx.arc((x + offsetX) % TEX_SIZE, y, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'stars': {
      for (let i = 0; i < 42; i++) {
        const x = ((i * 197 + 73) % (TEX_SIZE - 40)) + 20;
        const y = ((i * 313 + 41) % (TEX_SIZE - 40)) + 20;
        const s = 6 + (i % 4) * 4;
        drawFourPointSparkle(ctx, x, y, s);
        ctx.fill();
      }
      break;
    }
    case 'waves': {
      ctx.lineWidth = 2.5;
      for (let row = 0; row < 12; row++) {
        const y = 70 + row * 82;
        for (let col = -1; col < 14; col++) {
          const cx = col * 84 + (row % 2) * 42;
          ctx.beginPath();
          ctx.arc(cx, y, 42, Math.PI, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, y, 26, Math.PI, Math.PI * 2);
          ctx.stroke();
        }
      }
      break;
    }
    case 'grid': {
      ctx.lineWidth = 1.5;
      for (let i = 0; i <= TEX_SIZE; i += 48) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, TEX_SIZE);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(TEX_SIZE, i);
        ctx.stroke();
      }
      break;
    }
    case 'sunburst': {
      ctx.save();
      ctx.translate(TEX_SIZE / 2, TEX_SIZE / 2);
      const rays = 24;
      for (let i = 0; i < rays; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        const a1 = (i / rays) * Math.PI * 2;
        const a2 = ((i + 0.42) / rays) * Math.PI * 2;
        ctx.lineTo(Math.cos(a1) * 760, Math.sin(a1) * 760);
        ctx.lineTo(Math.cos(a2) * 760, Math.sin(a2) * 760);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'dancheong': {
      ctx.lineWidth = 3;
      for (let x = 64; x < TEX_SIZE; x += 128) {
        ctx.strokeRect(x - 24, 48, 48, 48);
        ctx.strokeRect(x - 24, TEX_SIZE - 96, 48, 48);
      }
      break;
    }
  }
  ctx.restore();
}

function drawTemplateArtwork(
  ctx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  design: PackagingDesign,
): { titleColor: string; subtitleColor: string; frameHighlight: string } {
  const bg = design.backgroundColor;
  const sec = design.secondaryColor;
  const isLightBg = getLuminance(bg) > 0.52;

  // Base background gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, TEX_SIZE);
  baseGrad.addColorStop(0, adjustHex(bg, 12));
  baseGrad.addColorStop(0.5, bg);
  baseGrad.addColorStop(1, adjustHex(bg, -18));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Base matte paper roughness (higher = more matte)
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  let titleColor = isLightBg ? '#1b1d24' : '#fff9ea';
  let subtitleColor = sec;
  let frameHighlight = sec;

  switch (design.templateId) {
    case 'korean-retro': {
      // Vintage Korean poster sunburst & halftone framing
      drawPatternOverlay(ctx, 'sunburst', sec, 0.14);
      // Side retro striped bands
      ctx.fillStyle = rgba(sec, 0.9);
      ctx.fillRect(0, 40, TEX_SIZE, 28);
      ctx.fillRect(0, TEX_SIZE - 68, TEX_SIZE, 28);
      ctx.fillStyle = '#1f2b3d';
      ctx.fillRect(0, 74, TEX_SIZE, 8);
      ctx.fillRect(0, TEX_SIZE - 82, TEX_SIZE, 8);

      // Central vintage label panel
      drawRoundedRect(ctx, 210, 170, 604, 684, 24);
      ctx.fillStyle = rgba(bg, 0.94);
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = sec;
      ctx.stroke();

      drawRoundedRect(ctx, 228, 188, 568, 648, 16);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#1f2b3d';
      ctx.stroke();

      // Retro red Korean seal stamp (도장)
      ctx.save();
      ctx.translate(720, 742);
      ctx.rotate(-0.08);
      drawRoundedRect(ctx, -40, -40, 80, 80, 10);
      ctx.fillStyle = '#c83e2b';
      ctx.fill();
      ctx.strokeStyle = '#f8ead2';
      ctx.lineWidth = 3;
      ctx.strokeRect(-32, -32, 64, 64);
      ctx.fillStyle = '#f8ead2';
      ctx.font = '700 28px "Noto Serif KR", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('특선', 0, 2);
      ctx.restore();

      titleColor = '#1f2b3d';
      subtitleColor = sec;
      frameHighlight = sec;
      break;
    }

    case 'red-traditional': {
      drawPatternOverlay(ctx, 'waves', sec, 0.16);
      // Gold horizontal trim bands (shiny in roughness map)
      ctx.fillStyle = sec;
      ctx.fillRect(0, 44, TEX_SIZE, 16);
      ctx.fillRect(0, 70, TEX_SIZE, 5);
      ctx.fillRect(0, TEX_SIZE - 60, TEX_SIZE, 16);
      ctx.fillRect(0, TEX_SIZE - 75, TEX_SIZE, 5);

      rCtx.fillStyle = '#3c3c3c';
      rCtx.fillRect(0, 44, TEX_SIZE, 32);
      rCtx.fillRect(0, TEX_SIZE - 76, TEX_SIZE, 32);

      // Traditional gold double frame
      ctx.strokeStyle = sec;
      ctx.lineWidth = 6;
      drawRoundedRect(ctx, 210, 150, 604, 724, 34);
      ctx.stroke();
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, 228, 168, 568, 688, 24);
      ctx.stroke();

      // Auspicious cloud motifs on flanks
      ctx.strokeStyle = rgba(sec, 0.65);
      ctx.lineWidth = 4;
      drawCloudMotif(ctx, 110, 320, 1.3);
      drawCloudMotif(ctx, 110, 690, 1.15);
      drawCloudMotif(ctx, 914, 320, 1.3);
      drawCloudMotif(ctx, 914, 690, 1.15);

      titleColor = '#fff4d4';
      subtitleColor = sec;
      frameHighlight = sec;
      break;
    }

    case 'gold-premium': {
      // Champagne metallic sheen
      const sheen = ctx.createLinearGradient(0, 0, TEX_SIZE, TEX_SIZE);
      sheen.addColorStop(0, adjustHex(bg, 38));
      sheen.addColorStop(0.35, bg);
      sheen.addColorStop(0.55, adjustHex(bg, 45));
      sheen.addColorStop(1, adjustHex(bg, -35));
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      rCtx.fillStyle = '#4c4c4c';
      rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      // Art-Deco sunburst geometry
      ctx.save();
      ctx.strokeStyle = rgba(sec, 0.25);
      ctx.lineWidth = 3;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(512, 512);
        ctx.lineTo(512 + Math.cos(a) * 680, 512 + Math.sin(a) * 680);
        ctx.stroke();
      }
      ctx.restore();

      // Onyx central Art Deco plaque
      ctx.fillStyle = sec;
      drawRoundedRect(ctx, 232, 190, 560, 644, 18);
      ctx.fill();
      ctx.strokeStyle = '#fff1be';
      ctx.lineWidth = 5;
      drawRoundedRect(ctx, 248, 206, 528, 612, 12);
      ctx.stroke();

      // Matte black center contrasts with metallic gold outer
      rCtx.fillStyle = '#b8b8b8';
      drawRoundedRect(rCtx, 232, 190, 560, 644, 18);
      rCtx.fill();

      titleColor = '#fff4cc';
      subtitleColor = bg;
      frameHighlight = '#fff1be';
      break;
    }

    case 'black-luxury': {
      // Subtle diagonal architectural sheen
      ctx.strokeStyle = rgba(sec, 0.09);
      ctx.lineWidth = 1.5;
      for (let i = -TEX_SIZE; i < TEX_SIZE * 2; i += 36) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + TEX_SIZE, TEX_SIZE);
        ctx.stroke();
      }

      // Ultra-refined foil filigree frame
      ctx.strokeStyle = sec;
      ctx.lineWidth = 3;
      ctx.strokeRect(216, 152, 592, 720);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(232, 168, 560, 688);

      // Gold foil corner ornaments
      const corners = [
        [216, 152],
        [808, 152],
        [216, 872],
        [808, 872],
      ];
      ctx.fillStyle = sec;
      for (const [cx, cy] of corners) {
        drawFourPointSparkle(ctx, cx, cy, 16);
        ctx.fill();
      }

      // Shiny foil lines on roughness map
      rCtx.strokeStyle = '#2a2a2a';
      rCtx.lineWidth = 8;
      rCtx.strokeRect(216, 152, 592, 720);

      // Minimalist diamond crest at top
      ctx.save();
      ctx.translate(512, 274);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = sec;
      ctx.lineWidth = 3;
      ctx.strokeRect(-26, -26, 52, 52);
      ctx.restore();

      titleColor = '#f7e6b7';
      subtitleColor = sec;
      frameHighlight = sec;
      break;
    }

    case 'cute-character': {
      // Soft gradient & polka dots
      const pastel = ctx.createLinearGradient(0, 0, 0, TEX_SIZE);
      pastel.addColorStop(0, bg);
      pastel.addColorStop(1, '#fff2eb');
      ctx.fillStyle = pastel;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      drawPatternOverlay(ctx, 'dots', sec, 0.16);

      // Scalloped cute top & bottom trim
      ctx.fillStyle = sec;
      for (let x = 0; x <= TEX_SIZE; x += 64) {
        ctx.beginPath();
        ctx.arc(x, 38, 36, 0, Math.PI);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, TEX_SIZE - 38, 36, Math.PI, Math.PI * 2);
        ctx.fill();
      }

      // White cloud-like rounded hero badge
      drawRoundedRect(ctx, 212, 196, 600, 628, 64);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = sec;
      ctx.stroke();

      // Kawaii smiling star character (left flank)
      const drawKawaiiStar = (cx: number, cy: number, r: number) => {
        ctx.save();
        drawStarShape(ctx, cx, cy, r, r * 0.5, 5);
        ctx.fillStyle = '#ffd659';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#ff9a3d';
        ctx.stroke();
        // Cute eyes & blush
        ctx.fillStyle = '#33242c';
        ctx.beginPath();
        ctx.arc(cx - 14, cy - 4, 4.5, 0, Math.PI * 2);
        ctx.arc(cx + 14, cy - 4, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 112, 150, 0.6)';
        ctx.beginPath();
        ctx.arc(cx - 22, cy + 6, 6, 0, Math.PI * 2);
        ctx.arc(cx + 22, cy + 6, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#33242c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy + 4, 8, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
        ctx.restore();
      };
      drawKawaiiStar(112, 480, 62);
      drawKawaiiStar(912, 480, 62);

      titleColor = '#3a2433';
      subtitleColor = sec;
      frameHighlight = '#4c9aff';
      break;
    }

    case 'pastel-dream': {
      // Watercolor dreamy aurora wash
      const blobs = [
        { x: 220, y: 240, r: 420, c: rgba(bg, 0.8) },
        { x: 780, y: 310, r: 440, c: rgba(sec, 0.65) },
        { x: 520, y: 760, r: 460, c: 'rgba(255, 182, 214, 0.62)' },
        { x: 180, y: 800, r: 360, c: 'rgba(176, 224, 255, 0.55)' },
      ];
      ctx.fillStyle = '#f8f3ff';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      for (const b of blobs) {
        const g = ctx.createRadialGradient(b.x, b.y, 10, b.x, b.y, b.r);
        g.addColorStop(0, b.c);
        g.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      }

      // Frosted dreamy oval frame
      drawRoundedRect(ctx, 224, 178, 576, 668, 120);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 6;
      ctx.stroke();

      // Delicate white diamond sparkles
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      for (let i = 0; i < 24; i++) {
        const sx = ((i * 179 + 60) % 940) + 42;
        const sy = ((i * 263 + 80) % 880) + 72;
        drawFourPointSparkle(ctx, sx, sy, 8 + (i % 3) * 5);
        ctx.fill();
      }

      titleColor = '#3a2d54';
      subtitleColor = '#7d5ba6';
      frameHighlight = '#ffffff';
      break;
    }

    case 'neon-cyber': {
      // Deep cyber indigo with magenta/cyan scanlines & perspective grid
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      // Perspective horizon grid at bottom
      ctx.strokeStyle = rgba('#24f0ff', 0.34);
      ctx.lineWidth = 2;
      for (let y = 660; y <= TEX_SIZE; y += 30) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(TEX_SIZE, y);
        ctx.stroke();
      }
      for (let x = -400; x <= TEX_SIZE + 400; x += 80) {
        ctx.beginPath();
        ctx.moveTo(512, 620);
        ctx.lineTo(x, TEX_SIZE);
        ctx.stroke();
      }

      // Horizontal neon laser bars
      ctx.save();
      ctx.shadowColor = sec;
      ctx.shadowBlur = 22;
      ctx.strokeStyle = sec;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 88);
      ctx.lineTo(TEX_SIZE, 88);
      ctx.moveTo(0, TEX_SIZE - 88);
      ctx.lineTo(TEX_SIZE, TEX_SIZE - 88);
      ctx.stroke();

      // Glowing cyber diamond wireframe behind title
      ctx.strokeStyle = '#24f0ff';
      ctx.shadowColor = '#24f0ff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(512, 180);
      ctx.lineTo(790, 512);
      ctx.lineTo(512, 844);
      ctx.lineTo(234, 512);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // High-gloss cyber stripes in roughness map
      rCtx.fillStyle = '#404040';
      rCtx.fillRect(0, 76, TEX_SIZE, 24);
      rCtx.fillRect(0, TEX_SIZE - 100, TEX_SIZE, 24);

      titleColor = '#ffffff';
      subtitleColor = '#24f0ff';
      frameHighlight = sec;
      break;
    }

    case 'cosmic-space': {
      // Deep nebula clouds
      const neb1 = ctx.createRadialGradient(340, 320, 20, 340, 320, 420);
      neb1.addColorStop(0, rgba(sec, 0.55));
      neb1.addColorStop(1, 'rgba(11, 18, 43, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      const neb2 = ctx.createRadialGradient(740, 680, 20, 740, 680, 390);
      neb2.addColorStop(0, 'rgba(34, 178, 224, 0.42)');
      neb2.addColorStop(1, 'rgba(11, 18, 43, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      // Starfield
      for (let i = 0; i < 160; i++) {
        const sx = (i * 211 + 37) % TEX_SIZE;
        const sy = (i * 389 + 53) % TEX_SIZE;
        const sr = i % 9 === 0 ? 3.2 : 1.5;
        ctx.fillStyle = i % 5 === 0 ? '#ffe699' : 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Stylized ringed Saturn planet on left & right wrap
      const drawSaturn = (cx: number, cy: number, r: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = '#f3c969';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9ce4ff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.9, r * 0.45, -0.32, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      };
      drawSaturn(118, 360, 32);
      drawSaturn(906, 650, 28);

      // Orbital ring framing the center
      ctx.strokeStyle = 'rgba(255, 224, 125, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(512, 512, 290, 340, 0, 0, Math.PI * 2);
      ctx.stroke();

      titleColor = '#ffffff';
      subtitleColor = '#ffe07d';
      frameHighlight = '#9ce4ff';
      break;
    }

    case 'christmas': {
      // Pine green + crimson diagonal tartan accents
      drawPatternOverlay(ctx, 'stripes', sec, 0.28);

      // Wide festive crimson ribbon bands with gold borders
      ctx.fillStyle = sec;
      ctx.fillRect(0, 62, TEX_SIZE, 64);
      ctx.fillRect(0, TEX_SIZE - 126, TEX_SIZE, 64);
      ctx.fillStyle = '#f5d27a';
      ctx.fillRect(0, 56, TEX_SIZE, 8);
      ctx.fillRect(0, 126, TEX_SIZE, 8);
      ctx.fillRect(0, TEX_SIZE - 134, TEX_SIZE, 8);
      ctx.fillRect(0, TEX_SIZE - 62, TEX_SIZE, 8);

      // Crisp winter snowflakes
      ctx.strokeStyle = 'rgba(255, 250, 238, 0.72)';
      ctx.lineWidth = 3;
      const flakes = [
        [110, 280, 44],
        [910, 280, 44],
        [135, 720, 34],
        [885, 720, 34],
        [512, 240, 32],
      ];
      for (const [fx, fy, fr] of flakes) {
        drawSnowflake(ctx, fx, fy, fr);
      }

      // Gold-bordered festive card
      drawRoundedRect(ctx, 222, 198, 580, 628, 28);
      ctx.fillStyle = 'rgba(13, 52, 38, 0.88)';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#f5d27a';
      ctx.stroke();

      rCtx.fillStyle = '#3d3d3d';
      rCtx.fillRect(0, 56, TEX_SIZE, 78);
      rCtx.fillRect(0, TEX_SIZE - 134, TEX_SIZE, 78);

      titleColor = '#fff9ea';
      subtitleColor = '#f5d27a';
      frameHighlight = '#f5d27a';
      break;
    }

    case 'new-year': {
      // Midnight navy with radiant golden rising sun & horizon
      drawPatternOverlay(ctx, 'sunburst', sec, 0.14);

      // Golden rising sun arch behind center
      const sunGrad = ctx.createRadialGradient(512, 420, 20, 512, 420, 240);
      sunGrad.addColorStop(0, rgba(sec, 0.42));
      sunGrad.addColorStop(0.6, rgba(sec, 0.12));
      sunGrad.addColorStop(1, 'rgba(16, 29, 59, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      // Stylized gold wave horizon at bottom
      ctx.strokeStyle = rgba(sec, 0.52);
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        for (let x = 0; x <= TEX_SIZE; x += 24) {
          const y = 820 + i * 28 + Math.sin(x * 0.025 + i) * 14;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Gold celebratory border bands
      ctx.fillStyle = sec;
      ctx.fillRect(0, 46, TEX_SIZE, 12);
      ctx.fillRect(0, TEX_SIZE - 58, TEX_SIZE, 12);

      // Luxury framed centerpiece
      ctx.strokeStyle = sec;
      ctx.lineWidth = 4;
      drawRoundedRect(ctx, 218, 158, 588, 636, 24);
      ctx.stroke();

      // Shimmering sparkles
      ctx.fillStyle = '#fff1b8';
      for (const [sx, sy, sz] of [
        [120, 260, 18],
        [904, 260, 18],
        [140, 620, 14],
        [884, 620, 14],
      ]) {
        drawFourPointSparkle(ctx, sx, sy, sz);
        ctx.fill();
      }

      rCtx.fillStyle = '#383838';
      rCtx.fillRect(0, 46, TEX_SIZE, 14);
      rCtx.fillRect(0, TEX_SIZE - 58, TEX_SIZE, 14);

      titleColor = '#fff9ea';
      subtitleColor = sec;
      frameHighlight = sec;
      break;
    }

    case 'korean-dancheong': {
      // Dancheong traditional borders in obangsaek accents
      const bandColors = ['#d9483b', '#f2c14e', '#254e8a', '#f7f3e8'];
      bandColors.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(0, 28 + i * 16, TEX_SIZE, 14);
        ctx.fillRect(0, TEX_SIZE - 42 - i * 16, TEX_SIZE, 14);
      });

      // Traditional lattice blocks
      ctx.strokeStyle = 'rgba(242, 193, 78, 0.55)';
      ctx.lineWidth = 3;
      for (let x = 24; x < TEX_SIZE; x += 64) {
        ctx.strokeRect(x, 102, 44, 44);
        ctx.strokeRect(x, TEX_SIZE - 146, 44, 44);
      }

      // Lotus medallions on wrap flanks
      drawDancheongLotus(ctx, 108, 512, 74);
      drawDancheongLotus(ctx, 916, 512, 74);

      // Central traditional lacquered plaque
      drawRoundedRect(ctx, 224, 188, 576, 648, 22);
      ctx.fillStyle = 'rgba(18, 46, 42, 0.92)';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = sec;
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f2c14e';
      drawRoundedRect(ctx, 240, 204, 544, 616, 14);
      ctx.stroke();

      titleColor = '#fff7e0';
      subtitleColor = '#f2c14e';
      frameHighlight = sec;
      break;
    }

    case 'minimal-studio': {
      // Gallery Swiss editorial grid
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

      // Subtle architectural grid hairlines
      ctx.strokeStyle = rgba(sec, 0.12);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(220, 0);
      ctx.lineTo(220, TEX_SIZE);
      ctx.moveTo(804, 0);
      ctx.lineTo(804, TEX_SIZE);
      ctx.moveTo(0, 210);
      ctx.lineTo(TEX_SIZE, 210);
      ctx.moveTo(0, 814);
      ctx.lineTo(TEX_SIZE, 814);
      ctx.stroke();

      // Clean architectural vermilion/accent bar
      ctx.fillStyle = '#d96b38';
      ctx.fillRect(240, 250, 120, 12);
      ctx.fillRect(240, 756, 544, 4);

      // Minimal index marks on flanks
      ctx.fillStyle = rgba(sec, 0.5);
      ctx.font = '600 18px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('EDITION // ATELIER', 48, 512);
      ctx.fillText('VIRTUAL PYRO ART', 828, 512);

      titleColor = sec;
      subtitleColor = '#d96b38';
      frameHighlight = sec;
      break;
    }
  }

  // Optional user-selected secondary pattern overlay (subtle)
  if (
    design.patternId !== 'none' &&
    design.templateId !== 'korean-retro' &&
    design.templateId !== 'red-traditional' &&
    design.templateId !== 'cute-character' &&
    design.templateId !== 'christmas' &&
    design.templateId !== 'new-year'
  ) {
    drawPatternOverlay(ctx, design.patternId, sec, 0.08);
  }

  return { titleColor, subtitleColor, frameHighlight };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const trimmed = text.trim() || 'FIREWORK';
  if (ctx.measureText(trimmed).width <= maxWidth) {
    return [trimmed];
  }
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function drawPaperGrainOverlay(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.globalAlpha = 0.055;
  for (let i = 0; i < 4200; i++) {
    const x = (i * 733 + 19) % TEX_SIZE;
    const y = (i * 419 + 53) % TEX_SIZE;
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

function renderPackagingCanvas(
  colorCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement,
  design: PackagingDesign,
  collectionNumber: string,
  loadedCustomImg: HTMLImageElement | null,
): void {
  const ctx = colorCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  if (!ctx || !rCtx) return;

  const { titleColor, subtitleColor, frameHighlight } = drawTemplateArtwork(ctx, rCtx, design);

  // Optional custom uploaded artwork image rendered in clean framed showcase
  if (loadedCustomImg && loadedCustomImg.complete && loadedCustomImg.naturalWidth > 0) {
    ctx.save();
    const boxX = 332;
    const boxY = 305;
    const boxW = 360;
    const boxH = 215;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.clip();

    const imgRatio = loadedCustomImg.naturalWidth / loadedCustomImg.naturalHeight;
    const boxRatio = boxW / boxH;
    let drawW = boxW;
    let drawH = boxH;
    let offsetX = boxX;
    let offsetY = boxY;
    if (imgRatio > boxRatio) {
      drawW = boxH * imgRatio;
      offsetX = boxX - (drawW - boxW) / 2;
    } else {
      drawH = boxW / imgRatio;
      offsetY = boxY - (drawH - boxH) / 2;
    }
    ctx.drawImage(loadedCustomImg, offsetX, offsetY, drawW, drawH);
    ctx.restore();

    ctx.strokeStyle = frameHighlight;
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.stroke();

    // Glossy photo print surface on roughness map
    rCtx.fillStyle = '#363636';
    drawRoundedRect(rCtx, boxX, boxY, boxW, boxH, 16);
    rCtx.fill();
  }

  const fontStack = design.fontFamily || '"Pretendard Variable", sans-serif';
  const hasCustomImage = Boolean(loadedCustomImg && loadedCustomImg.complete);

  // Brand name header
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = subtitleColor;
  ctx.font = `700 24px ${fontStack}`;
  const brandLabel = (design.brandName || 'TAESUN FIREWORKS').toUpperCase();
  ctx.fillText(brandLabel, TEX_SIZE / 2, 232, 510);

  // Decorative divider hairline under brand
  ctx.strokeStyle = rgba(frameHighlight, 0.7);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(392, 262);
  ctx.lineTo(632, 262);
  ctx.stroke();

  // Logo / Edition badge text
  if (design.logoText.trim()) {
    ctx.fillStyle = rgba(frameHighlight, 0.92);
    ctx.font = `600 26px ${fontStack}`;
    ctx.fillText(design.logoText.trim(), TEX_SIZE / 2, hasCustomImage ? 556 : 362, 480);
  }

  // Main Product Name (hero typography)
  ctx.fillStyle = titleColor;
  ctx.font = `800 58px ${fontStack}`;
  const titleLines = wrapTextLines(ctx, design.productName || '2027 GOLDEN NIGHT', 500, 2);
  const titleBaseY = hasCustomImage ? 626 : 488;
  const lineHeight = 68;
  titleLines.forEach((line, idx) => {
    const y = titleBaseY + (idx - (titleLines.length - 1) / 2) * lineHeight;
    ctx.fillText(line, TEX_SIZE / 2, y, 510);
  });

  // Make hero text subtly embossed/glossy in roughness map
  rCtx.save();
  rCtx.textAlign = 'center';
  rCtx.textBaseline = 'middle';
  rCtx.fillStyle = '#484848';
  rCtx.font = `800 58px ${fontStack}`;
  titleLines.forEach((line, idx) => {
    const y = titleBaseY + (idx - (titleLines.length - 1) / 2) * lineHeight;
    rCtx.fillText(line, TEX_SIZE / 2, y, 510);
  });
  rCtx.restore();

  // Bottom specification & collection serial stamp
  ctx.fillStyle = rgba(titleColor, 0.72);
  ctx.font = '600 20px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`COLLECTION ${collectionNumber}  •  ATELIER EDITION`, TEX_SIZE / 2, 742, 500);
  ctx.restore();

  // Stickers overlay (x, y normalized 0..1 mapped across the hero front & sides)
  for (const sticker of design.stickers) {
    const sx = sticker.x * TEX_SIZE;
    const sy = sticker.y * TEX_SIZE;
    const scale = Math.max(0.4, Math.min(2.2, sticker.scale || 1));
    const rad = ((sticker.rotation || 0) * Math.PI) / 180;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rad);
    ctx.scale(scale, scale);

    // Subtle circular foil sticker seal backing
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

    ctx.fillStyle = 'rgba(255, 250, 236, 0.94)';
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = frameHighlight;
    ctx.stroke();

    ctx.fillStyle = '#1b1d24';
    const isShortNumber = sticker.emoji.length >= 3;
    ctx.font = isShortNumber
      ? '800 22px "Pretendard Variable", sans-serif'
      : '700 36px "Pretendard Variable", "Noto Serif KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sticker.emoji, 0, 2);
    ctx.restore();

    // Glossy vinyl sticker finish on roughness map
    rCtx.save();
    rCtx.translate(sx, sy);
    rCtx.scale(scale, scale);
    rCtx.fillStyle = '#2e2e2e';
    rCtx.beginPath();
    rCtx.arc(0, 0, 38, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  }

  // Subtle paper fiber grain overlay
  drawPaperGrainOverlay(ctx);
}

export function generatePackagingTextures(
  design: PackagingDesign,
  collectionNumber = '#001',
  onImageLoaded?: () => void,
): PackagingTextureBundle {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = TEX_SIZE;
  colorCanvas.height = TEX_SIZE;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = TEX_SIZE;
  roughCanvas.height = TEX_SIZE;

  const cachedImg = design.customImage ? imageCache.get(design.customImage) ?? null : null;
  renderPackagingCanvas(colorCanvas, roughCanvas, design, collectionNumber, cachedImg);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  // Load uncached customImage asynchronously and refresh CanvasTexture in place
  if (design.customImage && !cachedImg && typeof Image !== 'undefined') {
    const imgUrl = design.customImage;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(imgUrl, img);
      renderPackagingCanvas(colorCanvas, roughCanvas, design, collectionNumber, img);
      map.needsUpdate = true;
      roughnessMap.needsUpdate = true;
      onImageLoaded?.();
    };
    img.src = imgUrl;
  }

  return { map, roughnessMap };
}

export function disposePackagingTextures(bundle: PackagingTextureBundle | null | undefined): void {
  if (!bundle) return;
  bundle.map.dispose();
  bundle.roughnessMap.dispose();
}
