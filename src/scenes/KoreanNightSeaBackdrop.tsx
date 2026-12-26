import React, { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

// All colours below are design-token sRGB hex values, converted to linear by THREE.Color.

const BRIDGE_Z = -112;
const BRIDGE_TOWER_X = 17;
const BRIDGE_HALF_SPAN = 62;
const DECK_Y = 3.1;
const TOWER_TOP_Y = 13.4;
const MOON_POSITION: [number, number, number] = [22, 47, -124];

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uCityGlow;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  uniform vec3 uFlashDir;
  uniform vec3 uMoonDir;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = max(dir.y, 0.0);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.26, h));
    sky = mix(sky, uZenith, smoothstep(0.2, 0.78, h));

    // Warm violet light pollution hugging the coastline
    sky = mix(sky, uCityGlow * 1.5, exp(-h * 15.0) * 0.6);

    // Thin high haze, faintly moonlit
    vec2 q = dir.xz / (h + 0.22);
    float haze = smoothstep(0.45, 0.95, noise(q * 1.6) * 0.65 + noise(q * 3.7) * 0.35);
    float moon = max(dot(dir, uMoonDir), 0.0);
    sky += vec3(0.010, 0.014, 0.024) * haze * smoothstep(0.02, 0.2, h) * (0.4 + pow(moon, 6.0) * 1.8);

    // Firework light scattering in the air around the burst
    float glow = pow(max(dot(dir, uFlashDir), 0.0), 9.0);
    sky += uFlashColor * min(uFlashIntensity, 1.0) * (glow * 0.035 + 0.003);

    // Dither away gradient banding
    sky += (hash(gl_FragCoord.xy) - 0.5) / 420.0;
    gl_FragColor = vec4(max(sky, 0.0), 1.0);
  }
`;

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uShoreZ;
  varying vec3 vWorldPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float offshore = smoothstep(uShoreZ + 1.0, uShoreZ - 22.0, wp.z);
    wp.y += (sin(wp.x * 0.13 + uTime * 0.8) * 0.15
           + cos(wp.z * 0.21 - uTime * 1.05) * 0.13
           + sin(wp.x * 0.29 - wp.z * 0.17 + uTime * 1.5) * 0.06) * offshore;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uShoreZ;
  uniform vec3 uDeep;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyMid;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  uniform vec3 uFlashPos;
  uniform vec3 uMoonDir;
  varying vec3 vWorldPos;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  // Crossing swells plus drifting chop
  float waveHeight(vec2 p) {
    float t = uTime;
    vec2 warp = vec2(noise(p * 0.13 + t * 0.08), noise(p * 0.13 - t * 0.07)) * 3.0;
    vec2 q = p + warp;
    float h = sin(q.x * 0.34 + q.y * 0.72 + t * 1.1) * 0.34;
    h += sin(q.x * -0.52 + q.y * 0.95 + t * 1.45) * 0.22;
    h += (noise(q * 0.9 + vec2(t * 0.5, t * 0.7)) - 0.5) * 0.62;
    h += (noise(q * 2.3 - vec2(t * 0.8, -t * 0.6)) - 0.5) * 0.3;
    return h;
  }

  // Mirrored light source seen in the water, stretched into a vertical glitter path
  float glitter(vec3 refl, vec3 lightDir, float tightX, float tightY) {
    vec2 r = refl.xy / max(length(refl.xz), 0.001);
    vec2 l = lightDir.xy / max(length(lightDir.xz), 0.001);
    vec2 d = r - l;
    return exp(-d.x * d.x * tightX - d.y * d.y * tightY);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 view = toCam / dist;

    // Flatten the ripples with distance so the far sea shimmers instead of aliasing
    float amp = 0.17 / (1.0 + dist * 0.021);
    float e = 0.06 + dist * 0.0035;
    float h0 = waveHeight(p);
    vec3 n = normalize(vec3(
      -(waveHeight(p + vec2(e, 0.0)) - h0) / e * amp,
      1.0,
      -(waveHeight(p + vec2(0.0, e)) - h0) / e * amp
    ));

    float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(view, n), 0.0), 5.0);
    vec3 refl = reflect(-view, n);
    refl.y = abs(refl.y);

    vec3 skyRefl = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.4, refl.y));
    vec3 col = mix(uDeep, skyRefl, clamp(fresnel * 0.9, 0.0, 0.8));
    col *= 0.86 + 0.28 * h0;

    // Moonlight shimmer
    col += vec3(0.80, 0.88, 1.0) * glitter(refl, uMoonDir, 700.0, 7.0) * (0.06 + 0.3 * smoothstep(0.1, 0.55, h0));

    // City and bridge lights drawn down into long amber / cyan ribbons
    float shoreGlow = exp(-refl.y * refl.y * 90.0) * smoothstep(-22.0, -96.0, vWorldPos.z);
    float column = refl.x / max(-refl.z, 0.05) * 46.0;
    float streak = pow(noise(vec2(column, 3.7)), 3.0) * 1.7;
    float cyan = smoothstep(0.6, 0.75, noise(vec2(column * 0.7, 9.1)));
    col += mix(vec3(1.0, 0.45, 0.11), vec3(0.04, 0.50, 0.94), cyan) * streak * shoreGlow * 0.28;

    // Live firework reflection: a broad colour wash plus a bright broken glitter path
    float flash = min(uFlashIntensity, 1.35);
    if (flash > 0.004) {
      vec3 flashDir = normalize(uFlashPos - vWorldPos);
      float path = glitter(refl, flashDir, 9.0, 1.5);
      float sharp = glitter(refl, flashDir, 60.0, 3.2);
      float sparkle = smoothstep(0.05, 0.5, h0);
      float glow = path * (0.10 + 0.28 * sparkle) + sharp * (0.12 + 0.38 * sparkle) + 0.012;
      col += uFlashColor * min(flash * glow, 0.5);
    }

    // Lapping surf: a bright edge with a thinner line drawing back behind it
    float wob = noise(vec2(p.x * 0.35, uTime * 0.25)) * 1.6 + sin(uTime * 0.65) * 0.55;
    float shore = uShoreZ - p.y + wob - 1.2;
    float lace = 0.45 + 0.55 * noise(p * 3.1 + uTime * 0.3);
    float foam = smoothstep(0.5, 0.0, abs(shore - 0.2)) * lace;
    foam += smoothstep(0.35, 0.0, abs(shore - 2.1 - sin(uTime * 0.5) * 0.4)) * lace * 0.45;
    col += (vec3(0.10, 0.14, 0.20) + uFlashColor * flash * 0.3) * foam;

    // Melt into the horizon
    col = mix(col, uSkyHorizon * 0.8, smoothstep(85.0, 190.0, dist) * 0.7);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Round, softly glowing points: stars, bridge beads and city bokeh all use this
const LIGHT_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uTwinkle;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * aSpeed + aPhase));
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LIGHT_FRAGMENT_SHADER = /* glsl */ `
  uniform float uSoftness;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;
    float core = smoothstep(0.42, 0.0, r);
    float bokeh = smoothstep(1.0, 0.55, r) * 0.3;
    float halo = pow(1.0 - r, 2.0) * 0.5;
    float a = mix(core + halo, bokeh + halo * 0.7, uSoftness) * vAlpha;
    gl_FragColor = vec4(vColor * (1.0 + core * 0.8), clamp(a, 0.0, 1.0));
  }
`;

const MOON_VERTEX_SHADER = /* glsl */ `
  uniform float uScale;
  varying vec2 vPos;
  void main() {
    vPos = position.xy * 2.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uScale;
    gl_Position = projectionMatrix * mv;
  }
`;

const MOON_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vPos;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    float r = length(vPos);
    if (r > 1.0) discard;
    float R = 0.11;
    float disc = smoothstep(R, R - 0.022, r);
    vec2 s = vPos / R;
    float maria = smoothstep(0.42, 0.72, noise(s * 1.7 + 4.0) * 0.7 + noise(s * 4.1) * 0.3);
    vec3 surface = mix(vec3(1.0, 0.95, 0.84), vec3(0.66, 0.66, 0.66), maria * 0.7) * mix(0.66, 0.5, smoothstep(0.4, 1.0, r / R));

    float edge = 1.0 - smoothstep(0.3, 1.0, r);
    float glow = (exp(-r * 9.0) * 0.6 + exp(-r * 3.4) * 0.16) * edge;
    vec3 halo = mix(vec3(1.0, 0.93, 0.80), vec3(0.50, 0.66, 1.0), smoothstep(0.1, 0.5, r));
    gl_FragColor = vec4(surface * disc + halo * glow * (1.0 - disc), clamp(disc + glow, 0.0, 1.0));
  }
`;

const RIDGE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIDGE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uMist;
  uniform float uMistHeight;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  varying vec3 vPos;
  void main() {
    float mist = exp(-max(vPos.y, 0.0) / uMistHeight);
    vec3 col = mix(uColor, uMist, mist * 0.55);
    col += uFlashColor * min(uFlashIntensity, 1.0) * 0.006;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mountain skyline: overlapping rounded peaks with finer ridge noise, as a triangle strip */
function createRidge(seed: number, halfWidth: number, base: number, peak: number, valley: number): THREE.BufferGeometry {
  const rand = seeded(seed);
  const peaks = Array.from({ length: 13 }, (_, i) => ({
    x: -halfWidth + ((i + rand() * 0.8) / 12.5) * halfWidth * 2,
    h: base + rand() * (peak - base),
    w: 13 + rand() * 20,
  }));
  const phases = Array.from({ length: 4 }, () => rand() * 20);
  const steps = 320;
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = -halfWidth + (i / steps) * halfWidth * 2;
    let y = 0;
    for (const p of peaks) y = Math.max(y, p.h * Math.exp(-Math.pow((x - p.x) / p.w, 2)));
    y +=
      Math.sin(x * 0.21 + phases[0]) * 0.5 +
      Math.sin(x * 0.47 + phases[1]) * 0.26 +
      Math.sin(x * 1.1 + phases[2]) * 0.12 +
      Math.sin(x * 2.3 + phases[3]) * 0.06;
    // Keep the middle of the bay open for the bridge and the sky
    y *= 1 - valley * Math.exp(-Math.pow(x / 34, 2));
    vertices.push(x, -2, 0, x, Math.max(0.3, y), 0);
    if (i < steps) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  return geometry;
}

interface LightPoint {
  x: number;
  y: number;
  z: number;
  color: string;
  size: number;
  gain?: number;
}

function createLightGeometry(points: LightPoint[], seed: number): THREE.BufferGeometry {
  const rand = seeded(seed);
  const color = new THREE.Color();
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  const phase: number[] = [];
  const speed: number[] = [];
  for (const p of points) {
    pos.push(p.x, p.y, p.z);
    color.set(p.color).multiplyScalar(p.gain ?? 1);
    col.push(color.r, color.g, color.b);
    size.push(p.size);
    phase.push(rand() * Math.PI * 2);
    speed.push(0.7 + rand() * 2.1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  g.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speed, 1));
  return g;
}

/** Main cable height: a parabola between the towers, straight-ish backstays outside them */
function cableY(x: number): number {
  const ax = Math.abs(x);
  if (ax <= BRIDGE_TOWER_X) {
    const t = ax / BRIDGE_TOWER_X;
    return DECK_Y + 0.9 + (TOWER_TOP_Y - DECK_Y - 0.9) * t * t;
  }
  const t = Math.min(1, (ax - BRIDGE_TOWER_X) / 24);
  return DECK_Y + (TOWER_TOP_Y - DECK_Y) * Math.pow(1 - t, 1.55);
}

function buildStars(): LightPoint[] {
  const rand = seeded(77);
  return Array.from({ length: 760 }, () => {
    const theta = rand() * Math.PI * 2;
    const y = 0.07 + rand() * 0.93;
    const flat = Math.sqrt(1 - y * y);
    const mag = rand();
    const tint = rand();
    return {
      x: Math.cos(theta) * flat * 190,
      y: y * 190,
      z: Math.sin(theta) * flat * 190,
      color: tint > 0.8 ? '#FFE6BF' : tint > 0.45 ? '#CFE0FF' : '#F4F7FF',
      size: mag > 0.95 ? 5 + rand() * 1.8 : 1.6 + mag * mag * 2,
      gain: 0.35 + mag * 0.55,
    };
  });
}

function buildBridgeLights(): LightPoint[] {
  const lights: LightPoint[] = [];
  for (let x = -BRIDGE_HALF_SPAN; x <= BRIDGE_HALF_SPAN; x += 1.55) {
    lights.push({ x, y: DECK_Y + 0.22, z: BRIDGE_Z, color: '#FFB35C', size: 3.4, gain: 1.15 });
  }
  for (let x = -BRIDGE_TOWER_X - 23; x <= BRIDGE_TOWER_X + 23; x += 1.05) {
    lights.push({ x, y: cableY(x), z: BRIDGE_Z, color: '#38BDF8', size: 3, gain: 1.1 });
  }
  for (const side of [-1, 1]) {
    for (let y = DECK_Y + 1.4; y < TOWER_TOP_Y; y += 1.5) {
      lights.push({ x: side * BRIDGE_TOWER_X, y, z: BRIDGE_Z + 0.4, color: '#FFD9A0', size: 2.8, gain: 0.8 });
    }
    lights.push({ x: side * BRIDGE_TOWER_X, y: TOWER_TOP_Y + 0.5, z: BRIDGE_Z, color: '#FF4D4F', size: 5, gain: 1.2 });
  }
  return lights;
}

/** Low, dense clusters of defocused lights along the far shore; no building shapes */
function buildCityBokeh(): LightPoint[] {
  const rand = seeded(2024);
  const lights: LightPoint[] = [];
  const clusters = [-96, -78, -62, -47, -34, -23, 25, 37, 49, 64, 80, 97];
  for (const center of clusters) {
    const count = 22 + Math.floor(rand() * 16);
    const rise = 1.6 + rand() * 3.6;
    for (let i = 0; i < count; i++) {
      const spread = (rand() + rand() - 1) * 10;
      const tone = rand();
      lights.push({
        x: center + spread,
        y: 0.5 + Math.pow(rand(), 2.1) * rise * (1 - Math.abs(spread) / 13),
        z: -121 - rand() * 3,
        color: tone < 0.62 ? '#FFB35C' : tone < 0.9 ? '#CFE6FF' : '#38BDF8',
        size: rand() > 0.9 ? 7 + rand() * 4 : 2.2 + rand() * 2.6,
        gain: 0.35 + rand() * 0.5,
      });
    }
  }
  // Coastal road threading the waterline
  for (let x = -115; x <= 115; x += 2.3) {
    lights.push({ x: x + rand(), y: 0.45, z: -119, color: '#FFB35C', size: 2.4, gain: 0.5 + rand() * 0.3 });
  }
  return lights;
}

function createLightMaterial(twinkle: number, softness: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: LIGHT_VERTEX_SHADER,
    fragmentShader: LIGHT_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uTwinkle: { value: twinkle },
      uSoftness: { value: softness },
    },
  });
}

function createCoast(oceanStartZ: number) {
  const flash = {
    uFlashColor: { value: new THREE.Color('#ffd15c') },
    uFlashIntensity: { value: 0 },
  };
  const moonDir = new THREE.Vector3(...MOON_POSITION).normalize();
  const horizon = new THREE.Color('#1A2744');
  const mid = new THREE.Color('#0C1730');

  const sky = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      ...flash,
      uFlashDir: { value: new THREE.Vector3(0, 0.4, -1).normalize() },
      uMoonDir: { value: moonDir },
      uZenith: { value: new THREE.Color('#050814') },
      uMid: { value: mid },
      uHorizon: { value: horizon },
      uCityGlow: { value: new THREE.Color('#2A2438') },
    },
  });

  const ocean = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    uniforms: {
      ...flash,
      uTime: { value: 0 },
      uShoreZ: { value: oceanStartZ },
      uFlashPos: { value: new THREE.Vector3(0, 21, -20) },
      uMoonDir: { value: moonDir },
      uDeep: { value: new THREE.Color('#081426').multiplyScalar(0.55) },
      uSkyHorizon: { value: horizon },
      uSkyMid: { value: mid },
    },
  });

  const moon = new THREE.ShaderMaterial({
    vertexShader: MOON_VERTEX_SHADER,
    fragmentShader: MOON_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: { uScale: { value: 40 } },
  });

  const ridge = (color: string, mist: string, mistHeight: number) =>
    new THREE.ShaderMaterial({
      vertexShader: RIDGE_VERTEX_SHADER,
      fragmentShader: RIDGE_FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      uniforms: {
        ...flash,
        uColor: { value: new THREE.Color(color) },
        uMist: { value: new THREE.Color(mist) },
        uMistHeight: { value: mistHeight },
      },
    });

  return {
    flash,
    sky,
    ocean,
    moon,
    stars: createLightMaterial(0.55, 0),
    bridgeLights: createLightMaterial(0.12, 0),
    cityLights: createLightMaterial(0.28, 0.6),
    // Far to near: paler and hazier with distance
    ridges: [
      { z: -160, geometry: createRidge(11, 190, 15, 27, 0.35), material: ridge('#141F3A', '#232B49', 9) },
      { z: -142, geometry: createRidge(29, 175, 8, 18, 0.55), material: ridge('#0D162B', '#1E2540', 5) },
      { z: -127, geometry: createRidge(53, 160, 3, 10, 0.72), material: ridge('#080E1D', '#1D1E33', 2.4) },
    ],
    starGeometry: createLightGeometry(buildStars(), 1),
    bridgeGeometry: createLightGeometry(buildBridgeLights(), 2),
    cityGeometry: createLightGeometry(buildCityBokeh(), 3),
  };
}

const SuspensionBridge: React.FC = () => {
  const { cables, hangers } = useMemo(() => {
    const curve: THREE.Vector3[] = [];
    for (let x = -BRIDGE_TOWER_X - 24; x <= BRIDGE_TOWER_X + 24; x += 0.5) {
      curve.push(new THREE.Vector3(x, cableY(x), 0));
    }
    const lines: number[] = [];
    for (let x = -BRIDGE_TOWER_X - 22; x <= BRIDGE_TOWER_X + 22; x += 1.05) {
      lines.push(x, DECK_Y, 0, x, cableY(x), 0);
    }
    const hangerGeometry = new THREE.BufferGeometry();
    hangerGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    return {
      cables: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), 160, 0.07, 5),
      hangers: hangerGeometry,
    };
  }, []);

  useEffect(
    () => () => {
      cables.dispose();
      hangers.dispose();
    },
    [cables, hangers],
  );

  const steel = '#1B2740';
  return (
    <group position={[0, 0, BRIDGE_Z]}>
      <mesh position={[0, DECK_Y, 0]}>
        <boxGeometry args={[BRIDGE_HALF_SPAN * 2, 0.32, 1.2]} />
        <meshBasicMaterial color={steel} />
      </mesh>
      <mesh geometry={cables}>
        <meshBasicMaterial color="#2C3D5E" />
      </mesh>
      <lineSegments geometry={hangers}>
        <lineBasicMaterial color="#2C3D5E" transparent opacity={0.5} />
      </lineSegments>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * BRIDGE_TOWER_X, 0, 0]}>
          {[-0.62, 0.62].map((x) => (
            <mesh key={x} position={[x, TOWER_TOP_Y / 2 - 0.5, 0]}>
              <boxGeometry args={[0.28, TOWER_TOP_Y + 1, 0.4]} />
              <meshBasicMaterial color={steel} />
            </mesh>
          ))}
          {[DECK_Y + 2.6, DECK_Y + 6.2, TOWER_TOP_Y - 0.3].map((y) => (
            <mesh key={y} position={[0, y, 0]}>
              <boxGeometry args={[1.4, 0.22, 0.36]} />
              <meshBasicMaterial color={steel} />
            </mesh>
          ))}
        </group>
      ))}
      {[-54, -45, -36, -27, 27, 36, 45, 54].map((x) => (
        <mesh key={x} position={[x, DECK_Y / 2 - 0.4, 0]}>
          <boxGeometry args={[0.35, DECK_Y + 0.8, 0.5]} />
          <meshBasicMaterial color={steel} />
        </mesh>
      ))}
    </group>
  );
};

export interface KoreanNightSeaBackdropProps {
  flashIntensityRef: React.MutableRefObject<number>;
  flashColorRef: React.MutableRefObject<THREE.Color>;
  flashPositionRef: React.MutableRefObject<THREE.Vector3>;
  oceanStartZ?: number;
}

export const KoreanNightSeaBackdrop: React.FC<KoreanNightSeaBackdropProps> = ({
  flashIntensityRef,
  flashColorRef,
  flashPositionRef,
  oceanStartZ = -7.2,
}) => {
  const coast = useMemo(() => createCoast(oceanStartZ), [oceanStartZ]);

  useEffect(
    () => () => {
      for (const m of [coast.sky, coast.ocean, coast.moon, coast.stars, coast.bridgeLights, coast.cityLights]) {
        m.dispose();
      }
      for (const g of [coast.starGeometry, coast.bridgeGeometry, coast.cityGeometry]) g.dispose();
      for (const r of coast.ridges) {
        r.geometry.dispose();
        r.material.dispose();
      }
    },
    [coast],
  );

  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime;
    // Every material shares these two uniform objects
    coast.flash.uFlashIntensity.value = flashIntensityRef.current;
    coast.flash.uFlashColor.value.copy(flashColorRef.current);
    coast.ocean.uniforms.uTime.value = t;
    coast.ocean.uniforms.uFlashPos.value.copy(flashPositionRef.current);
    coast.sky.uniforms.uFlashDir.value.copy(flashPositionRef.current).sub(camera.position).normalize();
    coast.stars.uniforms.uTime.value = t;
    coast.bridgeLights.uniforms.uTime.value = t;
    coast.cityLights.uniforms.uTime.value = t;
  });

  return (
    <group>
      <mesh material={coast.sky} scale={220} renderOrder={-3}>
        <sphereGeometry args={[1, 48, 32]} />
      </mesh>
      <points geometry={coast.starGeometry} material={coast.stars} />

      <mesh position={MOON_POSITION} material={coast.moon} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>

      {coast.ridges.map((r) => (
        <mesh key={r.z} geometry={r.geometry} material={r.material} position={[0, 0, r.z]} />
      ))}

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, oceanStartZ - 89]} material={coast.ocean}>
        <planeGeometry args={[400, 182, 90, 90]} />
      </mesh>

      <SuspensionBridge />
      <points geometry={coast.cityGeometry} material={coast.cityLights} />
      <points geometry={coast.bridgeGeometry} material={coast.bridgeLights} />
    </group>
  );
};
