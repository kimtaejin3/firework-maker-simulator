import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isRainbowColor, resolveColorHex } from '../data/catalog';
import { soundEngine } from '../audio/soundEngine';
import { getSmokePuffTexture } from '../utils/proceduralTextures';
import type { FireworkPattern, FireworkProduct, QualityTier } from '../types/firework';
import { generatePatternVectors } from './patterns';

const TRAIL_SEGMENTS = 9;

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSparkle;
  attribute float aCoreHeat;

  uniform float uPixelRatio;
  uniform float uTime;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vCoreHeat;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vCoreHeat = aCoreHeat;

    // High-frequency sparkle/crackle shimmer modulation
    float phase = fract(aSparkle) * 62.83185;
    float intensity = floor(aSparkle) * 0.1;
    float twinkle = 1.0 - intensity * 0.65 * (0.5 + 0.5 * sin(uTime * 28.0 + phase));
    vSparkle = clamp(twinkle, 0.25, 1.38);

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.5, -mvPosition.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 415.0) / dist, 1.8, 168.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vCoreHeat;

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;

    // Multi-layer incandescent core + rich colored corona + soft atmospheric bloom halo
    float core = exp(-r2 * 18.0);
    float corona = exp(-r2 * 4.5);
    float halo = exp(-r2 * 1.45) * 0.42;

    vec3 hotWhite = vec3(1.0, 0.98, 0.91);
    vec3 col = mix(vColor, hotWhite, clamp(core * (0.45 + vCoreHeat * 0.55), 0.0, 1.0));
    float energy = (core * 1.35 + corona * 0.9 + halo) * vSparkle;
    float alpha = clamp((core + corona * 0.85 + halo * 0.55) * vAlpha * vSparkle, 0.0, 1.0);

    gl_FragColor = vec4(col * energy, alpha);
  }
`;

const SMOKE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;

  uniform float uPixelRatio;

  varying float vAlpha;

  void main() {
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(2.0, -mvPosition.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 340.0) / dist, 4.0, 260.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SMOKE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;

  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.002) discard;
    vec4 tex = texture2D(uMap, gl_PointCoord);
    vec3 nightSmoke = vec3(0.015, 0.022, 0.045);
    vec3 litSmoke = nightSmoke + uFlashColor * (0.05 + min(uFlashIntensity, 1.0) * 0.20);
    gl_FragColor = vec4(litSmoke, tex.a * vAlpha);
  }
`;

interface ActiveStar {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  drag: number;
  gravity: number;
  size: number;
  trailScale: number;
  r1: number;
  g1: number;
  b1: number;
  r2: number;
  g2: number;
  b2: number;
  colorTransition: number;
  sparkleIntensity: number;
  sparklePhase: number;
  crackleSpawned: boolean;
  canCrackle: boolean;
  bounceGround: boolean;
  trailX: Float32Array;
  trailY: Float32Array;
  trailZ: Float32Array;
}

interface ActiveShell {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  fuseTime: number;
  pattern: FireworkPattern;
  burstScale: number;
  colorOffset: number;
  isFinaleWillow: boolean;
  playSound: boolean;
  notifyApex: boolean;
}

interface ActiveSmoke {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  baseSize: number;
  maxAlpha: number;
}

interface ScheduledEvent {
  triggerTime: number;
  fired: boolean;
  action: () => void;
}

function getTierBudgets(tier: QualityTier) {
  switch (tier) {
    case 'low':
      return { maxStars: 560, maxSmoke: 40, densityScale: 0.72 };
    case 'high':
      return { maxStars: 1500, maxSmoke: 96, densityScale: 1.25 };
    case 'medium':
    default:
      return { maxStars: 980, maxSmoke: 64, densityScale: 0.98 };
  }
}

function createStarPool(count: number): ActiveStar[] {
  const pool: ActiveStar[] = [];
  for (let i = 0; i < count; i++) {
    pool.push({
      alive: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      drag: 1.5,
      gravity: 4.2,
      size: 0.5,
      trailScale: 1,
      r1: 1,
      g1: 0.85,
      b1: 0.4,
      r2: 1,
      g2: 0.4,
      b2: 0.15,
      colorTransition: 0.5,
      sparkleIntensity: 0.5,
      sparklePhase: Math.random(),
      crackleSpawned: false,
      canCrackle: false,
      bounceGround: false,
      trailX: new Float32Array(TRAIL_SEGMENTS),
      trailY: new Float32Array(TRAIL_SEGMENTS),
      trailZ: new Float32Array(TRAIL_SEGMENTS),
    });
  }
  return pool;
}

function createSmokePool(count: number): ActiveSmoke[] {
  const pool: ActiveSmoke[] = [];
  for (let i = 0; i < count; i++) {
    pool.push({
      alive: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 3,
      baseSize: 2.5,
      maxAlpha: 0.18,
    });
  }
  return pool;
}

export interface FireworkEngineProps {
  product: FireworkProduct;
  launchTrigger: number;
  qualityTier: QualityTier;
  slowMotion?: boolean;
  origin?: [number, number, number];
  seawardDrift?: number;
  spreadScale?: number;
  fuseTimeOverride?: number;
  apexHeightOverride?: number;
  enableAudio?: boolean;
  onFlashChange?: (intensity: number, color: THREE.Color) => void;
  onApexReached?: (position: THREE.Vector3) => void;
  onSequenceComplete?: () => void;
}

export const FireworkEngine: React.FC<FireworkEngineProps> = ({
  product,
  launchTrigger,
  qualityTier,
  slowMotion = false,
  origin = [0, 0.25, 0],
  seawardDrift = 0,
  spreadScale = 1.0,
  fuseTimeOverride,
  apexHeightOverride,
  enableAudio = true,
  onFlashChange,
  onApexReached,
  onSequenceComplete,
}) => {
  const budgets = useMemo(() => getTierBudgets(qualityTier), [qualityTier]);
  const totalStarVertices = budgets.maxStars * (1 + TRAIL_SEGMENTS);

  // Reusable simulation state in refs (zero GC allocation per frame)
  const starsRef = useRef<ActiveStar[]>([]);
  const starCursorRef = useRef(0);
  const shellsRef = useRef<ActiveShell[]>([]);
  const smokeRef = useRef<ActiveSmoke[]>([]);
  const smokeCursorRef = useRef(0);
  const eventsRef = useRef<ScheduledEvent[]>([]);

  const sequenceTimeRef = useRef(0);
  const sequenceActiveRef = useRef(false);
  const sequenceEndTimeRef = useRef(0);
  const fountainActiveUntilRef = useRef(0);
  const fountainEmitAccumRef = useRef(0);

  const flashIntensityRef = useRef(0);
  const flashColorRef = useRef(new THREE.Color('#ffd15c'));
  const tempColorRef = useRef(new THREE.Color());
  const apexVecRef = useRef(new THREE.Vector3());

  // Re-initialize pools when quality tier changes
  useEffect(() => {
    starsRef.current = createStarPool(budgets.maxStars);
    starCursorRef.current = 0;
    smokeRef.current = createSmokePool(budgets.maxSmoke);
    smokeCursorRef.current = 0;
  }, [budgets.maxStars, budgets.maxSmoke]);

  // Star & Trail Geometry + ShaderMaterial
  const { starGeometry, starMaterial, starBuffers } = useMemo(() => {
    const positions = new Float32Array(totalStarVertices * 3);
    const colors = new Float32Array(totalStarVertices * 3);
    const sizes = new Float32Array(totalStarVertices);
    const alphas = new Float32Array(totalStarVertices);
    const sparkles = new Float32Array(totalStarVertices);
    const coreHeats = new Float32Array(totalStarVertices);

    const geom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);
    const alphaAttr = new THREE.BufferAttribute(alphas, 1);
    const sparkleAttr = new THREE.BufferAttribute(sparkles, 1);
    const heatAttr = new THREE.BufferAttribute(coreHeats, 1);

    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    sizeAttr.setUsage(THREE.DynamicDrawUsage);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);
    sparkleAttr.setUsage(THREE.DynamicDrawUsage);
    heatAttr.setUsage(THREE.DynamicDrawUsage);

    geom.setAttribute('position', posAttr);
    geom.setAttribute('aColor', colAttr);
    geom.setAttribute('aSize', sizeAttr);
    geom.setAttribute('aAlpha', alphaAttr);
    geom.setAttribute('aSparkle', sparkleAttr);
    geom.setAttribute('aCoreHeat', heatAttr);
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), 120);

    const mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
        uTime: { value: 0 },
      },
    });

    return {
      starGeometry: geom,
      starMaterial: mat,
      starBuffers: {
        positions,
        colors,
        sizes,
        alphas,
        sparkles,
        coreHeats,
        posAttr,
        colAttr,
        sizeAttr,
        alphaAttr,
        sparkleAttr,
        heatAttr,
      },
    };
  }, [totalStarVertices]);

  // Illuminated Smoke Geometry + ShaderMaterial
  const { smokeGeometry, smokeMaterial, smokeBuffers } = useMemo(() => {
    const positions = new Float32Array(budgets.maxSmoke * 3);
    const sizes = new Float32Array(budgets.maxSmoke);
    const alphas = new Float32Array(budgets.maxSmoke);

    const geom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);
    const alphaAttr = new THREE.BufferAttribute(alphas, 1);

    posAttr.setUsage(THREE.DynamicDrawUsage);
    sizeAttr.setUsage(THREE.DynamicDrawUsage);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);

    geom.setAttribute('position', posAttr);
    geom.setAttribute('aSize', sizeAttr);
    geom.setAttribute('aAlpha', alphaAttr);
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), 120);

    const mat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
        uMap: { value: getSmokePuffTexture() },
        uFlashColor: { value: new THREE.Color('#ffd15c') },
        uFlashIntensity: { value: 0 },
      },
    });

    return {
      smokeGeometry: geom,
      smokeMaterial: mat,
      smokeBuffers: { positions, sizes, alphas, posAttr, sizeAttr, alphaAttr },
    };
  }, [budgets.maxSmoke]);

  useEffect(() => {
    return () => {
      starGeometry.dispose();
      starMaterial.dispose();
      smokeGeometry.dispose();
      smokeMaterial.dispose();
    };
  }, [starGeometry, starMaterial, smokeGeometry, smokeMaterial]);

  const pickPaletteColor = (index: number, phase: number, overrideHex?: string): THREE.Color => {
    if (overrideHex) {
      return tempColorRef.current.set(overrideHex);
    }
    const palette = product.colors.length > 0 ? product.colors : ['#ffd15c'];
    const token = palette[((index % palette.length) + palette.length) % palette.length];
    const hex = isRainbowColor(token) ? resolveColorHex(token, phase) : resolveColorHex(token, phase);
    return tempColorRef.current.set(hex);
  };

  const spawnStar = (opts: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    drag: number;
    gravity: number;
    size: number;
    trailScale: number;
    color1: THREE.Color;
    color2: THREE.Color;
    colorTransition: number;
    sparkleIntensity: number;
    canCrackle?: boolean;
    bounceGround?: boolean;
  }) => {
    const pool = starsRef.current;
    if (pool.length === 0) return;
    const idx = starCursorRef.current % pool.length;
    starCursorRef.current = (idx + 1) % pool.length;
    const s = pool[idx];

    s.alive = true;
    s.x = opts.x;
    s.y = opts.y;
    s.z = opts.z;
    s.vx = opts.vx;
    s.vy = opts.vy;
    s.vz = opts.vz;
    s.age = 0;
    s.life = Math.max(0.15, opts.life);
    s.drag = opts.drag;
    s.gravity = opts.gravity;
    s.size = opts.size;
    s.trailScale = opts.trailScale;
    s.r1 = opts.color1.r;
    s.g1 = opts.color1.g;
    s.b1 = opts.color1.b;
    s.r2 = opts.color2.r;
    s.g2 = opts.color2.g;
    s.b2 = opts.color2.b;
    s.colorTransition = opts.colorTransition;
    s.sparkleIntensity = opts.sparkleIntensity;
    s.sparklePhase = Math.random();
    s.crackleSpawned = false;
    s.canCrackle = Boolean(opts.canCrackle);
    s.bounceGround = Boolean(opts.bounceGround);

    for (let t = 0; t < TRAIL_SEGMENTS; t++) {
      s.trailX[t] = opts.x;
      s.trailY[t] = opts.y;
      s.trailZ[t] = opts.z;
    }
  };

  const spawnSmoke = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    baseSize: number,
    life: number,
    maxAlpha = 0.16,
  ) => {
    const pool = smokeRef.current;
    if (pool.length === 0) return;
    const idx = smokeCursorRef.current % pool.length;
    smokeCursorRef.current = (idx + 1) % pool.length;
    const p = pool[idx];
    p.alive = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.baseSize = baseSize;
    p.maxAlpha = maxAlpha;
  };

  const triggerBurst = (
    cx: number,
    cy: number,
    cz: number,
    pattern: FireworkPattern,
    burstScale: number,
    colorOffset: number,
    isFinaleWillow: boolean,
    playSound: boolean,
    notifyApex: boolean,
  ) => {
    const fx = product.visualEffectSettings;
    const baseCount = Math.round(215 * fx.particleDensity * budgets.densityScale * burstScale);
    const starCount = Math.max(64, Math.min(Math.floor(budgets.maxStars * 0.56), baseCount));

    const vectors = generatePatternVectors(
      isFinaleWillow ? 'willow' : pattern,
      starCount,
      product.customPatternPoints,
      fx.randomSeed + colorOffset * 37,
    );

    // ~1.7x lush aerial burst spread for Reels-worthy sky-filling drama
    const spreadSpeed = 24.5 * fx.visualSpread * burstScale * spreadScale;
    const durationMult = fx.animationDuration;
    const primaryFlash = pickPaletteColor(colorOffset, 0.1, isFinaleWillow ? '#ffd56e' : undefined).clone();

    flashColorRef.current.copy(primaryFlash);
    flashIntensityRef.current = Math.min(1.5, Math.max(flashIntensityRef.current, 1.15 * fx.brightness * burstScale));

    if (notifyApex && onApexReached) {
      apexVecRef.current.set(cx, cy, cz);
      onApexReached(apexVecRef.current);
    }

    if (enableAudio && playSound) {
      soundEngine.playAerialBurst(Math.min(1.5, 0.92 * burstScale * fx.brightness), 0.08);
    }

    const c1 = new THREE.Color();
    const c2 = new THREE.Color();

    for (let i = 0; i < vectors.length; i++) {
      const v = vectors[i];
      const phase = i / Math.max(1, vectors.length);

      if (isFinaleWillow) {
        c1.set('#ffe499');
        c2.set('#ff8f32');
      } else {
        c1.copy(pickPaletteColor(v.colorIndex + colorOffset, phase));
        const nextIdx = v.colorIndex + colorOffset + 1;
        if (product.colors.length > 1 || isRainbowColor(product.colors[0] || '')) {
          c2.copy(pickPaletteColor(nextIdx, (phase + 0.35) % 1));
        } else {
          // Warm glowing ember fade
          c2.copy(c1).lerp(new THREE.Color('#ff8c38'), 0.65);
        }
      }

      const willowMode = Boolean(v.isWillow || isFinaleWillow);
      const life =
        (willowMode ? 3.85 : v.isCore ? 2.35 : 2.95) *
        durationMult *
        (0.86 + Math.random() * 0.28);

      spawnStar({
        x: cx,
        y: cy,
        z: cz,
        vx: v.x * spreadSpeed * v.speedScale,
        vy: v.y * spreadSpeed * v.speedScale + (willowMode ? 2.6 : 1.2),
        vz: v.z * spreadSpeed * v.speedScale,
        life,
        drag: willowMode ? 1.52 : 1.82,
        gravity: willowMode ? 4.35 : 3.3,
        size: (v.isCore ? 0.92 : 1.16) * fx.brightness * (willowMode ? 1.02 : 1.12),
        trailScale: (v.trailScale ?? 1.0) * fx.trailLength * 1.48,
        color1: c1,
        color2: c2,
        colorTransition: fx.colorTransition,
        sparkleIntensity: fx.sparkleIntensity * (v.sparkleBias ?? 1.0),
        canCrackle: !v.isCore && fx.sparkleIntensity > 0.45 && Math.random() < 0.28,
      });
    }

    // Spawn subtle dark atmospheric smoke puffs at burst center
    const smokeCount = Math.max(4, Math.min(8, Math.round(6 * burstScale)));
    for (let s = 0; s < smokeCount; s++) {
      const a = (s / smokeCount) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 1.2 + Math.random() * 2.0;
      spawnSmoke(
        cx + (Math.random() - 0.5) * 1.8,
        cy + (Math.random() - 0.5) * 1.8,
        cz + (Math.random() - 0.5) * 1.8,
        Math.cos(a) * spd,
        0.5 + Math.random() * 0.9,
        Math.sin(a) * spd,
        5.8 * burstScale + Math.random() * 2.5,
        4.0 + Math.random() * 2.0,
        0.085,
      );
    }
  };

  // Start a fresh launch choreography whenever launchTrigger increments
  useEffect(() => {
    if (launchTrigger <= 0) return;

    const [ox, oy, oz] = origin;
    const fx = product.visualEffectSettings;
    const dur = fx.animationDuration;

    shellsRef.current = [];
    eventsRef.current = [];
    sequenceTimeRef.current = 0;
    sequenceActiveRef.current = true;
    fountainActiveUntilRef.current = 0;
    fountainEmitAccumRef.current = 0;

    if (product.fireworkType === 'rocket') {
      if (enableAudio) soundEngine.playLaunchWhoosh('rocket');
      const driftX = (Math.random() - 0.5) * 2.0;
      const fuseTime = fuseTimeOverride ?? 1.24;
      const targetHeight = apexHeightOverride ?? 21.2;
      // Solve vy so apex sits gracefully near targetHeight under gentle gravity
      const vy = (targetHeight - oy) / fuseTime + 0.5 * 5.2 * fuseTime;
      shellsRef.current.push({
        alive: true,
        x: ox,
        y: oy + 0.4,
        z: oz,
        vx: driftX / fuseTime,
        vy,
        vz: (seawardDrift !== 0 ? seawardDrift : -1.8) / fuseTime,
        age: 0,
        fuseTime,
        pattern: product.pattern,
        burstScale: product.sizePreset === 'grand' ? 1.24 : product.sizePreset === 'compact' ? 0.94 : 1.08,
        colorOffset: 0,
        isFinaleWillow: false,
        playSound: true,
        notifyApex: true,
      });
      sequenceEndTimeRef.current = fuseTime + 4.6 * dur;
    } else if (product.fireworkType === 'fountain') {
      const fountainDuration = 6.3 * Math.min(1.25, Math.max(0.8, dur));
      fountainActiveUntilRef.current = fountainDuration;
      if (enableAudio) {
        soundEngine.playLaunchWhoosh('fountain');
        soundEngine.playFountainFizz(fountainDuration);
      }
      if (onApexReached) {
        apexVecRef.current.set(ox, oy + 6.5, oz);
        onApexReached(apexVecRef.current);
      }
      sequenceEndTimeRef.current = fountainDuration + 1.8;
    } else {
      // 'grand': 3-stage wide-sky choreography over the ocean
      const burstZ = oz + (seawardDrift !== 0 ? seawardDrift : -2.0);
      const launchShell = (
        sx: number,
        targetX: number,
        targetY: number,
        targetZ: number,
        fuseTime: number,
        pattern: FireworkPattern,
        burstScale: number,
        colorOffset: number,
        isFinaleWillow: boolean,
        notifyApex: boolean,
      ) => {
        const vy = (targetY - oy) / fuseTime + 0.5 * 5.2 * fuseTime;
        shellsRef.current.push({
          alive: true,
          x: sx,
          y: oy + 0.5,
          z: oz,
          vx: (targetX - sx) / fuseTime,
          vy,
          vz: (targetZ - oz) / fuseTime,
          age: 0,
          fuseTime,
          pattern,
          burstScale,
          colorOffset,
          isFinaleWillow,
          playSound: true,
          notifyApex,
        });
      };

      // Stage 1: Twin flanking low mines + side comets
      if (enableAudio) soundEngine.playLaunchWhoosh('grand');
      launchShell(ox - 0.35, ox - 11.2, 17.5, burstZ, 0.95, 'circle', 0.82, 1, false, false);
      launchShell(ox + 0.35, ox + 11.2, 17.5, burstZ, 0.98, 'circle', 0.82, 2, false, false);

      // Ground golden mine fan right at t=0
      const mineCol1 = new THREE.Color('#ffd970');
      const mineCol2 = pickPaletteColor(0, 0.2).clone();
      for (let i = 0; i < 42; i++) {
        const spread = (i / 41 - 0.5) * 1.45;
        spawnStar({
          x: ox,
          y: oy + 0.5,
          z: oz,
          vx: spread * 9.5,
          vy: 12.2 + Math.random() * 6.0,
          vz: (Math.random() - 0.5) * 3.0,
          life: 1.2 + Math.random() * 0.45,
          drag: 1.1,
          gravity: 8.5,
          size: 0.78 * fx.brightness,
          trailScale: 1.35 * fx.trailLength,
          color1: mineCol1,
          color2: mineCol2,
          colorTransition: 0.6,
          sparkleIntensity: 1.0,
        });
      }

      // Stage 2 (1.25s): Massive central signature shell in user's chosen pattern!
      eventsRef.current.push({
        triggerTime: 1.25,
        fired: false,
        action: () => {
          if (enableAudio) soundEngine.playLaunchWhoosh('rocket');
          launchShell(ox, ox, 22.8, burstZ - 1.5, 1.28, product.pattern, 1.32, 0, false, true);
        },
      });

      // Stage 3 (2.68s): Triple golden brocade willow finale crown!
      eventsRef.current.push({
        triggerTime: 2.68,
        fired: false,
        action: () => {
          if (enableAudio) soundEngine.playLaunchWhoosh('grand');
          launchShell(ox - 0.3, ox - 10.2, 20.5, burstZ - 2.5, 1.16, 'willow', 1.0, 0, true, false);
          launchShell(ox, ox, 25.5, burstZ - 2.0, 1.30, 'willow', 1.22, 1, true, false);
          launchShell(ox + 0.3, ox + 10.2, 20.5, burstZ - 2.5, 1.20, 'willow', 1.0, 2, true, false);
        },
      });

      sequenceEndTimeRef.current = 4.2 + 5.0 * dur;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchTrigger]);

  useFrame((state, rawDelta) => {
    const clampedDelta = Math.min(rawDelta, 0.05);
    const dt = clampedDelta * (slowMotion ? 0.35 : 1.0);
    starMaterial.uniforms.uTime.value = state.clock.elapsedTime;

    const [ox, oy, oz] = origin;
    const fx = product.visualEffectSettings;

    // 1. Advance sequence timeline & scheduled events
    if (sequenceActiveRef.current) {
      sequenceTimeRef.current += dt;
      for (const ev of eventsRef.current) {
        if (!ev.fired && sequenceTimeRef.current >= ev.triggerTime) {
          ev.fired = true;
          ev.action();
        }
      }
      if (sequenceTimeRef.current >= sequenceEndTimeRef.current) {
        sequenceActiveRef.current = false;
        onSequenceComplete?.();
      }
    }

    // 2. Continuous Fountain emitter
    if (sequenceTimeRef.current > 0 && sequenceTimeRef.current < fountainActiveUntilRef.current) {
      const elapsed = sequenceTimeRef.current;
      const totalDur = fountainActiveUntilRef.current;
      const progress = elapsed / Math.max(0.1, totalDur);

      // Multi-stage height & intensity curve
      let heightMult = 1.0;
      let spreadMult = 1.0;
      let stageSparkle = fx.sparkleIntensity;
      if (progress < 0.22) {
        heightMult = 0.55 + (progress / 0.22) * 0.45;
        spreadMult = 0.72;
      } else if (progress < 0.65) {
        heightMult = 1.05 + Math.sin(elapsed * 4.2) * 0.14;
        spreadMult = 1.1;
      } else if (progress < 0.88) {
        heightMult = 1.32 + Math.sin(elapsed * 7.5) * 0.18;
        spreadMult = 1.32;
        stageSparkle = Math.max(1.1, fx.sparkleIntensity * 1.35);
      } else {
        const tail = (1 - progress) / 0.12;
        heightMult = 0.35 + tail * 0.75;
        spreadMult = 0.8;
      }

      const emitRate = (125 * fx.particleDensity * budgets.densityScale) * (progress > 0.88 ? 0.55 : 1.0);
      fountainEmitAccumRef.current += dt * emitRate;

      const c1 = new THREE.Color();
      const c2 = new THREE.Color();

      while (fountainEmitAccumRef.current >= 1) {
        fountainEmitAccumRef.current -= 1;
        const angle = Math.random() * Math.PI * 2;
        const coneR = Math.pow(Math.random(), 0.65) * 3.1 * spreadMult * fx.visualSpread;
        const vy = (10.5 + Math.random() * 6.5) * heightMult * Math.sqrt(fx.visualSpread);

        const colorIdx = Math.floor(elapsed * 0.9) + (Math.random() < 0.35 ? 1 : 0);
        if (progress < 0.2) {
          c1.set('#ffe28a');
          c2.set('#ff8d36');
        } else {
          c1.copy(pickPaletteColor(colorIdx, (elapsed * 0.25 + Math.random() * 0.2) % 1));
          c2.copy(pickPaletteColor(colorIdx + 1, (elapsed * 0.25 + 0.45) % 1));
        }

        spawnStar({
          x: ox + (Math.random() - 0.5) * 0.12,
          y: oy + 0.62,
          z: oz + (Math.random() - 0.5) * 0.12,
          vx: Math.cos(angle) * coneR,
          vy,
          vz: Math.sin(angle) * coneR,
          life: 1.05 + Math.random() * 0.75,
          drag: 0.75,
          gravity: 11.2,
          size: (0.46 + Math.random() * 0.32) * fx.brightness,
          trailScale: 0.95 * fx.trailLength,
          color1: c1,
          color2: c2,
          colorTransition: Math.max(0.35, fx.colorTransition),
          sparkleIntensity: stageSparkle,
          canCrackle: progress > 0.58 && Math.random() < 0.16,
          bounceGround: true,
        });
      }

      // Soft warm ground flash + nozzle smoke during fountain
      flashColorRef.current.copy(pickPaletteColor(Math.floor(elapsed * 0.8), (elapsed * 0.2) % 1));
      flashIntensityRef.current = Math.max(
        flashIntensityRef.current,
        (0.55 + 0.25 * Math.sin(elapsed * 18)) * heightMult * fx.brightness,
      );

      if (Math.random() < dt * 7) {
        spawnSmoke(
          ox + (Math.random() - 0.5) * 0.4,
          oy + 1.2,
          oz + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 0.8 + 0.35,
          1.4 + Math.random() * 1.1,
          (Math.random() - 0.5) * 0.8,
          2.6 + Math.random() * 1.6,
          3.4,
          0.11,
        );
      }
    }

    // 3. Update ascending shells
    const shellColor1 = new THREE.Color('#fff4cc');
    const shellColor2 = new THREE.Color('#ff9a3c');
    for (let i = 0; i < shellsRef.current.length; i++) {
      const sh = shellsRef.current[i];
      if (!sh.alive) continue;
      sh.age += dt;
      sh.vy -= 5.2 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;

      // Emit bright ascending comet tail sparks
      const tailSparks = Math.max(1, Math.round(dt * 95));
      for (let k = 0; k < tailSparks; k++) {
        spawnStar({
          x: sh.x + (Math.random() - 0.5) * 0.12,
          y: sh.y + (Math.random() - 0.5) * 0.12,
          z: sh.z + (Math.random() - 0.5) * 0.12,
          vx: -sh.vx * 0.1 + (Math.random() - 0.5) * 1.6,
          vy: -sh.vy * 0.12 + (Math.random() - 0.5) * 1.2,
          vz: -sh.vz * 0.1 + (Math.random() - 0.5) * 1.6,
          life: 0.28 + Math.random() * 0.24,
          drag: 2.2,
          gravity: 5.5,
          size: 0.48 * fx.brightness,
          trailScale: 0.65,
          color1: shellColor1,
          color2: shellColor2,
          colorTransition: 0.8,
          sparkleIntensity: 0.9,
        });
      }

      if (sh.age >= sh.fuseTime) {
        sh.alive = false;
        triggerBurst(
          sh.x,
          sh.y,
          sh.z,
          sh.pattern,
          sh.burstScale,
          sh.colorOffset,
          sh.isFinaleWillow,
          sh.playSound,
          sh.notifyApex,
        );
      }
    }

    // 4. Update stars, trails, crackle micro-sparks & write to GPU buffers
    const stars = starsRef.current;
    const { positions, colors, sizes, alphas, sparkles, coreHeats } = starBuffers;
    const stridePerStar = 1 + TRAIL_SEGMENTS;
    const crackleC1 = new THREE.Color('#fff9e0');
    const crackleC2 = new THREE.Color('#ffaa44');

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const baseVertex = i * stridePerStar;

      if (!s.alive) {
        for (let t = 0; t < stridePerStar; t++) {
          alphas[baseVertex + t] = 0;
        }
        continue;
      }

      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        for (let t = 0; t < stridePerStar; t++) {
          alphas[baseVertex + t] = 0;
        }
        continue;
      }

      // Shift trail ring history
      for (let t = TRAIL_SEGMENTS - 1; t > 0; t--) {
        s.trailX[t] = s.trailX[t - 1];
        s.trailY[t] = s.trailY[t - 1];
        s.trailZ[t] = s.trailZ[t - 1];
      }
      s.trailX[0] = s.x;
      s.trailY[0] = s.y;
      s.trailZ[0] = s.z;

      // Exponential aerodynamic drag + gravity + gentle coastal wind
      const dragFactor = Math.exp(-s.drag * dt);
      s.vx *= dragFactor;
      s.vy = s.vy * dragFactor - s.gravity * dt;
      s.vz *= dragFactor;
      s.vx += 0.16 * dt;

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      // Ground bounce for fountain embers
      if (s.bounceGround && s.y < 0.08) {
        s.y = 0.08;
        s.vy = Math.abs(s.vy) * 0.34;
        s.vx = s.vx * 0.65 + (Math.random() - 0.5) * 1.4;
        s.vz = s.vz * 0.65 + (Math.random() - 0.5) * 1.4;
      }

      const lifeT = s.age / s.life; // 0..1

      // Late-life crackle glitter pop micro-sparks
      if (s.canCrackle && !s.crackleSpawned && lifeT > 0.68) {
        s.crackleSpawned = true;
        for (let m = 0; m < 2; m++) {
          spawnStar({
            x: s.x,
            y: s.y,
            z: s.z,
            vx: s.vx * 0.35 + (Math.random() - 0.5) * 4.8,
            vy: s.vy * 0.35 + (Math.random() - 0.5) * 4.8,
            vz: s.vz * 0.35 + (Math.random() - 0.5) * 4.8,
            life: 0.32 + Math.random() * 0.24,
            drag: 2.6,
            gravity: 3.6,
            size: s.size * 0.58,
            trailScale: 0.45,
            color1: crackleC1,
            color2: crackleC2,
            colorTransition: 0.85,
            sparkleIntensity: 1.45,
            canCrackle: false,
          });
        }
      }

      // Smooth incandescent -> primary -> secondary color transition
      const colorMix = Math.min(1, lifeT * (0.4 + s.colorTransition * 1.1));
      const cr = s.r1 + (s.r2 - s.r1) * colorMix;
      const cg = s.g1 + (s.g2 - s.g1) * colorMix;
      const cb = s.b1 + (s.b2 - s.b1) * colorMix;

      const fadeAlpha =
        lifeT < 0.08 ? lifeT / 0.08 : Math.pow(Math.max(0, 1 - (lifeT - 0.08) / 0.92), 1.35);
      const coreHeat = Math.max(0, 1 - lifeT * 2.2);
      const sparkleEncoded = Math.min(9, Math.round(s.sparkleIntensity * 6)) + s.sparklePhase * 0.98;

      // Head vertex
      const v3 = baseVertex * 3;
      positions[v3] = s.x;
      positions[v3 + 1] = s.y;
      positions[v3 + 2] = s.z;
      colors[v3] = cr;
      colors[v3 + 1] = cg;
      colors[v3 + 2] = cb;
      sizes[baseVertex] = s.size * (0.72 + 0.38 * (1 - lifeT));
      alphas[baseVertex] = fadeAlpha;
      sparkles[baseVertex] = sparkleEncoded;
      coreHeats[baseVertex] = coreHeat;

      // Multi-point fading luminous trail segments stretched by trailScale
      const stretch = Math.max(0.45, s.trailScale * 1.42);
      for (let t = 0; t < TRAIL_SEGMENTS; t++) {
        const tv = baseVertex + 1 + t;
        const tv3 = tv * 3;
        const frac = (t + 1) / (TRAIL_SEGMENTS + 1);

        // Stretch trail back smoothly for lush luminous ribbons
        const dx = s.trailX[t] - s.x;
        const dy = s.trailY[t] - s.y;
        const dz = s.trailZ[t] - s.z;

        positions[tv3] = s.x + dx * stretch;
        positions[tv3 + 1] = s.y + dy * stretch;
        positions[tv3 + 2] = s.z + dz * stretch;

        // Trails cool gently toward warm golden ember tone
        const emberShift = frac * 0.38;
        colors[tv3] = cr * (1 - emberShift) + 1.0 * emberShift;
        colors[tv3 + 1] = cg * (1 - emberShift) + 0.65 * emberShift;
        colors[tv3 + 2] = cb * (1 - emberShift) + 0.25 * emberShift;

        sizes[tv] = s.size * (1 - frac * 0.62) * (0.74 + 0.3 * (1 - lifeT));
        alphas[tv] = fadeAlpha * Math.pow(1 - frac, 1.25) * Math.min(1, 0.5 + stretch * 0.45);
        sparkles[tv] = sparkleEncoded * 0.5;
        coreHeats[tv] = coreHeat * (1 - frac) * 0.55;
      }
    }

    starBuffers.posAttr.needsUpdate = true;
    starBuffers.colAttr.needsUpdate = true;
    starBuffers.sizeAttr.needsUpdate = true;
    starBuffers.alphaAttr.needsUpdate = true;
    starBuffers.sparkleAttr.needsUpdate = true;
    starBuffers.heatAttr.needsUpdate = true;

    // 5. Update illuminated smoke puffs
    const smokes = smokeRef.current;
    for (let i = 0; i < smokes.length; i++) {
      const p = smokes[i];
      if (!p.alive) {
        smokeBuffers.alphas[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        smokeBuffers.alphas[i] = 0;
        continue;
      }
      const t = p.age / p.life;
      p.x += (p.vx + 0.45) * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= Math.exp(-0.55 * dt);
      p.vy *= Math.exp(-0.45 * dt);
      p.vz *= Math.exp(-0.55 * dt);

      const i3 = i * 3;
      smokeBuffers.positions[i3] = p.x;
      smokeBuffers.positions[i3 + 1] = p.y;
      smokeBuffers.positions[i3 + 2] = p.z;
      smokeBuffers.sizes[i] = p.baseSize * (0.7 + t * 1.45);
      const env = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
      smokeBuffers.alphas[i] = p.maxAlpha * Math.max(0, env);
    }

    smokeBuffers.posAttr.needsUpdate = true;
    smokeBuffers.sizeAttr.needsUpdate = true;
    smokeBuffers.alphaAttr.needsUpdate = true;

    // 6. Decay dynamic sky flash & notify parent Beach/Ocean reflection
    if (flashIntensityRef.current > 0.002) {
      flashIntensityRef.current *= Math.exp(-2.8 * dt);
    } else {
      flashIntensityRef.current = 0;
    }

    smokeMaterial.uniforms.uFlashColor.value.copy(flashColorRef.current);
    smokeMaterial.uniforms.uFlashIntensity.value = flashIntensityRef.current;

    if (onFlashChange) {
      onFlashChange(flashIntensityRef.current, flashColorRef.current);
    }
  });

  return (
    <group>
      <points geometry={smokeGeometry} material={smokeMaterial} frustumCulled={false} renderOrder={1} />
      <points geometry={starGeometry} material={starMaterial} frustumCulled={false} renderOrder={2} />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Compact live preview renderer for Workshop Design Step
// ---------------------------------------------------------------------------
export interface MiniFireworkPreviewProps {
  product: FireworkProduct;
  position?: [number, number, number];
  scale?: number;
}

export const MiniFireworkPreview: React.FC<MiniFireworkPreviewProps> = ({
  product,
  position = [0, 0, 0],
  scale = 0.09,
}) => {
  const [pulse, setPulse] = React.useState(1);

  useEffect(() => {
    setPulse((p) => p + 1);
    const intervalMs = product.fireworkType === 'fountain' ? 7200 : product.fireworkType === 'grand' ? 6800 : 4200;
    const timer = window.setInterval(() => {
      setPulse((p) => p + 1);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    product.pattern,
    product.fireworkType,
    product.colors,
    product.customPatternPoints,
    product.visualEffectSettings.visualSpread,
    product.visualEffectSettings.trailLength,
    product.visualEffectSettings.sparkleIntensity,
    product.visualEffectSettings.brightness,
    product.visualEffectSettings.particleDensity,
  ]);

  const offsetY = product.fireworkType === 'fountain' ? -0.9 : -2.2;

  return (
    <group position={position} scale={scale}>
      <FireworkEngine
        product={product}
        launchTrigger={pulse}
        qualityTier="low"
        origin={[0, offsetY / Math.max(0.01, scale), 0]}
        spreadScale={0.62}
        enableAudio={false}
      />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Cinematic distant horizon fireworks for the Main Menu background
// ---------------------------------------------------------------------------
const AMBIENT_PALETTES: string[][] = [
  ['#ffd15c', '#ff6ec7'],
  ['#3b9eff', '#9be0ff', '#f8fbff'],
  ['#ff385c', '#ffd15c'],
  ['#32e88c', '#3b9eff'],
  ['#b366ff', '#ff6ec7', '#ffd15c'],
];

const AMBIENT_PATTERNS: FireworkPattern[] = ['willow', 'flower', 'star', 'circle', 'ring', 'heart'];

export interface AmbientSkyFireworksProps {
  qualityTier: QualityTier;
  onFlashChange?: (intensity: number, color: THREE.Color) => void;
}

export const AmbientSkyFireworks: React.FC<AmbientSkyFireworksProps> = ({
  qualityTier,
  onFlashChange,
}) => {
  // Opening hero burst fires immediately with a short fuse so it explodes dramatically within ~1.0s
  const [slotA, setSlotA] = React.useState({ trigger: 1, x: -3.5, z: -50, idx: 0, fastOpening: true });
  const [slotB, setSlotB] = React.useState({ trigger: 0, x: 7.5, z: -55, idx: 1 });

  const flashARef = useRef(0);
  const colorARef = useRef(new THREE.Color('#ffd15c'));
  const flashBRef = useRef(0);
  const colorBRef = useRef(new THREE.Color('#3b9eff'));

  const emitCombinedFlash = React.useCallback(() => {
    if (!onFlashChange) return;
    if (flashARef.current >= flashBRef.current) {
      onFlashChange(flashARef.current, colorARef.current);
    } else {
      onFlashChange(flashBRef.current, colorBRef.current);
    }
  }, [onFlashChange]);

  const handleFlashA = React.useCallback(
    (intensity: number, color: THREE.Color) => {
      flashARef.current = intensity;
      colorARef.current.copy(color);
      emitCombinedFlash();
    },
    [emitCombinedFlash],
  );

  const handleFlashB = React.useCallback(
    (intensity: number, color: THREE.Color) => {
      flashBRef.current = intensity;
      colorBRef.current.copy(color);
      emitCombinedFlash();
    },
    [emitCombinedFlash],
  );

  useEffect(() => {
    const t1 = window.setInterval(() => {
      setSlotA((prev) => ({
        trigger: prev.trigger + 1,
        x: -10.0 + Math.random() * 8.5,
        z: -48 - Math.random() * 8,
        idx: (prev.idx + 1) % AMBIENT_PATTERNS.length,
        fastOpening: false,
      }));
    }, 3600);

    const startB = window.setTimeout(() => {
      setSlotB({ trigger: 1, x: 7.5, z: -54, idx: 1 });
    }, 1550);

    const t2 = window.setInterval(() => {
      setSlotB((prev) => ({
        trigger: prev.trigger + 1,
        x: 2.0 + Math.random() * 8.5,
        z: -50 - Math.random() * 8,
        idx: (prev.idx + 2) % AMBIENT_PATTERNS.length,
      }));
    }, 4100);

    return () => {
      window.clearInterval(t1);
      window.clearInterval(t2);
      window.clearTimeout(startB);
    };
  }, []);

  const buildAmbientProduct = (idx: number): FireworkProduct => {
    const now = new Date().toISOString();
    return {
      id: `ambient-${idx}`,
      collectionNumber: '#000',
      name: 'AMBIENT',
      brandName: 'ATELIER',
      description: '',
      seriesName: '',
      creatorName: '',
      fireworkType: 'rocket',
      sizePreset: 'grand',
      surfaceFinish: 'matte',
      baseColor: '#101d3b',
      virtualMaterialIds: [],
      colors: AMBIENT_PALETTES[idx % AMBIENT_PALETTES.length],
      pattern: AMBIENT_PATTERNS[idx % AMBIENT_PATTERNS.length],
      customPatternPoints: [],
      visualEffectSettings: {
        brightness: 1.2,
        particleDensity: 0.92,
        visualSpread: 1.12,
        trailLength: 1.25,
        sparkleIntensity: 0.92,
        animationDuration: 1.08,
        colorTransition: 0.55,
        randomSeed: 100 + idx * 17,
      },
      packagingDesign: {
        templateId: 'new-year',
        backgroundColor: '#101d3b',
        secondaryColor: '#f5c451',
        patternId: 'none',
        productName: 'AMBIENT',
        brandName: 'ATELIER',
        fontFamily: 'sans-serif',
        logoText: '',
        stickers: [],
        customImage: null,
      },
      thumbnail: null,
      launchSnapshot: null,
      score: null,
      createdAt: now,
      updatedAt: now,
    };
  };

  const productA = useMemo(() => buildAmbientProduct(slotA.idx), [slotA.idx]);
  const productB = useMemo(() => buildAmbientProduct(slotB.idx), [slotB.idx]);

  return (
    <group>
      <FireworkEngine
        product={productA}
        launchTrigger={slotA.trigger}
        qualityTier={qualityTier === 'low' ? 'low' : 'medium'}
        origin={[slotA.x, 0.2, slotA.z]}
        fuseTimeOverride={slotA.fastOpening ? 0.68 : 0.96}
        apexHeightOverride={21.5}
        enableAudio={false}
        onFlashChange={handleFlashA}
      />
      <FireworkEngine
        product={productB}
        launchTrigger={slotB.trigger}
        qualityTier={qualityTier === 'low' ? 'low' : 'medium'}
        origin={[slotB.x, 0.2, slotB.z]}
        fuseTimeOverride={0.94}
        apexHeightOverride={23.0}
        enableAudio={false}
        onFlashChange={handleFlashB}
      />
    </group>
  );
};
