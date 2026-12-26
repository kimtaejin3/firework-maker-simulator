import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOceanStartZ;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;
    vec4 wp = modelMatrix * vec4(pos, 1.0);

    // Gentle multi-directional coastal night swell
    float w1 = sin(wp.x * 0.14 + uTime * 0.85) * 0.14;
    float w2 = cos(wp.z * 0.22 - uTime * 1.15) * 0.11;
    float w3 = sin((wp.x * 0.31 - wp.z * 0.18) + uTime * 1.65) * 0.05;
    // Calm near shoreline, fuller swell further out
    float shoreFade = smoothstep(uOceanStartZ + 1.0, uOceanStartZ - 18.0, wp.z);
    wp.y += (w1 + w2 + w3) * shoreFade;

    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uOceanStartZ;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  uniform vec3 uMoonDir;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec2 p = vWorldPos.xz;

    // Layered procedural wave normal perturbation
    float n1 = cos(p.x * 0.42 + p.y * 0.18 + uTime * 1.35);
    float n2 = sin(p.x * 0.19 - p.y * 0.56 + uTime * 1.9);
    float n3 = cos(p.x * 1.05 + p.y * 0.88 - uTime * 2.6) * 0.45;
    float n4 = sin(p.x * 1.85 - p.y * 1.42 + uTime * 3.1) * 0.25;

    vec3 normal = normalize(vec3(
      (n1 * 0.11 + n3 * 0.08 + n4 * 0.05),
      1.0,
      (n2 * 0.13 + n3 * 0.09 - n4 * 0.05)
    ));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.4);

    // Deep midnight Korean coastal sea palette (linear RGB matching #030712 -> #0a1228 sky)
    vec3 deepWater = vec3(0.0022, 0.0052, 0.0145);
    vec3 horizonWater = vec3(0.0065, 0.0135, 0.0320);
    vec3 col = mix(deepWater, horizonWater, fresnel * 0.78);

    // Shimmering silver-gold moonlight specular path
    vec3 moonLightDir = normalize(uMoonDir);
    vec3 moonHalf = normalize(moonLightDir + viewDir);
    float moonSpecTight = pow(max(dot(normal, moonHalf), 0.0), 120.0);
    float moonSpecBroad = pow(max(dot(normal, moonHalf), 0.0), 22.0);
    col += vec3(0.84, 0.90, 1.0) * (moonSpecTight * 0.72 + moonSpecBroad * 0.09);

    // Real-time dynamic firework burst reflection shimmering across dark ocean waves
    float flashClamped = min(uFlashIntensity, 1.35);
    if (flashClamped > 0.005) {
      vec3 burstPos = vec3(0.0, 22.0, -24.0);
      vec3 flashDir = normalize(burstPos - vWorldPos);
      vec3 flashHalf = normalize(flashDir + viewDir);
      float flashSpec = pow(max(dot(normal, flashHalf), 0.0), 26.0);
      float flashWide = pow(max(dot(normal, flashHalf), 0.0), 5.5);
      float distAtten = exp(-length(vWorldPos.xz - vec2(0.0, -32.0)) * 0.011);
      col += uFlashColor * flashClamped * (flashSpec * 0.95 + flashWide * 0.18 + fresnel * 0.06) * (0.4 + 0.6 * distAtten);
    }

    // Subtle distant city warm glow reflection near the horizon
    float horizonGlow = smoothstep(-58.0, -128.0, vWorldPos.z);
    float cityWave = 0.5 + 0.5 * sin(p.x * 0.12 + n2 * 1.4);
    col += vec3(0.14, 0.085, 0.042) * horizonGlow * (0.14 + 0.12 * cityWave);

    // Soft foamy surf whisper right at the sandy shoreline
    float shoreDist = abs(vWorldPos.z - uOceanStartZ + sin(p.x * 0.22 + uTime * 0.7) * 0.55);
    float foam = smoothstep(1.35, 0.0, shoreDist) * (0.24 + 0.12 * sin(uTime * 1.4 + p.x * 0.35));
    col += vec3(0.16, 0.23, 0.34) * foam * 0.42;

    // Gentle distance fog blending seamlessly into the midnight navy-indigo horizon
    float fogFactor = smoothstep(65.0, 178.0, length(vWorldPos.xz));
    vec3 nightFog = vec3(0.0036, 0.0068, 0.0225) + uFlashColor * min(uFlashIntensity, 1.0) * 0.006;
    col = mix(col, nightFog, fogFactor * 0.85);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Deep, rich midnight navy-indigo gradient (#030712 zenith -> #0a1228 horizon in linear RGB)
// Restrained flash scatter keeps the sky dark and dramatic so firework bloom pops intensely.
const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  varying vec3 vDir;

  void main() {
    float h = clamp(vDir.y, 0.0, 1.0);
    vec3 zenith = vec3(0.0010, 0.0023, 0.0068);
    vec3 midSky = vec3(0.0020, 0.0042, 0.0135);
    vec3 horizon = vec3(0.0036, 0.0068, 0.0225);

    vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.24, h));
    sky = mix(sky, zenith, smoothstep(0.22, 0.78, h));

    // Subtle localized atmospheric scatter — never washes the midnight sky out to grey/brown
    float clampedFlash = min(uFlashIntensity, 1.0);
    float scatter = exp(-abs(h - 0.24) * 6.5) * 0.65;
    sky += uFlashColor * clampedFlash * 0.014 * scatter;

    gl_FragColor = vec4(sky, 1.0);
  }
`;

// Custom soft circular radial starfield shader with smoothstep falloff + subtle twinkle
const STARFIELD_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    float twinkle = 0.66 + 0.34 * sin(uTime * aSpeed + aPhase);
    vAlpha = twinkle * 0.92;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (0.88 + 0.14 * twinkle), 1.8, 9.5);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STARFIELD_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r = length(uv);
    if (r > 1.0) discard;

    // Soft circular radial falloff (no square GL_POINTS pixels)
    float core = smoothstep(0.50, 0.0, r);
    float halo = smoothstep(1.0, 0.12, r) * 0.42;
    float alpha = (core + halo) * vAlpha;
    vec3 col = vColor * (0.72 + core * 0.58);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

// Photorealistic moon disc with subtle lunar maria shading & soft atmospheric limb
const MOON_DISC_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = normalize(position);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const MOON_DISC_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    // Gentle procedural lunar maria variation
    float m1 = sin(vLocalPos.x * 4.2 + vLocalPos.y * 3.1) * cos(vLocalPos.z * 3.7 - vLocalPos.y * 2.5);
    float m2 = sin(vLocalPos.x * 8.5 - vLocalPos.y * 6.2 + 1.2) * 0.5;
    float maria = smoothstep(-0.35, 0.55, m1 * 0.65 + m2 * 0.35);

    float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float limb = smoothstep(0.0, 0.55, ndotv);

    vec3 brightHighland = vec3(1.05, 0.99, 0.88);
    vec3 softMaria = vec3(0.84, 0.82, 0.78);
    vec3 col = mix(softMaria, brightHighland, maria) * (0.78 + 0.28 * limb);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Camera-facing billboard quad with smooth radial-gradient atmospheric halo (zero disc edge)
const MOON_HALO_VERTEX_SHADER = /* glsl */ `
  uniform float uScale;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mvCenter.xy += position.xy * uScale;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const MOON_HALO_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r >= 1.0) discard;

    // Guaranteed smooth falloff to exact 0.0 before quad boundary
    float edgeFade = smoothstep(1.0, 0.08, r);
    edgeFade = edgeFade * edgeFade;

    float innerCorona = exp(-r * r * 14.0) * 0.52;
    float midGlow = exp(-r * 3.9) * 0.24;
    float outerAura = exp(-r * 1.95) * 0.09;

    vec3 warmCore = vec3(1.0, 0.94, 0.80);
    vec3 coolMoonlight = vec3(0.52, 0.70, 1.0);
    vec3 col =
      warmCore * innerCorona +
      mix(warmCore, coolMoonlight, smoothstep(0.08, 0.62, r)) * (midGlow + outerAura);

    float alpha = clamp((innerCorona + midGlow + outerAura) * edgeFade, 0.0, 1.0);
    gl_FragColor = vec4(col * edgeFade, alpha);
  }
`;

const MOON_POSITION: [number, number, number] = [24, 42, -124];

export interface KoreanNightSeaBackdropProps {
  flashIntensityRef: React.MutableRefObject<number>;
  flashColorRef: React.MutableRefObject<THREE.Color>;
  oceanStartZ?: number;
}

export const KoreanNightSeaBackdrop: React.FC<KoreanNightSeaBackdropProps> = ({
  flashIntensityRef,
  flashColorRef,
  oceanStartZ = -7.2,
}) => {
  const windowLightMeshRef = useRef<THREE.InstancedMesh>(null);
  const bridgeLightMeshRef = useRef<THREE.InstancedMesh>(null);

  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uFlashColor: { value: new THREE.Color('#ffd15c') },
          uFlashIntensity: { value: 0 },
        },
      }),
    [],
  );

  const oceanMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERTEX_SHADER,
        fragmentShader: OCEAN_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uOceanStartZ: { value: oceanStartZ },
          uFlashColor: { value: new THREE.Color('#ffd15c') },
          uFlashIntensity: { value: 0 },
          uMoonDir: {
            value: new THREE.Vector3(
              MOON_POSITION[0],
              MOON_POSITION[1],
              MOON_POSITION[2],
            ).normalize(),
          },
        },
      }),
    [oceanStartZ],
  );

  const starMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STARFIELD_VERTEX_SHADER,
        fragmentShader: STARFIELD_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: {
            value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
          },
        },
      }),
    [],
  );

  const moonDiscMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MOON_DISC_VERTEX_SHADER,
        fragmentShader: MOON_DISC_FRAGMENT_SHADER,
        toneMapped: false,
      }),
    [],
  );

  const moonHaloMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MOON_HALO_VERTEX_SHADER,
        fragmentShader: MOON_HALO_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uScale: { value: 26.0 },
        },
      }),
    [],
  );

  // Soft circular starry night dome with varied magnitudes & twinkle phases
  const starGeo = useMemo(() => {
    const count = 720;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.05 + Math.random() * 0.95);
      const r = 165;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const tint = Math.random();
      if (tint > 0.78) {
        colors[i * 3] = 1.0;
        colors[i * 3 + 1] = 0.91;
        colors[i * 3 + 2] = 0.74;
      } else if (tint > 0.48) {
        colors[i * 3] = 0.74;
        colors[i * 3 + 1] = 0.86;
        colors[i * 3 + 2] = 1.0;
      } else {
        colors[i * 3] = 0.94;
        colors[i * 3 + 1] = 0.96;
        colors[i * 3 + 2] = 1.0;
      }

      // Realistic magnitude distribution: mostly delicate pinpoints, a few brighter hero stars
      const mag = Math.random();
      sizes[i] = mag > 0.93 ? 4.4 + Math.random() * 2.1 : 1.9 + Math.pow(mag, 2.0) * 2.4;
      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 0.85 + Math.random() * 1.9;
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    return g;
  }, []);

  // Distant Korean coastal city silhouette buildings (like Busan Haeundae / Marine City)
  const skylineData = useMemo(() => {
    const buildings: { x: number; z: number; w: number; h: number; d: number }[] = [];
    const windows: { x: number; y: number; z: number; warm: boolean; phase: number }[] = [];

    // Left & right coastal clusters visible in both portrait & desktop while keeping center bay open
    for (let i = 0; i < 46; i++) {
      const side = i < 23 ? -1 : 1;
      const idx = i < 23 ? i : i - 23;
      const baseX = side * (18.5 + idx * 4.4 + ((i * 19) % 5) * 0.55);
      const z = -128 - ((i * 13) % 18);
      const w = 2.6 + ((i * 7) % 4) * 0.85;
      // Gently rise from waterfront inner towers to tall Haeundae high-rises
      const edgeScale = idx < 2 ? 0.62 + idx * 0.18 : 1.0;
      const h = (5.0 + Math.pow(((i * 17) % 11) / 10, 1.35) * 18.0) * edgeScale;
      const d = 3.2;
      buildings.push({ x: baseX, z, w, h, d });

      const rows = Math.min(8, Math.floor(h / 2.2));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < 2; c++) {
          if (((i * 31 + r * 13 + c * 7) % 5) === 0) continue;
          windows.push({
            x: baseX + (c === 0 ? -w * 0.22 : w * 0.22),
            y: 1.8 + r * 2.1,
            z: z + d * 0.52,
            warm: (i + r + c) % 3 !== 0,
            phase: (i * 1.7 + r * 0.9) % 6.28,
          });
        }
      }
    }

    // Coastal suspension bridge lights (Gwangan-daegyo silhouette spanning the bay)
    const bridgeLights: { x: number; y: number; z: number; isTower: boolean }[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48; // 0..1 across x in [-56, 56]
      const x = -56 + t * 112;
      const z = -114;
      // Road deck
      bridgeLights.push({ x, y: 2.35, z, isTower: false });

      // Twin suspension catenary cables peaking at x = -18 and x = 18
      const dLeft = Math.abs(x + 18);
      const dRight = Math.abs(x - 18);
      let cableY = 2.5;
      if (x >= -18 && x <= 18) {
        const u = x / 18;
        cableY = 3.2 + u * u * 7.2;
      } else {
        const d = Math.min(dLeft, dRight);
        cableY = Math.max(2.6, 10.4 - d * 0.25);
      }
      if (i % 2 === 0) {
        bridgeLights.push({ x, y: cableY, z, isTower: false });
      }
    }
    // Bridge towers
    for (const tx of [-18, 18]) {
      for (let ty = 3.0; ty <= 11.2; ty += 1.35) {
        bridgeLights.push({ x: tx, y: ty, z: -114, isTower: true });
      }
    }

    return { buildings, windows, bridgeLights };
  }, []);

  // Populate static instanced transforms for window lights & bridge lights
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    if (windowLightMeshRef.current) {
      skylineData.windows.forEach((w, idx) => {
        dummy.position.set(w.x, w.y, w.z);
        dummy.scale.set(0.55, 0.36, 0.1);
        dummy.updateMatrix();
        windowLightMeshRef.current!.setMatrixAt(idx, dummy.matrix);
        col.set(w.warm ? '#ffcf86' : '#cbe4ff');
        windowLightMeshRef.current!.setColorAt(idx, col);
      });
      windowLightMeshRef.current.instanceMatrix.needsUpdate = true;
      if (windowLightMeshRef.current.instanceColor) {
        windowLightMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    if (bridgeLightMeshRef.current) {
      skylineData.bridgeLights.forEach((b, idx) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.scale.set(b.isTower ? 0.42 : 0.32, b.isTower ? 0.55 : 0.24, 0.24);
        dummy.updateMatrix();
        bridgeLightMeshRef.current!.setMatrixAt(idx, dummy.matrix);
        col.set(b.isTower ? '#ffd588' : '#9ed4ff');
        bridgeLightMeshRef.current!.setColorAt(idx, col);
      });
      bridgeLightMeshRef.current.instanceMatrix.needsUpdate = true;
      if (bridgeLightMeshRef.current.instanceColor) {
        bridgeLightMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [skylineData]);

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
      oceanMaterial.dispose();
      starMaterial.dispose();
      moonDiscMaterial.dispose();
      moonHaloMaterial.dispose();
      starGeo.dispose();
    };
  }, [skyMaterial, oceanMaterial, starMaterial, moonDiscMaterial, moonHaloMaterial, starGeo]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    oceanMaterial.uniforms.uTime.value = t;
    oceanMaterial.uniforms.uFlashIntensity.value = flashIntensityRef.current;
    oceanMaterial.uniforms.uFlashColor.value.copy(flashColorRef.current);

    skyMaterial.uniforms.uFlashIntensity.value = flashIntensityRef.current;
    skyMaterial.uniforms.uFlashColor.value.copy(flashColorRef.current);

    starMaterial.uniforms.uTime.value = t;
  });

  return (
    <group>
      {/* Deep Midnight Navy-Indigo Night Sky Dome */}
      <mesh material={skyMaterial} scale={[220, 220, 220]}>
        <sphereGeometry args={[1, 32, 24]} />
      </mesh>

      {/* Soft Circular Twinkling Starfield */}
      <points geometry={starGeo} material={starMaterial} />

      {/* Photorealistic Luminous Moon + Smooth Radial-Gradient Atmospheric Halo */}
      <group position={MOON_POSITION}>
        <mesh material={moonDiscMaterial}>
          <sphereGeometry args={[2.75, 32, 32]} />
        </mesh>
        <mesh material={moonHaloMaterial} renderOrder={0} frustumCulled={false}>
          <planeGeometry args={[1, 1]} />
        </mesh>
      </group>

      {/* Animated Custom-GLSL Korean Night Sea */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.08, oceanStartZ - 88]}
        material={oceanMaterial}
      >
        <planeGeometry args={[360, 180, 72, 72]} />
      </mesh>

      {/* Distant Korean Coastal Skyline Silhouettes */}
      <group>
        {skylineData.buildings.map((b, idx) => (
          <mesh key={idx} position={[b.x, b.h / 2 - 0.5, b.z]}>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshBasicMaterial color="#050914" />
          </mesh>
        ))}

        {/* Twinkling city window lights */}
        <instancedMesh
          ref={windowLightMeshRef}
          args={[undefined, undefined, skylineData.windows.length]}
        >
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial toneMapped={false} transparent opacity={0.82} />
        </instancedMesh>

        {/* Distant Coastal Bridge Lights */}
        <instancedMesh
          ref={bridgeLightMeshRef}
          args={[undefined, undefined, skylineData.bridgeLights.length]}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial toneMapped={false} transparent opacity={0.78} />
        </instancedMesh>
      </group>
    </group>
  );
};
