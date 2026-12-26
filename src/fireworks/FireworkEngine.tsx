import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PACKAGING_TEMPLATES, resolveColorHex } from '../data/catalog';
import { soundEngine } from '../audio/soundEngine';
import { getSmokePuffTexture } from '../utils/proceduralTextures';
import { getFireworkSize } from '../components/FireworkModel3D';
import type { FireworkPattern, FireworkProduct, FireworkType, QualityTier } from '../types/firework';
import { generatePatternVectors } from './patterns';

const TRAIL_SEGMENTS = 11;
const VERTS_PER_STAR = 1 + TRAIL_SEGMENTS;
const SHELL_GRAVITY = 5.2;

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

    // Integer part = sparkle strength, fraction = phase
    float phase = fract(aSparkle) * 62.83185;
    float intensity = floor(aSparkle) * 0.1;
    float twinkle = 1.0 - intensity * 0.65 * (0.5 + 0.5 * sin(uTime * 28.0 + phase));
    vSparkle = clamp(twinkle, 0.25, 1.38);

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    // Respect the group scale so miniature previews get miniature sparks
    float groupScale = length(modelMatrix[0].xyz);
    float dist = max(0.8, -mvPosition.z);
    gl_PointSize = clamp((aSize * groupScale * uPixelRatio * 415.0) / dist, 1.4, 168.0);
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

    float edge = 1.0 - r2;
    float core = exp(-r2 * 20.0);
    float corona = exp(-r2 * 5.0) * edge;
    float halo = exp(-r2 * 1.6) * 0.3 * edge;

    vec3 hotWhite = vec3(1.0, 0.98, 0.91);
    vec3 col = mix(vColor, hotWhite, clamp(core * (0.35 + vCoreHeat * 0.65), 0.0, 1.0));
    float energy = (core * 1.6 + corona * 0.9 + halo) * vSparkle;
    float alpha = clamp((core + corona * 0.85 + halo * 0.55) * vAlpha * vSparkle, 0.0, 1.0);

    gl_FragColor = vec4(col * energy, alpha);
  }
`;

// Continuous light ribbons drawn from the same vertices as the trail points
const STREAK_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STREAK_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.004) discard;
    gl_FragColor = vec4(vColor * 1.15, vAlpha * 0.85);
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
    float groupScale = length(modelMatrix[0].xyz);
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = clamp((aSize * groupScale * uPixelRatio * 340.0) / dist, 2.0, 260.0);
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
  /** Seconds between trail samples: larger = longer ribbon */
  trailStep: number;
  trailClock: number;
  r1: number;
  g1: number;
  b1: number;
  r2: number;
  g2: number;
  b2: number;
  colorTransition: number;
  sparkle: number;
  /** Speed of the micro-sparks thrown late in life; 0 = none */
  crackleSpeed: number;
  crackleCount: number;
  bounceGround: boolean;
  trailX: Float32Array;
  trailY: Float32Array;
  trailZ: Float32Array;
}

interface StarOptions {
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
  trail: number;
  color1: THREE.Color;
  color2: THREE.Color;
  colorTransition: number;
  sparkle: number;
  crackleSpeed?: number;
  crackleCount?: number;
  bounceGround?: boolean;
}

interface BurstOptions {
  pattern: FireworkPattern;
  scale: number;
  colorOffset?: number;
  /** Golden brocade crown: drooping gold regardless of the chosen palette */
  brocade?: boolean;
  /** Stars cool into gold instead of the next palette colour */
  goldenTails?: boolean;
  countMult?: number;
  trailMult?: number;
  lifeMult?: number;
  crackleRing?: boolean;
  /** Slow embers that hang in the air after the burst */
  embers?: number;
  sound?: number;
  notifyApex?: boolean;
}

interface ActiveShell {
  alive: boolean;
  from: [number, number, number];
  to: [number, number, number];
  age: number;
  fuse: number;
  /** Sideways curve of the climb */
  sway: number;
  swayTurns: number;
  tailRate: number;
  tailClock: number;
  tailSize: number;
  /** Glowing pearl colour (roman candle stars) */
  pearl: THREE.Color | null;
  burst: BurstOptions;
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
      return { maxStars: 640, maxSmoke: 40, densityScale: 0.72 };
    case 'high':
      return { maxStars: 1900, maxSmoke: 96, densityScale: 1.3 };
    case 'medium':
    default:
      return { maxStars: 1200, maxSmoke: 64, densityScale: 1 };
  }
}

function createStarPool(count: number): ActiveStar[] {
  return Array.from({ length: count }, () => ({
    alive: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 1,
    drag: 1.5,
    gravity: 4,
    size: 0.5,
    trailStep: 0.02,
    trailClock: 0,
    r1: 1,
    g1: 1,
    b1: 1,
    r2: 1,
    g2: 1,
    b2: 1,
    colorTransition: 0.5,
    sparkle: 0,
    crackleSpeed: 0,
    crackleCount: 0,
    bounceGround: false,
    trailX: new Float32Array(TRAIL_SEGMENTS),
    trailY: new Float32Array(TRAIL_SEGMENTS),
    trailZ: new Float32Array(TRAIL_SEGMENTS),
  }));
}

function createSmokePool(count: number): ActiveSmoke[] {
  return Array.from({ length: count }, () => ({
    alive: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 3,
    baseSize: 2.5,
    maxAlpha: 0.18,
  }));
}

/** Tips of the eight sparkler sticks, measured from the GLB */
const SPARKLER_TIPS: [number, number, number][] = [
  [-0.147, 1.342, -0.019],
  [-0.107, 1.321, 0.013],
  [-0.06, 1.367, -0.017],
  [-0.013, 1.38, 0.015],
  [0.024, 1.32, -0.006],
  [0.065, 1.365, 0.013],
  [0.104, 1.34, -0.014],
  [0.15, 1.351, 0.011],
];

/** The sticks keep their length, so the burn only creeps a little way down their front face */
function sparklerTip(index: number, burn: number): [number, number, number] {
  const [x, y, z] = SPARKLER_TIPS[index];
  return [x, y - burn * 0.09, z + 0.02];
}

const GOLD = new THREE.Color('#ffd27a');
const DEEP_GOLD = new THREE.Color('#ff9a3c');
const WHITE_HOT = new THREE.Color('#fff8e8');
const SILVER = new THREE.Color('#dbe8ff');
const EMBER = new THREE.Color('#ff7a2a');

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
  /** Height at which fountain sparks bounce */
  groundY?: number;
  enableAudio?: boolean;
  onFlashChange?: (intensity: number, color: THREE.Color, position: THREE.Vector3) => void;
  onApexReached?: (position: THREE.Vector3) => void;
  onSequenceComplete?: () => void;
}

export const FireworkEngine: React.FC<FireworkEngineProps> = ({
  product,
  launchTrigger,
  qualityTier,
  slowMotion = false,
  origin = [0, 0.25, 0],
  seawardDrift = -1.8,
  spreadScale = 1.0,
  fuseTimeOverride,
  apexHeightOverride,
  groundY = 0.06,
  enableAudio = true,
  onFlashChange,
  onApexReached,
  onSequenceComplete,
}) => {
  const budgets = useMemo(() => getTierBudgets(qualityTier), [qualityTier]);
  const totalStarVertices = budgets.maxStars * VERTS_PER_STAR;

  const starsRef = useRef<ActiveStar[]>([]);
  const starCursorRef = useRef(0);
  const shellsRef = useRef<ActiveShell[]>([]);
  const smokeRef = useRef<ActiveSmoke[]>([]);
  const smokeCursorRef = useRef(0);
  const eventsRef = useRef<ScheduledEvent[]>([]);

  const sequenceTimeRef = useRef(0);
  const sequenceActiveRef = useRef(false);
  const sequenceEndTimeRef = useRef(0);
  // Continuous emitters (fountain jet / sparkler) run until this sequence time
  const emitUntilRef = useRef(0);
  const emitClockRef = useRef(0);

  const flashIntensityRef = useRef(0);
  const flashColorRef = useRef(new THREE.Color('#ffd15c'));
  const flashPosRef = useRef(new THREE.Vector3(0, 21, -20));
  const tempColorRef = useRef(new THREE.Color());
  const apexVecRef = useRef(new THREE.Vector3());

  useEffect(() => {
    starsRef.current = createStarPool(budgets.maxStars);
    starCursorRef.current = 0;
    smokeRef.current = createSmokePool(budgets.maxSmoke);
    smokeCursorRef.current = 0;
  }, [budgets.maxStars, budgets.maxSmoke]);

  const { starGeometry, starMaterial, streakMaterial, starBuffers } = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const attribute = (name: string, itemSize: number) => {
      const attr = new THREE.BufferAttribute(new Float32Array(totalStarVertices * itemSize), itemSize);
      attr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute(name, attr);
      return attr;
    };
    const position = attribute('position', 3);
    const color = attribute('aColor', 3);
    const size = attribute('aSize', 1);
    const alpha = attribute('aAlpha', 1);
    const sparkle = attribute('aSparkle', 1);
    const heat = attribute('aCoreHeat', 1);
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), 120);

    const pointsMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uTime: { value: 0 },
      },
    });
    const lineMat = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERTEX_SHADER,
      fragmentShader: STREAK_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return {
      starGeometry: geom,
      starMaterial: pointsMat,
      streakMaterial: lineMat,
      starBuffers: { position, color, size, alpha, sparkle, heat },
    };
  }, [totalStarVertices]);

  // Same vertex attributes, indexed as head -> trail line segments
  const streakGeometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    for (const name of ['position', 'aColor', 'aAlpha']) {
      geom.setAttribute(name, starGeometry.getAttribute(name));
    }
    const indices = new Uint32Array(budgets.maxStars * TRAIL_SEGMENTS * 2);
    let o = 0;
    for (let i = 0; i < budgets.maxStars; i++) {
      for (let t = 0; t < TRAIL_SEGMENTS; t++) {
        indices[o++] = i * VERTS_PER_STAR + t;
        indices[o++] = i * VERTS_PER_STAR + t + 1;
      }
    }
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    geom.boundingSphere = starGeometry.boundingSphere;
    return geom;
  }, [starGeometry, budgets.maxStars]);

  const { smokeGeometry, smokeMaterial, smokeBuffers } = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const attribute = (name: string, itemSize: number) => {
      const attr = new THREE.BufferAttribute(new Float32Array(budgets.maxSmoke * itemSize), itemSize);
      attr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute(name, attr);
      return attr;
    };
    const position = attribute('position', 3);
    const size = attribute('aSize', 1);
    const alpha = attribute('aAlpha', 1);
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), 120);

    const mat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uMap: { value: getSmokePuffTexture() },
        uFlashColor: { value: new THREE.Color('#ffd15c') },
        uFlashIntensity: { value: 0 },
      },
    });
    return { smokeGeometry: geom, smokeMaterial: mat, smokeBuffers: { position, size, alpha } };
  }, [budgets.maxSmoke]);

  useEffect(
    () => () => {
      starGeometry.dispose();
      starMaterial.dispose();
      streakMaterial.dispose();
      streakGeometry.dispose();
    },
    [starGeometry, starMaterial, streakMaterial, streakGeometry],
  );
  useEffect(
    () => () => {
      smokeGeometry.dispose();
      smokeMaterial.dispose();
    },
    [smokeGeometry, smokeMaterial],
  );

  const pickPaletteColor = (index: number, phase: number): THREE.Color => {
    const palette = product.colors.length > 0 ? product.colors : ['#ffd15c'];
    const token = palette[((index % palette.length) + palette.length) % palette.length];
    return tempColorRef.current.set(resolveColorHex(token, phase));
  };

  const spawnStar = (o: StarOptions) => {
    const pool = starsRef.current;
    if (pool.length === 0) return;
    const idx = starCursorRef.current % pool.length;
    starCursorRef.current = (idx + 1) % pool.length;
    const s = pool[idx];

    s.alive = true;
    s.x = o.x;
    s.y = o.y;
    s.z = o.z;
    s.vx = o.vx;
    s.vy = o.vy;
    s.vz = o.vz;
    s.age = 0;
    s.life = Math.max(0.05, o.life);
    s.drag = o.drag;
    s.gravity = o.gravity;
    s.size = o.size;
    s.trailStep = 0.021 * Math.max(0.05, o.trail);
    s.trailClock = 0;
    s.r1 = o.color1.r;
    s.g1 = o.color1.g;
    s.b1 = o.color1.b;
    s.r2 = o.color2.r;
    s.g2 = o.color2.g;
    s.b2 = o.color2.b;
    s.colorTransition = o.colorTransition;
    s.sparkle = Math.min(9, Math.round(o.sparkle * 6)) + Math.random() * 0.98;
    s.crackleSpeed = o.crackleSpeed ?? 0;
    s.crackleCount = o.crackleCount ?? 2;
    s.bounceGround = Boolean(o.bounceGround);
    s.trailX.fill(o.x);
    s.trailY.fill(o.y);
    s.trailZ.fill(o.z);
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
    maxAlpha: number,
  ) => {
    const pool = smokeRef.current;
    if (pool.length === 0) return;
    const idx = smokeCursorRef.current % pool.length;
    smokeCursorRef.current = (idx + 1) % pool.length;
    Object.assign(pool[idx], { alive: true, x, y, z, vx, vy, vz, age: 0, life, baseSize, maxAlpha });
  };

  const flash = (intensity: number, color: THREE.Color, x: number, y: number, z: number) => {
    if (intensity < flashIntensityRef.current * 0.8) return;
    flashIntensityRef.current = Math.min(1.5, Math.max(flashIntensityRef.current, intensity));
    flashColorRef.current.copy(color);
    flashPosRef.current.set(x, y, z);
  };

  const notifyApex = (x: number, y: number, z: number) => {
    onApexReached?.(apexVecRef.current.set(x, y, z));
  };

  const schedule = (triggerTime: number, action: () => void) => {
    eventsRef.current.push({ triggerTime, fired: false, action });
  };

  const triggerBurst = (cx: number, cy: number, cz: number, b: BurstOptions) => {
    const fx = product.visualEffectSettings;
    const colorOffset = b.colorOffset ?? 0;
    const trailMult = b.trailMult ?? 1;
    const lifeMult = b.lifeMult ?? 1;
    const requested = 215 * fx.particleDensity * budgets.densityScale * b.scale * (b.countMult ?? 1);
    const count = Math.round(Math.max(26, Math.min(budgets.maxStars * 0.52, requested)));

    const vectors = generatePatternVectors(
      b.brocade ? 'willow' : b.pattern,
      count,
      product.customPatternPoints,
      fx.randomSeed + colorOffset * 37,
    );

    const speed = 24.5 * fx.visualSpread * b.scale * spreadScale;
    const flashColor = b.brocade ? GOLD.clone() : pickPaletteColor(colorOffset, 0.1).clone();
    flash(1.15 * fx.brightness * Math.min(1.2, b.scale), flashColor, cx, cy, cz);

    if (b.notifyApex) notifyApex(cx, cy, cz);
    if (enableAudio && b.sound) {
      soundEngine.playAerialBurst(Math.min(1.5, b.sound * fx.brightness), 0.08);
    }

    const c1 = new THREE.Color();
    const c2 = new THREE.Color();
    // Small bursts need finer stars to stay crisp
    const sizeScale = Math.min(1.1, 0.5 + b.scale * 0.5);

    vectors.forEach((v, i) => {
      const phase = i / vectors.length;
      const droop = Boolean(v.isWillow || b.brocade);
      if (b.brocade) {
        c1.set('#ffe499');
        c2.set('#ff8f32');
      } else {
        c1.copy(pickPaletteColor(v.colorIndex + colorOffset, phase));
        if (b.goldenTails) c2.copy(c1).lerp(GOLD, 0.8);
        else if (product.colors.length > 1) c2.copy(pickPaletteColor(v.colorIndex + colorOffset + 1, (phase + 0.35) % 1));
        else c2.copy(c1).lerp(DEEP_GOLD, 0.65);
      }

      spawnStar({
        x: cx,
        y: cy,
        z: cz,
        vx: v.x * speed * v.speedScale,
        vy: v.y * speed * v.speedScale + (droop ? 2.6 : 1.2),
        vz: v.z * speed * v.speedScale,
        life: (droop ? 3.85 : v.isCore ? 2.3 : 2.9) * fx.animationDuration * lifeMult * (0.86 + Math.random() * 0.28),
        drag: droop ? 1.52 : 1.82,
        gravity: droop ? 4.35 : 2.6,
        size: (v.isCore ? 0.82 : 1.04) * fx.brightness * sizeScale,
        trail: (v.trailScale ?? 1) * fx.trailLength * trailMult,
        color1: c1,
        color2: c2,
        colorTransition: b.goldenTails ? Math.max(0.55, fx.colorTransition) : fx.colorTransition,
        sparkle: fx.sparkleIntensity * (v.sparkleBias ?? 1),
        crackleSpeed: !v.isCore && fx.sparkleIntensity > 0.45 && Math.random() < 0.26 ? 4.8 : 0,
      });
    });

    if (b.crackleRing) {
      // A second skin just outside the pattern that fizzes into gold glitter
      schedule(sequenceTimeRef.current + 0.16, () => {
        const ringCount = Math.round(64 * budgets.densityScale);
        for (let i = 0; i < ringCount; i++) {
          const a = (i / ringCount) * Math.PI * 2;
          const v = speed * (1.24 + Math.random() * 0.06);
          spawnStar({
            x: cx,
            y: cy,
            z: cz,
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v + 1.2,
            vz: (Math.random() - 0.5) * 2,
            life: (1.5 + Math.random() * 0.5) * fx.animationDuration,
            drag: 1.82,
            gravity: 2.6,
            size: 0.6 * fx.brightness,
            trail: 0.55,
            color1: WHITE_HOT,
            color2: GOLD,
            colorTransition: 0.9,
            sparkle: 1.4,
            crackleSpeed: 6.5,
            crackleCount: 3,
          });
        }
      });
    }

    for (let i = 0; i < (b.embers ?? 0); i++) {
      const a = Math.random() * Math.PI * 2;
      const v = Math.sqrt(Math.random()) * speed * 0.7;
      spawnStar({
        x: cx,
        y: cy,
        z: cz,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v + 1.5,
        vz: (Math.random() - 0.5) * v,
        life: (4.2 + Math.random() * 1.6) * fx.animationDuration,
        drag: 2.1,
        gravity: 1.9,
        size: 0.42 * fx.brightness,
        trail: 0.5,
        color1: GOLD,
        color2: EMBER,
        colorTransition: 0.9,
        sparkle: 1.5,
      });
    }

    const smokeCount = Math.round(THREE.MathUtils.clamp(6 * b.scale, 2, 8));
    for (let i = 0; i < smokeCount; i++) {
      const a = (i / smokeCount) * Math.PI * 2 + Math.random() * 0.5;
      const v = 1.2 + Math.random() * 2;
      spawnSmoke(
        cx + (Math.random() - 0.5) * 1.8,
        cy + (Math.random() - 0.5) * 1.8,
        cz + (Math.random() - 0.5) * 1.8,
        Math.cos(a) * v,
        0.5 + Math.random() * 0.9,
        Math.sin(a) * v,
        5.8 * b.scale + Math.random() * 2.5,
        4 + Math.random() * 2,
        0.085,
      );
    }
  };

  /** Upward fan of sparks at the tube mouth */
  const muzzleBlast = (x: number, y: number, z: number, count: number, spread: number, power: number, size: number) => {
    const color = pickPaletteColor(0, 0.2).clone();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.7) * spread;
      spawnStar({
        x,
        y,
        z,
        vx: Math.cos(a) * r,
        vy: power * (0.55 + Math.random() * 0.45),
        vz: Math.sin(a) * r,
        life: 0.55 + Math.random() * 0.6,
        drag: 1.5,
        gravity: 9,
        size: size * (0.6 + Math.random() * 0.6),
        trail: 0.7,
        color1: WHITE_HOT,
        color2: i % 3 === 0 ? color : DEEP_GOLD,
        colorTransition: 0.8,
        sparkle: 0.9,
        bounceGround: true,
      });
    }
    for (let i = 0; i < 4; i++) {
      spawnSmoke(x, y + 0.3, z, (Math.random() - 0.5) * 1.6, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 1.6, 2 + Math.random(), 2.6, 0.14);
    }
    flash(0.7, GOLD, x, y + 1, z);
  };

  // Start a fresh choreography whenever launchTrigger increments
  useEffect(() => {
    if (launchTrigger <= 0) return;

    const [ox, oy, oz] = origin;
    const dur = product.visualEffectSettings.animationDuration;
    const sizeBoost = { compact: 0.92, standard: 1, grand: 1.12 }[product.sizePreset];
    const farZ = oz + seawardDrift;
    const whoosh = (type: FireworkType) => {
      if (enableAudio) soundEngine.playLaunchWhoosh(type);
    };

    shellsRef.current = [];
    eventsRef.current = [];
    sequenceTimeRef.current = 0;
    sequenceActiveRef.current = true;
    emitUntilRef.current = 0;
    emitClockRef.current = 0;

    const fire = (
      to: [number, number, number],
      fuse: number,
      burst: BurstOptions,
      style: Partial<Pick<ActiveShell, 'sway' | 'swayTurns' | 'tailRate' | 'tailSize' | 'pearl'>> = {},
    ) => {
      shellsRef.current.push({
        alive: true,
        from: [ox, oy, oz],
        to,
        age: 0,
        fuse,
        sway: 0,
        swayTurns: 1,
        tailRate: 90,
        tailClock: 0,
        tailSize: 0.48,
        pearl: null,
        burst,
        ...style,
      });
    };

    switch (product.fireworkType) {
      case 'shell': {
        whoosh('shell');
        muzzleBlast(ox, oy, oz, 46, 4.2, 15, 0.42);
        const fuse = fuseTimeOverride ?? 1.45;
        fire(
          [ox, apexHeightOverride ?? 23, farZ],
          fuse,
          {
            pattern: product.pattern,
            scale: 1.34 * sizeBoost,
            goldenTails: true,
            countMult: 1.25,
            trailMult: 1.5,
            lifeMult: 1.25,
            crackleRing: true,
            sound: 1.35,
            notifyApex: true,
          },
          { tailRate: 150, tailSize: 0.62 },
        );
        sequenceEndTimeRef.current = fuse + 4.9 * dur;
        break;
      }

      case 'rocket': {
        whoosh('rocket');
        const fuse = fuseTimeOverride ?? 1.3;
        fire(
          [ox + (Math.random() - 0.5) * 2, apexHeightOverride ?? 21, farZ],
          fuse,
          { pattern: product.pattern, scale: 1.06 * sizeBoost, embers: Math.round(34 * budgets.densityScale), sound: 1, notifyApex: true },
          { sway: Math.random() < 0.5 ? 1.7 : -1.7, swayTurns: 1.5, tailRate: 130 },
        );
        sequenceEndTimeRef.current = fuse + 4.6 * dur;
        break;
      }

      case 'fountain': {
        const length = 6.8 * THREE.MathUtils.clamp(dur, 0.8, 1.25);
        emitUntilRef.current = length;
        whoosh('fountain');
        if (enableAudio) soundEngine.playFountainFizz(length);
        notifyApex(ox, oy + 4.5, oz);
        sequenceEndTimeRef.current = length + 1.8;
        break;
      }

      case 'sparkler': {
        const length = 8.5 * THREE.MathUtils.clamp(dur, 0.8, 1.25);
        emitUntilRef.current = length;
        whoosh('sparkler');
        if (enableAudio) soundEngine.playFountainFizz(length);
        notifyApex(ox, oy, oz);
        sequenceEndTimeRef.current = length + 0.8;
        break;
      }

      case 'candle': {
        const lean = [-2.4, 1.9, -1.2, 2.6, -1.9, 0.2];
        const height = [12, 13.5, 15, 13, 14.5, 17];
        lean.forEach((dx, i) => {
          schedule(0.15 + i * 0.88, () => {
            const last = i === lean.length - 1;
            whoosh('candle');
            muzzleBlast(ox, oy, oz, 12, 1.6, 7, 0.26);
            fire(
              [ox + dx, height[i], oz - 6],
              0.86,
              {
                pattern: last ? product.pattern : 'circle',
                scale: (last ? 0.62 : 0.4) * sizeBoost,
                colorOffset: i,
                countMult: last ? 1.5 : 1.15,
                lifeMult: 0.72,
                trailMult: 0.8,
                sound: last ? 0.9 : 0.55,
                notifyApex: last,
              },
              { pearl: pickPaletteColor(i, i / 6).clone(), tailRate: 60, tailSize: 0.24 },
            );
          });
        });
        sequenceEndTimeRef.current = 0.15 + 5 * 0.88 + 0.86 + 3 * dur;
        break;
      }

      case 'grand': {
        whoosh('grand');
        muzzleBlast(ox, oy, oz, 40, 5.5, 15, 0.45);

        // Stage 1: rapid battery sweeping left to right and back
        const salvo = 12;
        for (let i = 0; i < salvo; i++) {
          schedule(0.05 + i * 0.16, () => {
            const sweep = i < salvo / 2 ? (i / (salvo / 2 - 1)) * 2 - 1 : 1 - ((i - salvo / 2) / (salvo / 2 - 1)) * 2;
            if (i > 0 && i % 3 === 0) whoosh('candle');
            fire(
              [ox + sweep * 11 * spreadScale, 14.5 + (i % 3) * 1.6, farZ],
              0.72,
              { pattern: 'circle', scale: 0.34, colorOffset: i, lifeMult: 0.55, trailMult: 0.7, sound: i % 3 === 0 ? 0.6 : 0 },
              { tailRate: 70, tailSize: 0.4 },
            );
          });
        }

        // Stage 2: wide layers around the signature pattern
        schedule(2.35, () => {
          whoosh('grand');
          muzzleBlast(ox, oy, oz, 24, 4, 14, 0.4);
          fire([ox - 9.5 * spreadScale, 17, farZ - 2], 0.98, { pattern: 'flower', scale: 0.62, colorOffset: 1, sound: 0.7 });
          fire([ox + 9.5 * spreadScale, 17, farZ - 2], 1.08, { pattern: 'flower', scale: 0.62, colorOffset: 2, sound: 0.7 });
          fire([ox, 23.5, farZ], 1.32, { pattern: product.pattern, scale: 1.16 * sizeBoost, sound: 1.25, notifyApex: true });
        });

        // Stage 3: golden brocade crown finale
        schedule(4.5, () => {
          whoosh('grand');
          muzzleBlast(ox, oy, oz, 30, 5, 15, 0.45);
          fire([ox - 9 * spreadScale, 20, farZ - 2], 1.1, { pattern: 'willow', scale: 0.86, brocade: true, trailMult: 1.35, sound: 0.9 });
          fire([ox + 9 * spreadScale, 20, farZ - 2], 1.2, { pattern: 'willow', scale: 0.86, brocade: true, trailMult: 1.35, sound: 0.9 });
          fire([ox, 26, farZ], 1.42, { pattern: 'willow', scale: 1.14, brocade: true, trailMult: 1.6, sound: 1.4 });
        });
        sequenceEndTimeRef.current = 6 + 4.6 * dur;
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchTrigger]);

  const emitFountain = (dt: number) => {
    const [ox, oy, oz] = origin;
    const fx = product.visualEffectSettings;
    const elapsed = sequenceTimeRef.current;
    const progress = elapsed / emitUntilRef.current;

    // Ignition, steady jet, surge, fade
    let height: number;
    let spread: number;
    if (progress < 0.2) {
      height = 0.35 + (progress / 0.2) * 0.6;
      spread = 0.65;
    } else if (progress < 0.6) {
      height = 1 + Math.sin(elapsed * 4.2) * 0.14;
      spread = 1;
    } else if (progress < 0.88) {
      height = 1.3 + Math.sin(elapsed * 7.5) * 0.2;
      spread = 1.35;
    } else {
      height = 0.35 + ((1 - progress) / 0.12) * 0.8;
      spread = 0.8;
    }
    const surge = progress >= 0.6 && progress < 0.88;

    emitClockRef.current += dt * 190 * fx.particleDensity * budgets.densityScale * (progress > 0.88 ? 0.5 : 1);
    const c1 = new THREE.Color();
    const c2 = new THREE.Color();
    while (emitClockRef.current >= 1) {
      emitClockRef.current -= 1;
      const angle = Math.random() * Math.PI * 2;
      const cone = Math.pow(Math.random(), 0.65) * 2.6 * spread * fx.visualSpread;
      const colorIdx = Math.floor(elapsed * 0.9) + (Math.random() < 0.35 ? 1 : 0);
      if (progress < 0.18 || Math.random() < 0.22) {
        c1.copy(WHITE_HOT);
        c2.copy(DEEP_GOLD);
      } else {
        c1.copy(pickPaletteColor(colorIdx, (elapsed * 0.25 + Math.random() * 0.2) % 1));
        c2.copy(pickPaletteColor(colorIdx + 1, (elapsed * 0.25 + 0.45) % 1));
      }
      spawnStar({
        x: ox + (Math.random() - 0.5) * 0.05,
        y: oy,
        z: oz + (Math.random() - 0.5) * 0.05,
        vx: Math.cos(angle) * cone,
        vy: (8.6 + Math.random() * 5.4) * height * Math.sqrt(fx.visualSpread),
        vz: Math.sin(angle) * cone,
        life: 1.1 + Math.random() * 0.8,
        drag: 0.75,
        gravity: 10.6,
        size: (0.16 + Math.random() * 0.14) * fx.brightness,
        trail: 0.5 * fx.trailLength,
        color1: c1,
        color2: c2,
        colorTransition: Math.max(0.35, fx.colorTransition),
        sparkle: surge ? Math.max(1.1, fx.sparkleIntensity * 1.35) : fx.sparkleIntensity,
        crackleSpeed: surge && Math.random() < 0.18 ? 2.6 : 0,
        bounceGround: true,
      });
    }

    flash(
      (0.5 + 0.2 * Math.sin(elapsed * 18)) * height * fx.brightness,
      pickPaletteColor(Math.floor(elapsed * 0.9), (elapsed * 0.2) % 1),
      ox,
      oy + 2.4 * height,
      oz,
    );
    if (Math.random() < dt * 6) {
      spawnSmoke(ox, oy + 0.4, oz, 0.35 + (Math.random() - 0.5) * 0.8, 1.4 + Math.random(), (Math.random() - 0.5) * 0.8, 2 + Math.random(), 3.2, 0.1);
    }
  };

  const emitSparkler = (dt: number) => {
    const [ox, oy, oz] = origin;
    const fx = product.visualEffectSettings;
    const elapsed = sequenceTimeRef.current;
    const progress = elapsed / emitUntilRef.current;
    const { scale, emitY } = getFireworkSize('sparkler', product.sizePreset);
    const baseY = oy - emitY;

    // Sticks catch one after another, then settle into an even crackle
    const lit = Math.min(8, 1 + Math.floor(elapsed / 0.16));
    const fade = progress > 0.9 ? (1 - progress) / 0.1 : 1;
    const flutter = 0.86 + 0.14 * Math.sin(elapsed * 31) * Math.sin(elapsed * 12.7);

    emitClockRef.current += dt * 900 * fx.particleDensity * budgets.densityScale * (lit / 8) * fade * flutter;
    const accent = new THREE.Color();
    while (emitClockRef.current >= 1) {
      emitClockRef.current -= 1;
      const [tx, ty, tz] = sparklerTip(Math.floor(Math.random() * lit), progress);
      const theta = Math.random() * Math.PI * 2;
      const up = Math.random() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const long = Math.random() < 0.3;
      const v = (long ? 3.4 + Math.random() * 1.8 : 1.4 + Math.random() * 1.8) * scale * fx.visualSpread;
      const roll = Math.random();
      let c1 = WHITE_HOT;
      let c2 = GOLD;
      if (roll < 0.3) {
        c1 = SILVER;
        c2 = SILVER;
      } else if (roll > 0.84) {
        c2 = accent.copy(pickPaletteColor(Math.floor(Math.random() * 5), elapsed % 1));
      }
      spawnStar({
        x: ox + tx * scale,
        y: baseY + ty * scale,
        z: oz + tz * scale,
        vx: Math.cos(theta) * flat * v,
        vy: up * v + 0.35,
        vz: Math.sin(theta) * flat * v,
        life: (long ? 0.3 : 0.16) + Math.random() * 0.22,
        drag: 5.2,
        gravity: 2.4,
        size: (0.012 + Math.random() * 0.014) * fx.brightness,
        trail: 0.32 * fx.trailLength,
        color1: c1,
        color2: c2,
        colorTransition: 0.7,
        sparkle: 0.6 + fx.sparkleIntensity * 0.6,
        // Branching: long sparks split into a small fork at the tip
        crackleSpeed: long ? 1.5 * scale : 0,
        crackleCount: 3,
      });
    }

    // Incandescent bead on every burning tip
    for (let i = 0; i < lit; i++) {
      const [tx, ty, tz] = sparklerTip(i, progress);
      spawnStar({
        x: ox + tx * scale,
        y: baseY + ty * scale,
        z: oz + tz * scale,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0.06,
        drag: 0,
        gravity: 0,
        size: (0.1 + Math.random() * 0.06) * fade * fx.brightness,
        trail: 0.05,
        color1: WHITE_HOT,
        color2: GOLD,
        colorTransition: 0.4,
        sparkle: 0,
      });
    }

    flash((0.5 + Math.random() * 0.14) * fade * fx.brightness, GOLD, ox, oy + 0.25, oz + 0.25);
    if (Math.random() < dt * 3) {
      spawnSmoke(ox, oy + 0.15, oz, 0.1, 0.5, -0.1, 0.5 + Math.random() * 0.3, 2.4, 0.06);
    }
  };

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05) * (slowMotion ? 0.35 : 1.0);
    starMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    const fx = product.visualEffectSettings;

    // 1. Timeline
    if (sequenceActiveRef.current) {
      sequenceTimeRef.current += dt;
      for (const ev of eventsRef.current) {
        if (!ev.fired && sequenceTimeRef.current >= ev.triggerTime) {
          ev.fired = true;
          ev.action();
        }
      }
      if (sequenceTimeRef.current < emitUntilRef.current) {
        if (product.fireworkType === 'sparkler') emitSparkler(dt);
        else emitFountain(dt);
      }
      if (sequenceTimeRef.current >= sequenceEndTimeRef.current) {
        sequenceActiveRef.current = false;
        onSequenceComplete?.();
      }
    }

    // 2. Climbing shells
    for (const sh of shellsRef.current) {
      if (!sh.alive) continue;
      sh.age = Math.min(sh.fuse, sh.age + dt);
      const t = sh.age / sh.fuse;
      const climb = (sh.to[1] - sh.from[1]) / sh.fuse + 0.5 * SHELL_GRAVITY * sh.fuse;
      const x = sh.from[0] + (sh.to[0] - sh.from[0]) * t + Math.sin(t * Math.PI * sh.swayTurns) * sh.sway * (1 - t);
      const y = sh.from[1] + climb * sh.age - 0.5 * SHELL_GRAVITY * sh.age * sh.age;
      const z = sh.from[2] + (sh.to[2] - sh.from[2]) * t;
      const vy = climb - SHELL_GRAVITY * sh.age;

      sh.tailClock += dt * sh.tailRate;
      while (sh.tailClock >= 1) {
        sh.tailClock -= 1;
        spawnStar({
          x: x + (Math.random() - 0.5) * 0.12,
          y: y - Math.random() * vy * dt,
          z,
          vx: (Math.random() - 0.5) * 1.5,
          vy: -vy * 0.08 + (Math.random() - 0.5) * 1.2,
          vz: (Math.random() - 0.5) * 1.5,
          life: 0.35 + Math.random() * 0.45,
          drag: 2.2,
          gravity: 4.5,
          size: sh.tailSize * fx.brightness * (0.6 + Math.random() * 0.5),
          trail: 0.5,
          color1: sh.pearl ?? WHITE_HOT,
          color2: sh.pearl ? GOLD : DEEP_GOLD,
          colorTransition: 0.85,
          sparkle: 0.9,
        });
      }
      // The glowing head itself
      spawnStar({
        x,
        y,
        z,
        vx: 0,
        vy,
        vz: 0,
        life: 0.09,
        drag: 0,
        gravity: 0,
        size: (sh.pearl ? 1.05 : sh.tailSize * 1.3) * fx.brightness,
        trail: 0.05,
        color1: sh.pearl ?? WHITE_HOT,
        color2: sh.pearl ?? GOLD,
        colorTransition: 0.2,
        sparkle: 0,
      });
      if (sh.pearl) flash(0.28, sh.pearl, x, y, z);

      if (sh.age >= sh.fuse) {
        sh.alive = false;
        triggerBurst(x, y, z, sh.burst);
      }
    }

    // 3. Stars, trails and crackle
    const stars = starsRef.current;
    const positions = starBuffers.position.array as Float32Array;
    const colors = starBuffers.color.array as Float32Array;
    const sizes = starBuffers.size.array as Float32Array;
    const alphas = starBuffers.alpha.array as Float32Array;
    const sparkles = starBuffers.sparkle.array as Float32Array;
    const heats = starBuffers.heat.array as Float32Array;

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const base = i * VERTS_PER_STAR;
      if (!s.alive) continue;

      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        alphas.fill(0, base, base + VERTS_PER_STAR);
        continue;
      }

      const dragFactor = Math.exp(-s.drag * dt);
      s.vx = s.vx * dragFactor + 0.12 * dt;
      s.vy = s.vy * dragFactor - s.gravity * dt;
      s.vz *= dragFactor;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      if (s.bounceGround && s.y < groundY) {
        s.y = groundY;
        s.vy = Math.abs(s.vy) * 0.34;
        s.vx = s.vx * 0.65 + (Math.random() - 0.5) * 1.4;
        s.vz = s.vz * 0.65 + (Math.random() - 0.5) * 1.4;
      }

      // Sample the path at a fixed time step so ribbons look the same at any frame rate
      s.trailClock += dt;
      if (s.trailClock >= s.trailStep) {
        s.trailClock %= s.trailStep;
        s.trailX.copyWithin(1, 0, TRAIL_SEGMENTS - 1);
        s.trailY.copyWithin(1, 0, TRAIL_SEGMENTS - 1);
        s.trailZ.copyWithin(1, 0, TRAIL_SEGMENTS - 1);
        s.trailX[0] = s.x;
        s.trailY[0] = s.y;
        s.trailZ[0] = s.z;
      }

      const lifeT = s.age / s.life;

      if (s.crackleSpeed > 0 && lifeT > 0.66) {
        const v = s.crackleSpeed;
        s.crackleSpeed = 0;
        for (let m = 0; m < s.crackleCount; m++) {
          spawnStar({
            x: s.x,
            y: s.y,
            z: s.z,
            vx: s.vx * 0.5 + (Math.random() - 0.5) * v * 2,
            vy: s.vy * 0.5 + (Math.random() - 0.5) * v * 2,
            vz: s.vz * 0.5 + (Math.random() - 0.5) * v * 2,
            life: Math.min(0.5, s.life * 0.5) * (0.5 + Math.random() * 0.6),
            drag: Math.max(2.6, s.drag),
            gravity: 3.4,
            size: s.size * 0.6,
            trail: 0.3,
            color1: WHITE_HOT,
            color2: GOLD,
            colorTransition: 0.85,
            sparkle: 1.4,
          });
        }
      }

      const mix = Math.min(1, lifeT * (0.4 + s.colorTransition * 1.1));
      const cr = s.r1 + (s.r2 - s.r1) * mix;
      const cg = s.g1 + (s.g2 - s.g1) * mix;
      const cb = s.b1 + (s.b2 - s.b1) * mix;
      const fade = lifeT < 0.06 ? lifeT / 0.06 : Math.pow(1 - (lifeT - 0.06) / 0.94, 1.25);
      const heat = Math.max(0, 1 - lifeT * 2.4);

      const v3 = base * 3;
      positions[v3] = s.x;
      positions[v3 + 1] = s.y;
      positions[v3 + 2] = s.z;
      colors[v3] = cr;
      colors[v3 + 1] = cg;
      colors[v3 + 2] = cb;
      sizes[base] = s.size * (0.72 + 0.38 * (1 - lifeT));
      alphas[base] = fade;
      sparkles[base] = s.sparkle;
      heats[base] = heat;

      for (let t = 0; t < TRAIL_SEGMENTS; t++) {
        const tv = base + 1 + t;
        const tv3 = tv * 3;
        const frac = (t + 1) / (TRAIL_SEGMENTS + 1);
        positions[tv3] = s.trailX[t];
        positions[tv3 + 1] = s.trailY[t];
        positions[tv3 + 2] = s.trailZ[t];
        // Trails cool gently towards ember gold
        const ember = frac * 0.34;
        colors[tv3] = cr * (1 - ember) + ember;
        colors[tv3 + 1] = cg * (1 - ember) + 0.6 * ember;
        colors[tv3 + 2] = cb * (1 - ember) + 0.2 * ember;
        sizes[tv] = s.size * (0.52 - frac * 0.34);
        alphas[tv] = fade * Math.pow(1 - frac, 1.15) * 0.8;
        sparkles[tv] = s.sparkle * 0.5;
        heats[tv] = heat * (1 - frac) * 0.4;
      }
    }
    for (const attr of Object.values(starBuffers)) attr.needsUpdate = true;

    // 4. Smoke
    const smokePos = smokeBuffers.position.array as Float32Array;
    smokeRef.current.forEach((p, i) => {
      if (p.alive) p.age += dt;
      if (!p.alive || p.age >= p.life) {
        p.alive = false;
        smokeBuffers.alpha.array[i] = 0;
        return;
      }
      const t = p.age / p.life;
      p.x += (p.vx + 0.45) * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= Math.exp(-0.55 * dt);
      p.vy *= Math.exp(-0.45 * dt);
      p.vz *= Math.exp(-0.55 * dt);
      smokePos[i * 3] = p.x;
      smokePos[i * 3 + 1] = p.y;
      smokePos[i * 3 + 2] = p.z;
      smokeBuffers.size.array[i] = p.baseSize * (0.7 + t * 1.45);
      smokeBuffers.alpha.array[i] = p.maxAlpha * (t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82);
    });
    for (const attr of Object.values(smokeBuffers)) attr.needsUpdate = true;

    // 5. Sky flash, shared with the sea and sand
    flashIntensityRef.current =
      flashIntensityRef.current > 0.002 ? flashIntensityRef.current * Math.exp(-2.4 * dt) : 0;
    smokeMaterial.uniforms.uFlashColor.value.copy(flashColorRef.current);
    smokeMaterial.uniforms.uFlashIntensity.value = flashIntensityRef.current;
    onFlashChange?.(flashIntensityRef.current, flashColorRef.current, flashPosRef.current);
  });

  return (
    <group>
      <points geometry={smokeGeometry} material={smokeMaterial} frustumCulled={false} renderOrder={3} />
      <lineSegments geometry={streakGeometry} material={streakMaterial} frustumCulled={false} renderOrder={4} />
      <points geometry={starGeometry} material={starMaterial} frustumCulled={false} renderOrder={5} />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Live miniature of the current design, floating above the model in the workshop
// ---------------------------------------------------------------------------
const PREVIEW_LOOP_MS: Record<FireworkType, number> = {
  rocket: 5200,
  shell: 5600,
  fountain: 8000,
  grand: 10000,
  candle: 8200,
  sparkler: 9200,
};

export interface MiniFireworkPreviewProps {
  product: FireworkProduct;
  /** Where the model itself stands */
  position: [number, number, number];
}

export const MiniFireworkPreview: React.FC<MiniFireworkPreviewProps> = ({ product, position }) => {
  const [pulse, setPulse] = React.useState(1);
  const { fireworkType, sizePreset } = product;

  useEffect(() => {
    setPulse((p) => p + 1);
    const timer = window.setInterval(() => setPulse((p) => p + 1), PREVIEW_LOOP_MS[fireworkType]);
    return () => window.clearInterval(timer);
  }, [
    fireworkType,
    product.pattern,
    product.colors,
    product.customPatternPoints,
    product.visualEffectSettings,
  ]);

  const { emitY, height } = getFireworkSize(fireworkType, sizePreset);
  // The sparkler is already life-size; everything else is shrunk to fit above the bench
  const scale = { rocket: 0.03, shell: 0.036, grand: 0.034, candle: 0.05, fountain: 0.1, sparkler: 1 }[fireworkType];
  const isSparkler = fireworkType === 'sparkler';
  const startY = fireworkType === 'fountain' ? emitY : height;

  return (
    <group
      position={[position[0], position[1] + (isSparkler ? 0 : startY), position[2]]}
      scale={scale}
    >
      <FireworkEngine
        product={product}
        launchTrigger={pulse}
        qualityTier="low"
        origin={[0, isSparkler ? emitY : 0, 0]}
        spreadScale={0.8}
        groundY={isSparkler ? 0 : -startY / scale}
        enableAudio={false}
      />
    </group>
  );
};

// ---------------------------------------------------------------------------
// Cinematic distant horizon fireworks for the Main Menu background
// ---------------------------------------------------------------------------
const KRAFT = PACKAGING_TEMPLATES[0];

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
  onFlashChange?: (intensity: number, color: THREE.Color, position: THREE.Vector3) => void;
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
  const posARef = useRef(new THREE.Vector3());
  const flashBRef = useRef(0);
  const colorBRef = useRef(new THREE.Color('#3b9eff'));
  const posBRef = useRef(new THREE.Vector3());

  const emitCombinedFlash = React.useCallback(() => {
    if (!onFlashChange) return;
    if (flashARef.current >= flashBRef.current) {
      onFlashChange(flashARef.current, colorARef.current, posARef.current);
    } else {
      onFlashChange(flashBRef.current, colorBRef.current, posBRef.current);
    }
  }, [onFlashChange]);

  const handleFlashA = React.useCallback(
    (intensity: number, color: THREE.Color, position: THREE.Vector3) => {
      flashARef.current = intensity;
      colorARef.current.copy(color);
      posARef.current.copy(position);
      emitCombinedFlash();
    },
    [emitCombinedFlash],
  );

  const handleFlashB = React.useCallback(
    (intensity: number, color: THREE.Color, position: THREE.Vector3) => {
      flashBRef.current = intensity;
      colorBRef.current.copy(color);
      posBRef.current.copy(position);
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
      name: '',
      brandName: '',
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
        templateId: KRAFT.id,
        backgroundColor: KRAFT.backgroundColor,
        secondaryColor: KRAFT.secondaryColor,
        patternId: KRAFT.patternId,
        productName: '',
        brandName: '',
        fontFamily: KRAFT.fontFamily,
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
