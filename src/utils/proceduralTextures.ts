import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

let cachedPlaster: PBRTextureSet | null = null;
let cachedSand: PBRTextureSet | null = null;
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
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Warm limewashed plaster for the atelier walls */
export function getPlasterTextures(): PBRTextureSet {
  if (cachedPlaster) return cachedPlaster;

  const size = 1024;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  };
  const colorCanvas = make();
  const roughCanvas = make();
  const bumpCanvas = make();
  const c = colorCanvas.getContext('2d')!;
  const r = roughCanvas.getContext('2d')!;
  const b = bumpCanvas.getContext('2d')!;

  c.fillStyle = '#3B2D23';
  c.fillRect(0, 0, size, size);
  r.fillStyle = '#ebebeb';
  r.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  // Draws wrapped around every edge so the texture tiles
  const tiled = (x: number, y: number, reach: number, draw: (x: number, y: number) => void) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px > -reach && px < size + reach && py > -reach && py < size + reach) draw(px, py);
      }
    }
  };

  // Cloudy limewash depth
  for (let i = 0; i < 70; i++) {
    const radius = 60 + hash2D(i, 3, 601) * 200;
    const tone = hash2D(i, 4, 602) > 0.5 ? '104, 80, 60' : '42, 31, 24';
    const alpha = 0.12 + hash2D(i, 5, 603) * 0.16;
    tiled(hash2D(i, 1, 604) * size, hash2D(i, 2, 605) * size, radius, (x, y) => {
      const g = c.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgba(${tone}, ${alpha})`);
      g.addColorStop(1, `rgba(${tone}, 0)`);
      c.fillStyle = g;
      c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    });
  }

  // Crossed brush and trowel strokes
  for (let i = 0; i < 900; i++) {
    const len = 30 + hash2D(i, 13, 606) * 110;
    const angle = (hash2D(i, 14, 607) > 0.5 ? 0.7 : -0.7) + (hash2D(i, 15, 608) - 0.5) * 0.9;
    const light = hash2D(i, 16, 609) > 0.5;
    const width = 3 + hash2D(i, 17, 610) * 12;
    tiled(hash2D(i, 11, 611) * size, hash2D(i, 12, 612) * size, len, (x, y) => {
      const stroke = (ctx: CanvasRenderingContext2D, style: string) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(
          x + Math.cos(angle + 0.25) * len * 0.5,
          y + Math.sin(angle + 0.25) * len * 0.5,
          x + Math.cos(angle) * len,
          y + Math.sin(angle) * len,
        );
        ctx.stroke();
      };
      stroke(c, light ? 'rgba(122, 96, 72, 0.055)' : 'rgba(30, 21, 15, 0.065)');
      stroke(b, light ? 'rgba(200, 200, 200, 0.09)' : 'rgba(50, 50, 50, 0.09)');
    });
  }

  // Sandy tooth
  for (let i = 0; i < 9000; i++) {
    const x = hash2D(i, 21, 613) * size;
    const y = hash2D(i, 22, 614) * size;
    const light = hash2D(i, 23, 615) > 0.5;
    c.fillStyle = light ? 'rgba(150, 120, 92, 0.10)' : 'rgba(20, 13, 9, 0.14)';
    c.fillRect(x, y, 1.5, 1.5);
    b.fillStyle = light ? 'rgba(220, 220, 220, 0.25)' : 'rgba(30, 30, 30, 0.25)';
    b.fillRect(x, y, 1.5, 1.5);
  }

  cachedPlaster = {
    map: configureTexture(colorCanvas, 1, 1, true),
    roughnessMap: configureTexture(roughCanvas, 1, 1, false),
    bumpMap: configureTexture(bumpCanvas, 1, 1, false),
  };
  return cachedPlaster;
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

  // Pale coastal sand with soft wind ripples that wander instead of running in straight rows.
  // Every term is periodic so the tile repeats without a seam.
  const colorData = cCtx.createImageData(size, size);
  const bumpData = bCtx.createImageData(size, size);
  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const drift = Math.sin(TAU * (u + v)) * 0.34 + Math.sin(TAU * (2 * u - v) + 1.7) * 0.2;
      const patch = 0.5 + 0.5 * Math.sin(TAU * (u - 2 * v) + Math.sin(TAU * (u + v)) * 1.3);
      const ripple = Math.sin(TAU * (6 * v + drift)) * (0.25 + 0.75 * patch);
      const grain = hash2D(x, y, 41) - 0.5;
      const light = 1 + ripple * 0.045 + (patch - 0.5) * 0.06 + grain * 0.2;
      const i = (y * size + x) * 4;
      colorData.data[i] = 126 * light;
      colorData.data[i + 1] = 108 * light;
      colorData.data[i + 2] = 84 * light;
      colorData.data[i + 3] = 255;
      const height = 128 + ripple * 26 + grain * 26;
      bumpData.data[i] = height;
      bumpData.data[i + 1] = height;
      bumpData.data[i + 2] = height;
      bumpData.data[i + 3] = 255;
    }
  }
  cCtx.putImageData(colorData, 0, 0);
  bCtx.putImageData(bumpData, 0, 0);
  rCtx.fillStyle = '#ececec';
  rCtx.fillRect(0, 0, size, size);

  // Fine sand grain & subtle wet mica glints
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(hash2D(i, 1, 77) * size);
    const y = Math.floor(hash2D(i, 2, 88) * size);
    const v = hash2D(i, 3, 99);
    if (v > 0.965) {
      // Subtle quartz/shell micro glint
      cCtx.fillStyle = 'rgba(214, 214, 220, 0.4)';
      rCtx.fillStyle = 'rgba(95, 95, 95, 0.6)';
    } else if (v > 0.5) {
      cCtx.fillStyle = 'rgba(168, 148, 118, 0.3)';
      rCtx.fillStyle = 'rgba(230, 230, 230, 0.35)';
    } else {
      cCtx.fillStyle = 'rgba(66, 54, 42, 0.32)';
      rCtx.fillStyle = 'rgba(205, 205, 205, 0.35)';
    }
    cCtx.fillRect(x, y, 2, 2);
    rCtx.fillRect(x, y, 2, 2);

    const bGrain = Math.round(100 + v * 55);
    bCtx.fillStyle = `rgba(${bGrain}, ${bGrain}, ${bGrain}, 0.45)`;
    bCtx.fillRect(x, y, 2, 2);
  }

  cachedSand = {
    map: configureTexture(colorCanvas, 72, 30, true),
    roughnessMap: configureTexture(roughCanvas, 72, 30, false),
    bumpMap: configureTexture(bumpCanvas, 72, 30, false),
  };
  return cachedSand;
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
