import type { CustomPatternPoint, FireworkPattern } from '../types/firework';

export interface PatternVector {
  x: number;
  y: number;
  z: number;
  speedScale: number;
  colorIndex: number;
  isCore?: boolean;
  isWillow?: boolean;
  trailScale?: number;
  sparkleBias?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateCirclePattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const coreCount = Math.floor(count * 0.24);
  const shellCount = count - coreCount;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  // Outer dense chrysanthemum sphere
  for (let i = 0; i < shellCount; i++) {
    const y = 1 - (i / Math.max(1, shellCount - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + (rand() - 0.5) * 0.22;
    const jitter = 0.9 + rand() * 0.2;
    vectors.push({
      x: Math.cos(theta) * radiusAtY * jitter,
      y: y * jitter,
      z: Math.sin(theta) * radiusAtY * jitter,
      speedScale: 0.92 + rand() * 0.16,
      colorIndex: i % 3 === 0 ? 1 : 0,
      trailScale: 1.0,
    });
  }

  // Inner luminous pistil core
  for (let i = 0; i < coreCount; i++) {
    const y = 1 - (i / Math.max(1, coreCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i * 1.7;
    vectors.push({
      x: Math.cos(theta) * r,
      y,
      z: Math.sin(theta) * r,
      speedScale: 0.44 + rand() * 0.14,
      colorIndex: 1,
      isCore: true,
      trailScale: 0.72,
      sparkleBias: 1.3,
    });
  }

  return vectors;
}

function generateHeartPattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const outlineCount = Math.floor(count * 0.74);
  const innerCount = count - outlineCount;

  // Crisp parametric 3D heart oriented toward viewer
  for (let i = 0; i < outlineCount; i++) {
    const t = (i / outlineCount) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy =
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    const nx = hx / 16.5;
    const ny = (hy + 2.2) / 16.5;
    const nz = (rand() - 0.5) * 0.14;
    vectors.push({
      x: nx + (rand() - 0.5) * 0.03,
      y: ny + (rand() - 0.5) * 0.03,
      z: nz,
      speedScale: 0.95 + rand() * 0.09,
      colorIndex: 0,
      trailScale: 1.05,
    });
  }

  // Secondary inner glowing heart contour
  for (let i = 0; i < innerCount; i++) {
    const t = (i / Math.max(1, innerCount)) * Math.PI * 2;
    const scale = 0.42 + rand() * 0.28;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy =
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    vectors.push({
      x: (hx / 16.5) * scale,
      y: ((hy + 2.2) / 16.5) * scale,
      z: (rand() - 0.5) * 0.22,
      speedScale: 0.85,
      colorIndex: 1,
      isCore: true,
      trailScale: 0.8,
      sparkleBias: 1.25,
    });
  }

  return vectors;
}

function generateStarPattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const points = 5;
  const outerR = 1.08;
  const innerR = 0.44;
  const vertices: { x: number; y: number }[] = [];

  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points + Math.PI / 2;
    vertices.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }

  const outlineCount = Math.floor(count * 0.72);
  const coreCount = count - outlineCount;
  const perEdge = Math.max(1, Math.floor(outlineCount / vertices.length));

  for (let e = 0; e < vertices.length; e++) {
    const v0 = vertices[e];
    const v1 = vertices[(e + 1) % vertices.length];
    for (let s = 0; s < perEdge; s++) {
      const f = s / perEdge;
      vectors.push({
        x: v0.x + (v1.x - v0.x) * f + (rand() - 0.5) * 0.025,
        y: v0.y + (v1.y - v0.y) * f + (rand() - 0.5) * 0.025,
        z: (rand() - 0.5) * 0.14,
        speedScale: 0.96 + rand() * 0.08,
        colorIndex: e % 2,
        trailScale: 1.05,
      });
    }
  }

  // Inner sparkling burst rays
  for (let i = 0; i < coreCount; i++) {
    const a = (i / Math.max(1, coreCount)) * Math.PI * 2;
    const elev = (rand() - 0.5) * Math.PI * 0.7;
    const rad = 0.25 + rand() * 0.32;
    vectors.push({
      x: Math.cos(a) * Math.cos(elev) * rad,
      y: Math.sin(elev) * rad,
      z: Math.sin(a) * Math.cos(elev) * rad,
      speedScale: 0.72 + rand() * 0.2,
      colorIndex: 2,
      isCore: true,
      trailScale: 0.75,
      sparkleBias: 1.4,
    });
  }

  return vectors;
}

function generateSpiralPattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const arms = 3;
  for (let i = 0; i < count; i++) {
    const arm = i % arms;
    const progress = i / count; // 0..1
    const turns = 2.6;
    const angle = progress * Math.PI * 2 * turns + (arm * Math.PI * 2) / arms;
    const radius = 0.16 + Math.pow(progress, 0.85) * 0.96;
    const zWave = Math.sin(progress * Math.PI * 3 + arm) * 0.28;
    vectors.push({
      x: Math.cos(angle) * radius + (rand() - 0.5) * 0.04,
      y: Math.sin(angle) * radius + (rand() - 0.5) * 0.04,
      z: zWave + (rand() - 0.5) * 0.08,
      speedScale: 0.78 + progress * 0.34,
      colorIndex: arm,
      trailScale: 1.25,
      sparkleBias: 1.15,
    });
  }
  return vectors;
}

function generateWillowPattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    // Broad graceful upper canopy & wide weeping dome
    const u = i / Math.max(1, count - 1);
    const y = 0.95 - u * 1.45; // bias upward so drooping trails cascade down gracefully
    const r = Math.sqrt(Math.max(0.04, 1 - Math.min(0.96, y * y)));
    const theta = goldenAngle * i + (rand() - 0.5) * 0.3;
    const spread = 0.85 + rand() * 0.3;
    vectors.push({
      x: Math.cos(theta) * r * spread,
      y: (y * 0.78 + 0.22) * spread,
      z: Math.sin(theta) * r * spread,
      speedScale: 0.76 + rand() * 0.28,
      colorIndex: i % 5 === 0 ? 1 : 0,
      isWillow: true,
      trailScale: 1.65,
      sparkleBias: 0.9,
    });
  }

  return vectors;
}

function generateFlowerPattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const petals = 6;
  const petalCount = Math.floor(count * 0.76);
  const centerCount = count - petalCount;

  // 6-petal luminous dahlia / camellia bloom
  for (let i = 0; i < petalCount; i++) {
    const t = (i / petalCount) * Math.PI * 2;
    const petalWave = Math.abs(Math.sin((petals / 2) * t));
    const r = 0.36 + 0.74 * Math.pow(petalWave, 0.72);
    const depth = (petalWave - 0.5) * 0.24;
    vectors.push({
      x: Math.cos(t) * r + (rand() - 0.5) * 0.03,
      y: Math.sin(t) * r + (rand() - 0.5) * 0.03,
      z: depth + (rand() - 0.5) * 0.08,
      speedScale: 0.94 + rand() * 0.1,
      colorIndex: Math.floor((t / (Math.PI * 2)) * petals) % 2,
      trailScale: 1.1,
    });
  }

  // Golden luminous flower stamen core
  for (let i = 0; i < centerCount; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 0.34;
    vectors.push({
      x: Math.cos(a) * r,
      y: Math.sin(a) * r,
      z: (rand() - 0.5) * 0.22,
      speedScale: 0.65 + rand() * 0.2,
      colorIndex: 2,
      isCore: true,
      trailScale: 0.8,
      sparkleBias: 1.5,
    });
  }

  return vectors;
}

function generateRingPattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const ringCount = Math.floor(count * 0.76);
  const coreCount = count - ringCount;

  // Tilted luminous planetary ring
  const tiltX = 0.42;
  const tiltZ = -0.22;
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);
  const cosZ = Math.cos(tiltZ);
  const sinZ = Math.sin(tiltZ);

  for (let i = 0; i < ringCount; i++) {
    const angle = (i / ringCount) * Math.PI * 2;
    const r = 0.96 + (rand() - 0.5) * 0.08;
    const rx = Math.cos(angle) * r;
    const ry = (rand() - 0.5) * 0.05;
    const rz = Math.sin(angle) * r;

    // Tilt around X then Z
    const y1 = ry * cosX - rz * sinX;
    const z1 = ry * sinX + rz * cosX;
    const x2 = rx * cosZ - y1 * sinZ;
    const y2 = rx * sinZ + y1 * cosZ;

    vectors.push({
      x: x2,
      y: y2,
      z: z1,
      speedScale: 0.98 + rand() * 0.06,
      colorIndex: i % 4 === 0 ? 1 : 0,
      trailScale: 1.15,
    });
  }

  // Sparkling planetary core sphere
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < coreCount; i++) {
    const y = 1 - (i / Math.max(1, coreCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    vectors.push({
      x: Math.cos(theta) * r * 0.34,
      y: y * 0.34,
      z: Math.sin(theta) * r * 0.34,
      speedScale: 0.72 + rand() * 0.16,
      colorIndex: 1,
      isCore: true,
      trailScale: 0.75,
      sparkleBias: 1.4,
    });
  }

  return vectors;
}

function generateSmilePattern(count: number, rand: () => number): PatternVector[] {
  const vectors: PatternVector[] = [];
  const ringCount = Math.floor(count * 0.56);
  const eyeCount = Math.floor(count * 0.12);
  const mouthCount = count - ringCount - eyeCount * 2;

  // Outer cheerful ring
  for (let i = 0; i < ringCount; i++) {
    const a = (i / ringCount) * Math.PI * 2;
    vectors.push({
      x: Math.cos(a) * 1.0,
      y: Math.sin(a) * 1.0,
      z: (rand() - 0.5) * 0.09,
      speedScale: 0.98,
      colorIndex: 0,
      trailScale: 0.95,
    });
  }

  // Two bright eyes
  for (const eyeX of [-0.36, 0.36]) {
    for (let i = 0; i < eyeCount; i++) {
      const a = (i / Math.max(1, eyeCount)) * Math.PI * 2;
      const r = 0.05 + rand() * 0.08;
      vectors.push({
        x: eyeX + Math.cos(a) * r,
        y: 0.28 + Math.sin(a) * r,
        z: (rand() - 0.5) * 0.08,
        speedScale: 0.95,
        colorIndex: 1,
        isCore: true,
        trailScale: 0.72,
        sparkleBias: 1.35,
      });
    }
  }

  // Joyful curved smile arc
  for (let i = 0; i < mouthCount; i++) {
    const t = i / Math.max(1, mouthCount - 1);
    const angle = Math.PI * 1.18 + t * Math.PI * 0.64; // bottom arc
    vectors.push({
      x: Math.cos(angle) * 0.56,
      y: Math.sin(angle) * 0.52 + 0.08,
      z: (rand() - 0.5) * 0.08,
      speedScale: 0.96,
      colorIndex: 1,
      trailScale: 0.85,
    });
  }

  return vectors;
}

function generateCustomPattern(
  count: number,
  customPoints: CustomPatternPoint[],
  rand: () => number,
): PatternVector[] {
  if (!customPoints || customPoints.length < 3) {
    return generateStarPattern(count, rand);
  }

  // Detect whether coordinates are in [0..1] or [-1..1] and normalize gracefully to [-1..1]
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of customPoints) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const spanX = Math.max(0.05, maxX - minX);
  const spanY = Math.max(0.05, maxY - minY);
  const maxSpan = Math.max(spanX, spanY);
  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;

  const isCanvasSpace = minX >= 0 && minY >= 0 && maxX <= 1.01 && maxY <= 1.01;
  const normalized = customPoints.map((pt) => ({
    x: ((pt.x - centerX) / (maxSpan * 0.5)) * 0.95,
    // Flip Y when coming from 2D top-down canvas [0..1] space
    y: (((pt.y - centerY) / (maxSpan * 0.5)) * 0.95) * (isCanvasSpace ? -1 : 1),
  }));

  const vectors: PatternVector[] = [];
  for (let i = 0; i < count; i++) {
    const f = (i / Math.max(1, count - 1)) * (normalized.length - 1);
    const idx0 = Math.floor(f);
    const idx1 = Math.min(normalized.length - 1, idx0 + 1);
    const frac = f - idx0;

    const p0 = normalized[idx0];
    const p1 = normalized[idx1];
    // Avoid interpolating across big pen-lift jumps
    const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const x = dist > 0.35 ? p0.x : p0.x + (p1.x - p0.x) * frac;
    const y = dist > 0.35 ? p0.y : p0.y + (p1.y - p0.y) * frac;

    vectors.push({
      x: x + (rand() - 0.5) * 0.03,
      y: y + (rand() - 0.5) * 0.03,
      z: (rand() - 0.5) * 0.14,
      speedScale: 0.96 + rand() * 0.08,
      colorIndex: Math.floor((i / count) * 3) % 3,
      trailScale: 1.05,
    });
  }

  return vectors;
}

export function generatePatternVectors(
  pattern: FireworkPattern,
  count: number,
  customPoints: CustomPatternPoint[] = [],
  seed = 2027,
): PatternVector[] {
  const safeCount = Math.max(24, Math.floor(count));
  const rand = mulberry32(seed + pattern.length * 997);

  switch (pattern) {
    case 'circle':
      return generateCirclePattern(safeCount, rand);
    case 'heart':
      return generateHeartPattern(safeCount, rand);
    case 'star':
      return generateStarPattern(safeCount, rand);
    case 'spiral':
      return generateSpiralPattern(safeCount, rand);
    case 'willow':
      return generateWillowPattern(safeCount, rand);
    case 'flower':
      return generateFlowerPattern(safeCount, rand);
    case 'ring':
      return generateRingPattern(safeCount, rand);
    case 'smile':
      return generateSmilePattern(safeCount, rand);
    case 'custom':
      return generateCustomPattern(safeCount, customPoints, rand);
  }
}
