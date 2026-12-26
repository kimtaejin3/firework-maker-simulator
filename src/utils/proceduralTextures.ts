import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface SurfaceMicroTextureSet {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

let cachedWood: PBRTextureSet | null = null;
let cachedSand: PBRTextureSet | null = null;
let cachedPaperFiber: SurfaceMicroTextureSet | null = null;
let cachedBrushedMetal: SurfaceMicroTextureSet | null = null;
let cachedParticleGlow: THREE.CanvasTexture | null = null;
let cachedSmokePuff: THREE.CanvasTexture | null = null;

function hash2D(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getWoodWorkbenchTextures(): PBRTextureSet {
  if (cachedWood) return cachedWood;

  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Warm artisan walnut/oak plank base
  const plankCount = 4;
  const plankH = size / plankCount;

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const toneShift = (hash2D(p, 7, 101) - 0.5) * 18;
    const baseR = Math.round(98 + toneShift);
    const baseG = Math.round(64 + toneShift * 0.72);
    const baseB = Math.round(41 + toneShift * 0.5);

    cCtx.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
    cCtx.fillRect(0, y0, size, plankH);

    rCtx.fillStyle = `rgb(${Math.round(168 + toneShift * 0.5)}, ${Math.round(168 + toneShift * 0.5)}, ${Math.round(168 + toneShift * 0.5)})`;
    rCtx.fillRect(0, y0, size, plankH);

    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, y0, size, plankH);

    // Fine wood grain fibers
    for (let i = 0; i < 120; i++) {
      const y = y0 + (i / 120) * plankH;
      const waveAmp = 1.4 + hash2D(p, i, 202) * 2.8;
      const waveFreq = 0.012 + hash2D(i, p, 303) * 0.015;
      const phase = hash2D(i, p, 404) * Math.PI * 2;
      const dark = hash2D(p, i, 505) > 0.45;
      const alpha = 0.05 + hash2D(i, p, 606) * 0.14;

      cCtx.strokeStyle = dark
        ? `rgba(42, 24, 12, ${alpha.toFixed(3)})`
        : `rgba(154, 108, 68, ${(alpha * 0.7).toFixed(3)})`;
      cCtx.lineWidth = 0.8 + hash2D(p, i, 707) * 1.4;
      cCtx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const yy = y + Math.sin(x * waveFreq + phase) * waveAmp;
        if (x === 0) cCtx.moveTo(x, yy);
        else cCtx.lineTo(x, yy);
      }
      cCtx.stroke();

      // Roughness & bump grain streaks
      rCtx.strokeStyle = dark
        ? `rgba(215, 215, 215, ${(alpha * 0.8).toFixed(3)})`
        : `rgba(130, 130, 130, ${(alpha * 0.6).toFixed(3)})`;
      rCtx.lineWidth = 1;
      rCtx.beginPath();
      rCtx.moveTo(0, y);
      rCtx.lineTo(size, y);
      rCtx.stroke();

      bCtx.strokeStyle = dark
        ? `rgba(92, 92, 92, ${(alpha * 0.9).toFixed(3)})`
        : `rgba(165, 165, 165, ${(alpha * 0.6).toFixed(3)})`;
      bCtx.lineWidth = 1;
      bCtx.beginPath();
      bCtx.moveTo(0, y);
      bCtx.lineTo(size, y);
      bCtx.stroke();
    }

    // Subtle knot in wood plank
    const knotX = 70 + hash2D(p, 19, 808) * (size - 140);
    const knotY = y0 + plankH * (0.3 + hash2D(p, 29, 909) * 0.4);
    const knotGrad = cCtx.createRadialGradient(knotX, knotY, 2, knotX, knotY, 22);
    knotGrad.addColorStop(0, 'rgba(34, 18, 8, 0.5)');
    knotGrad.addColorStop(0.55, 'rgba(58, 34, 18, 0.22)');
    knotGrad.addColorStop(1, 'rgba(58, 34, 18, 0)');
    cCtx.fillStyle = knotGrad;
    cCtx.beginPath();
    cCtx.ellipse(knotX, knotY, 24, 10, 0.08, 0, Math.PI * 2);
    cCtx.fill();

    // Plank seam bevel
    cCtx.fillStyle = 'rgba(20, 11, 5, 0.72)';
    cCtx.fillRect(0, y0, size, 2.5);
    cCtx.fillStyle = 'rgba(182, 138, 96, 0.18)';
    cCtx.fillRect(0, y0 + 2.5, size, 1.5);

    bCtx.fillStyle = '#202020';
    bCtx.fillRect(0, y0, size, 3);
    rCtx.fillStyle = '#f0f0f0';
    rCtx.fillRect(0, y0, size, 3);
  }

  cachedWood = {
    map: configureTexture(colorCanvas, 2, 2, true),
    roughnessMap: configureTexture(roughCanvas, 2, 2, false),
    bumpMap: configureTexture(bumpCanvas, 2, 2, false),
  };
  return cachedWood;
}

export function getCoastalSandTextures(): PBRTextureSet {
  if (cachedSand) return cachedSand;

  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Dark moonlit coastal beach sand
  cCtx.fillStyle = '#1f232e';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Wind-carved gentle beach ripples
  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin((y / size) * Math.PI * 16) * 0.5 + 0.5;
    const shade = Math.round(24 + wave * 14);
    cCtx.fillStyle = `rgba(${shade + 6}, ${shade + 9}, ${shade + 18}, 0.25)`;
    cCtx.fillRect(0, y, size, 2);

    const bVal = Math.round(112 + wave * 34);
    bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
    bCtx.fillRect(0, y, size, 2);
  }

  // Fine sand grain & subtle wet mica glints
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(hash2D(i, 1, 77) * size);
    const y = Math.floor(hash2D(i, 2, 88) * size);
    const v = hash2D(i, 3, 99);
    if (v > 0.965) {
      // Subtle quartz/shell micro glint
      cCtx.fillStyle = 'rgba(130, 145, 175, 0.35)';
      rCtx.fillStyle = 'rgba(95, 95, 95, 0.6)';
    } else if (v > 0.5) {
      cCtx.fillStyle = 'rgba(54, 58, 72, 0.35)';
      rCtx.fillStyle = 'rgba(230, 230, 230, 0.35)';
    } else {
      cCtx.fillStyle = 'rgba(14, 17, 25, 0.42)';
      rCtx.fillStyle = 'rgba(205, 205, 205, 0.35)';
    }
    cCtx.fillRect(x, y, 2, 2);
    rCtx.fillRect(x, y, 2, 2);

    const bGrain = Math.round(100 + v * 55);
    bCtx.fillStyle = `rgba(${bGrain}, ${bGrain}, ${bGrain}, 0.45)`;
    bCtx.fillRect(x, y, 2, 2);
  }

  cachedSand = {
    map: configureTexture(colorCanvas, 10, 10, true),
    roughnessMap: configureTexture(roughCanvas, 10, 10, false),
    bumpMap: configureTexture(bumpCanvas, 10, 10, false),
  };
  return cachedSand;
}

export function getPaperFiberTextures(): SurfaceMicroTextureSet {
  if (cachedPaperFiber) return cachedPaperFiber;

  const size = 256;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle tactile cotton/kraft fibers
  for (let i = 0; i < 1800; i++) {
    const x = hash2D(i, 11, 31) * size;
    const y = hash2D(i, 17, 37) * size;
    const len = 3 + hash2D(i, 23, 41) * 9;
    const ang = hash2D(i, 29, 43) * Math.PI * 2;
    const bright = hash2D(i, 31, 47) > 0.5;

    bCtx.strokeStyle = bright ? 'rgba(162, 162, 162, 0.28)' : 'rgba(98, 98, 98, 0.28)';
    bCtx.lineWidth = 0.7;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();

    rCtx.strokeStyle = bright ? 'rgba(235, 235, 235, 0.22)' : 'rgba(180, 180, 180, 0.22)';
    rCtx.lineWidth = 0.8;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    rCtx.stroke();
  }

  cachedPaperFiber = {
    roughnessMap: configureTexture(roughCanvas, 3, 3, false),
    bumpMap: configureTexture(bumpCanvas, 3, 3, false),
  };
  return cachedPaperFiber;
}

export function getBrushedMetalTextures(): SurfaceMicroTextureSet {
  if (cachedBrushedMetal) return cachedBrushedMetal;

  const size = 256;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  rCtx.fillStyle = '#5e5e5e';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const v = hash2D(y, 5, 512);
    const rv = Math.round(70 + v * 58);
    const bv = Math.round(114 + v * 28);
    rCtx.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
    rCtx.fillRect(0, y, size, 1);
    bCtx.fillStyle = `rgb(${bv}, ${bv}, ${bv})`;
    bCtx.fillRect(0, y, size, 1);
  }

  cachedBrushedMetal = {
    roughnessMap: configureTexture(roughCanvas, 2, 2, false),
    bumpMap: configureTexture(bumpCanvas, 2, 2, false),
  };
  return cachedBrushedMetal;
}

export function getParticleGlowTexture(): THREE.CanvasTexture {
  if (cachedParticleGlow) return cachedParticleGlow;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.45, 'rgba(255, 240, 210, 0.36)');
  grad.addColorStop(0.75, 'rgba(255, 220, 180, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 220, 180, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedParticleGlow = tex;
  return tex;
}

export function getSmokePuffTexture(): THREE.CanvasTexture {
  if (cachedSmokePuff) return cachedSmokePuff;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const lobes = [
    { x: 64, y: 64, r: 44, a: 0.42 },
    { x: 48, y: 58, r: 34, a: 0.3 },
    { x: 80, y: 60, r: 32, a: 0.28 },
    { x: 62, y: 48, r: 30, a: 0.26 },
    { x: 66, y: 78, r: 30, a: 0.24 },
  ];

  for (const lobe of lobes) {
    const grad = ctx.createRadialGradient(lobe.x, lobe.y, 0, lobe.x, lobe.y, lobe.r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${lobe.a})`);
    grad.addColorStop(0.55, `rgba(230, 235, 245, ${lobe.a * 0.45})`);
    grad.addColorStop(1, 'rgba(220, 225, 240, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lobe.x, lobe.y, lobe.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSmokePuff = tex;
  return tex;
}
