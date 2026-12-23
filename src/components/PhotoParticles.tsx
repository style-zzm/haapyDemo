import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { createIceGlowTexture } from '../lib/threeTextures';
import type { ParticleImageData } from '../lib/imagePixels';
import {
  CONSTELLATIONS,
  DEFAULT_CONSTELLATION_ID,
  RANDOM_CHAIN_ID,
  layoutConstellation,
} from '../lib/constellations';

export type PhotoPalette = 'original' | 'ice';

type PhotoParticlesProps = {
  data: ParticleImageData;
  open: boolean;
  palette: PhotoPalette;
  /** Zodiac figure to overlay, or 'random' for the snake chain. */
  constellationId: string;
};

// World-space anchor of the tree-top gift: particles take off from here.
const GIFT_WORLD_Y = 15.7;
const SNOW_COUNT = 240;

const vertexShader = `
  uniform float uTime;
  uniform float uProgress;
  uniform float uPixelRatio;
  uniform vec2 uPointer;
  uniform float uPointerStrength;
  uniform vec2 uClickPos;
  uniform float uClickTime;
  uniform float uSweepFront;
  uniform float uAspect;
  uniform float uChainStart;
  uniform float uChainMode;
  attribute vec3 aStart;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aRandom;
  attribute float aChain;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  varying float vRipple;

  float easeOutCubic(float t) { return 1.0 - pow(1.0 - t, 3.0); }
  // Keep the 2.2 here in sync with CHAIN_DURATION in the component.
  float easeOutElastic(float x) {
    if (x <= 0.0) return 0.0;
    if (x >= 1.0) return 1.0;
    const float c4 = 2.094884;
    return pow(2.0, -10.0 * x) * sin((x * 10.0 - 0.75) * c4) + 1.0;
  }

  void main() {
    // Scan-line reveal: the photo "prints" from the top row down, with a
    // little per-crystal jitter so the wavefront stays organic.
    float scan = (0.5 - position.y) * 0.62;
    float t = clamp(uProgress * 1.85 - scan - aRandom * 0.14, 0.0, 1.0);
    t = easeOutCubic(t);
    vec3 transformed = mix(aStart, position, t);

    // Helical flight: crystals corkscrew around their own gift→photo path.
    float transit = sin(t * 3.1415926);
    vec3 dir = position - aStart;
    float dirLen = max(length(dir), 0.0001);
    dir /= dirLen;
    vec3 side = normalize(cross(dir, vec3(0.0, 1.0, 0.0)) + vec3(0.0013));
    vec3 up = cross(dir, side);
    float angle = t * 9.4248 + aRandom * 6.2832;
    float radius = transit * (0.05 + aRandom * 0.24);
    transformed += (side * cos(angle) + up * sin(angle)) * radius;

    // Residual shimmer while in flight.
    transformed.x += sin(aRandom * 18.0 + uTime * 1.3) * transit * 0.02;
    transformed.y += cos(aRandom * 14.0 + uTime * 1.1) * transit * 0.018;

    // Pointer repulsion: crystals part like snow under a fingertip, then
    // settle back on their own (displacement is stateless per frame).
    float engage = uPointerStrength * t;
    vec2 toPointer = transformed.xy - uPointer;
    float pointerDist = length(toPointer);
    // Local photo height is 1; a tight Gaussian keeps displacement near
    // the cursor instead of pushing a large region of the image.
    float push = exp(-pointerDist * pointerDist * 120.0) * engage;
    transformed.xy += (toPointer / max(pointerDist, 0.0001)) * push * 0.12;
    transformed.z += push * 0.08;

    // Click ripple: an expanding ring that lifts crystals as it passes.
    float age = uTime - uClickTime;
    float waveR = age * 2.6;
    float waveDist = distance(transformed.xy, uClickPos);
    float ring = exp(-pow((waveDist - waveR) * 1.7, 2.0)) * exp(-max(age, 0.0) * 1.6);
    transformed.z += ring * 0.55 * t;
    transformed.xy += ((transformed.xy - uClickPos) / max(waveDist, 0.0001)) * ring * 0.22 * t;

    // Random-chain mode (uChainMode=0): sparkle stars hide among ordinary
    // crystals until the snaking chain reaches them, then pop with a flare.
    // Zodiac mode (uChainMode=1): photo stars stay lit and twinkle from the
    // start, forming the night-sky backdrop under the constellation figure.
    float isStar = step(0.0, aChain);
    float chainLive = step(0.0, uChainStart);
    float starAge = uTime - (uChainStart + aChain * 2.2);
    float chainLit = chainLive * step(0.0, starAge);
    float lit = mix(chainLit, isStar, uChainMode);
    float twinkle = pow(0.5 + 0.5 * sin(uTime * (2.5 + aRandom * 5.0) + aRandom * 43.0), 3.0);
    float popT = clamp(starAge / 0.55, 0.0, 1.0);
    float elastic = mix(0.6 + 0.4 * easeOutElastic(popT), 1.0, uChainMode);
    float flash = exp(-max(starAge, 0.0) * 4.5) * chainLit * (1.0 - uChainMode);
    vStar = lit * clamp(0.35 + flash * 0.75 + twinkle * 0.35, 0.0, 1.4);

    // Water-ripple sweep: once the photo has settled, a wave front rolls
    // diagonally from the top-right corner to the bottom-left one. Crystals
    // heave as the packet passes, then the surface calms again.
    vRipple = 0.0;
    if (uSweepFront > -5.0) {
      // 0 at the top-right corner → 1 at the bottom-left corner.
      float diag = ((0.5 - position.x / uAspect) + (0.5 - position.y)) * 0.5;
      float rel = uSweepFront - diag;
      float wave = exp(-rel * rel * 34.0) * sin(rel * 30.0);
      vec2 sloshDir = normalize(vec2(-uAspect, -1.0));
      transformed.z += wave * 0.12 * t;
      transformed.xy += sloshDir * wave * 0.03 * t;
      vRipple = wave * t;
    }

    vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float starBoost = mix(1.0, (2.0 + twinkle * 1.2) * elastic * (1.0 + flash * 1.1), lit);
    gl_PointSize = clamp((130.0 * aSize * starBoost * uPixelRatio) / -mvPosition.z, 1.0, 7.0 * uPixelRatio);

    vColor = aColor;
    vAlpha = 0.7 + t * 0.3;
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform float uHolo;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vStar;
  varying float vRipple;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float radius = length(p);
    if (radius > 0.5) discard;
    float disc = smoothstep(0.5, 0.24, radius);

    // Four-point flare for the star crystals.
    float spike = max(0.0, 1.0 - min(abs(p.x), abs(p.y)) * 11.0) * max(0.0, 1.0 - radius * 1.7);
    float alpha = max(disc, spike * vStar * 0.85);

    float shimmer = 0.96 + 0.04 * sin(uTime * 1.6 + gl_FragCoord.x * 0.37 + gl_FragCoord.y * 0.21);

    // Hologram mode: fine scanlines plus a slow rolling brightness band.
    float scanline = mix(1.0, 0.86 + 0.14 * sin(gl_FragCoord.y * 1.9 - uTime * 9.0), uHolo);
    float bandPos = mod(gl_FragCoord.y * 0.016 + uTime * 0.22, 1.6);
    float band = mix(0.0, exp(-pow(bandPos - 0.8, 2.0) * 22.0) * 0.4, uHolo);

    // Icy glint along the ripple crest.
    vec3 color = vColor * shimmer * scanline + band;
    color += vec3(0.5, 0.78, 1.0) * max(vRipple, 0.0) * 0.16;
    color = mix(color, vec3(0.93, 0.99, 1.0), vStar * 0.55);
    gl_FragColor = vec4(color, alpha * vAlpha * 0.96);
  }
`;

const coneVertexShader = `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDirW = cameraPosition - worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const coneFragmentShader = `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewDirW;
  void main() {
    // Fake volumetric beam: brightest through the middle, soft at silhouettes.
    float facing = abs(dot(normalize(vNormalW), normalize(vViewDirW)));
    float edgeSoft = pow(facing, 1.8);
    float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
    float flicker = 0.88 + 0.12 * sin(uTime * 2.3 + vUv.y * 5.0);
    float a = edgeSoft * ends * flicker * uIntensity * mix(1.0, 0.4, vUv.y);
    gl_FragColor = vec4(vec3(0.62, 0.85, 1.0), a);
  }
`;

// Constellation wake: line segments along the chain path glow as the
// ignition front passes. Random chains fade away like a comet tail;
// zodiac figures settle to a faint persisted sketch (uPersist).
const lineVertexShader = `
  uniform float uTime;
  uniform float uChainStart;
  uniform float uPersist;
  attribute float aChainKey;
  varying float vA;
  void main() {
    float progress = (uTime - uChainStart) / 2.2;
    float rel = progress - aChainKey;
    float lit = smoothstep(0.0, 0.05, rel);
    float fade = exp(-max(rel, 0.0) * 2.6);
    vA = lit * max(fade * 0.42, uPersist * 0.16) * step(0.0, uChainStart);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const lineFragmentShader = `
  varying float vA;
  void main() {
    gl_FragColor = vec4(vec3(0.62, 0.85, 1.0), vA);
  }
`;

// Zodiac figure nodes: bright anchor stars that pop in elastically as the
// ignition chain reaches them, then keep a steady four-point sparkle.
const nodeVertexShader = `
  uniform float uTime;
  uniform float uChainStart;
  uniform float uPixelRatio;
  attribute float aKey;
  attribute float aSeed;
  varying float vA;
  // Keep the 2.2 here in sync with CHAIN_DURATION in the component.
  float easeOutElastic(float x) {
    if (x <= 0.0) return 0.0;
    if (x >= 1.0) return 1.0;
    const float c4 = 2.094884;
    return pow(2.0, -10.0 * x) * sin((x * 10.0 - 0.75) * c4) + 1.0;
  }
  void main() {
    float age = uTime - (uChainStart + aKey * 2.2);
    float lit = step(0.0, uChainStart) * step(0.0, age);
    float popT = clamp(age / 0.55, 0.0, 1.0);
    float elastic = 0.6 + 0.4 * easeOutElastic(popT);
    float flash = exp(-max(age, 0.0) * 4.5) * lit;
    float twinkle = pow(0.5 + 0.5 * sin(uTime * (2.0 + aSeed * 3.0) + aSeed * 43.0), 3.0);
    vA = lit * clamp(0.55 + flash * 0.8 + twinkle * 0.25, 0.0, 1.3);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float size = (1.35 + aSeed * 0.7) * elastic * (1.0 + flash * 1.2);
    gl_PointSize = clamp((185.0 * size * uPixelRatio) / -mvPosition.z, 1.0, 12.0 * uPixelRatio);
  }
`;

const nodeFragmentShader = `
  varying float vA;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float radius = length(p);
    if (radius > 0.5) discard;
    float core = smoothstep(0.5, 0.04, radius);
    float spike = max(0.0, 1.0 - min(abs(p.x), abs(p.y)) * 9.0) * max(0.0, 1.0 - radius * 1.6);
    float alpha = max(core, spike * 0.85);
    gl_FragColor = vec4(vec3(0.8, 0.93, 1.0), alpha * vA);
  }
`;

export const PhotoParticles = ({ data, open, palette, constellationId }: PhotoParticlesProps) => {
  const groupRef = useRef<THREE.Group>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const geometryRef = useRef<THREE.BufferGeometry>(null);
  const colorAttrRef = useRef<THREE.BufferAttribute>(null);
  const snowRef = useRef<THREE.Points>(null);
  const snowMatRef = useRef<THREE.PointsMaterial>(null);
  const coneMatRef = useRef<THREE.ShaderMaterial>(null);
  const sparkRef = useRef<THREE.Points>(null);
  const lineMatRef = useRef<THREE.ShaderMaterial>(null);
  const nodeMatRef = useRef<THREE.ShaderMaterial>(null);
  const hoverRef = useRef(false);
  const size = useThree(state => state.size);
  const dpr = useThree(state => state.viewport.dpr);
  const clock = useThree(state => state.clock);
  const glowTexture = useMemo(createIceGlowTexture, []);

  // Local plane placement, keeping the source aspect ratio.
  const layout = useMemo(() => {
    const distance = 56;
    const visibleHeight = 2 * Math.tan(THREE.MathUtils.degToRad(42 / 2)) * distance;
    const visibleWidth = visibleHeight * (size.width / Math.max(1, size.height));
    const maxWidth = Math.min(25, visibleWidth * 0.58);
    let height = Math.min(15.8, visibleHeight * 0.38);
    if (height * data.aspect > maxWidth) height = maxWidth / data.aspect;
    return { height, y: 0.8 };
  }, [data.aspect, size.width, size.height]);

  const scale = Math.max(1, layout.height);

  // Gift anchor expressed in this group's local (scaled) coordinates.
  const giftLocal = useMemo(() => ({
    y: (GIFT_WORLD_Y - (layout.y + 1.4)) / scale,
    z: -8 / scale,
  }), [layout.y, scale]);

  // Take-off points sit exactly on the gift regardless of the photo's scale.
  const starts = useMemo(() => {
    const values = new Float32Array(data.count * 3);
    for (let i = 0; i < data.count; i++) {
      const i3 = i * 3;
      values[i3] = (Math.random() - 0.5) * (1.7 / scale);
      values[i3 + 1] = giftLocal.y + (Math.random() - 0.5) * (1.2 / scale);
      values[i3 + 2] = giftLocal.z + (Math.random() - 0.5) * (0.6 / scale);
    }
    return values;
  }, [data, giftLocal, scale]);

  const randoms = useMemo(() => {
    const values = new Float32Array(data.count);
    for (let i = 0; i < data.count; i++) values[i] = Math.random();
    return values;
  }, [data]);

  // Mutable color buffer so palette switches upload in place instead of
  // recreating geometry attributes (and leaking the previous GPU buffer).
  const paletteColors = useMemo(() => data.colors.slice(), [data]);

  useEffect(() => {
    const src = palette === 'ice' ? data.colorsIce : data.colors;
    paletteColors.set(src);
    if (colorAttrRef.current) colorAttrRef.current.needsUpdate = true;
  }, [palette, data, paletteColors]);

  // Memoized uniforms: recreating this object on every render would reset
  // uProgress and snap the flight animation back to its start.
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uPixelRatio: { value: dpr },
      uPointer: { value: new THREE.Vector2(99, 99) },
      uPointerStrength: { value: 0 },
      uClickPos: { value: new THREE.Vector2(99, 99) },
      uClickTime: { value: -1000 },
      uHolo: { value: 0 },
      uSweepFront: { value: -10 },
      uAspect: { value: data.aspect },
      uChainStart: { value: -1000 },
      uChainMode: { value: 0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    uniforms.uPixelRatio.value = dpr;
  }, [dpr, uniforms]);

  // Hologram mode: ice palette glows with additive blending.
  useEffect(() => {
    const material = materialRef.current;
    if (!material) return;
    material.blending = palette === 'ice' ? THREE.AdditiveBlending : THREE.NormalBlending;
    material.needsUpdate = true;
  }, [palette]);

  // Free GPU buffers deterministically when a new upload replaces this one.
  useEffect(() => () => {
    geometryRef.current?.dispose();
    materialRef.current?.dispose();
    lineMatRef.current?.dispose();
    nodeMatRef.current?.dispose();
  }, []);

  // Projector beam from the gift down to the photo, in local coordinates.
  const coneTransform = useMemo(() => {
    const from = new THREE.Vector3(0, giftLocal.y, giftLocal.z);
    const to = new THREE.Vector3(0, 0.34, 0);
    const dir = to.clone().sub(from);
    const length = dir.length();
    const quaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize(),
    );
    return {
      position: from.clone().add(to).multiplyScalar(0.5),
      quaternion,
      length,
    };
  }, [giftLocal]);

  // Orbiting snow dust around the photo.
  const snow = useMemo(() => {
    const positions = new Float32Array(SNOW_COUNT * 3);
    const seeds = new Float32Array(SNOW_COUNT * 5);
    const spread = data.aspect * 0.5 + 0.55;
    for (let i = 0; i < SNOW_COUNT; i++) {
      seeds[i * 5] = Math.random() * Math.PI * 2;
      seeds[i * 5 + 1] = 0.12 + Math.random() * 0.26;
      seeds[i * 5 + 2] = spread * (0.55 + Math.random() * 0.5);
      seeds[i * 5 + 3] = 0.62 + Math.random() * 0.5;
      seeds[i * 5 + 4] = -0.3 + Math.random() * 0.62;
    }
    return { positions, seeds };
  }, [data.aspect]);

  // Water-ripple sweep: fires once after the photo finishes forming,
  // re-arms whenever the photo collapses, so every reveal gets one.
  const sweepRef = useRef({ armed: false, start: -1 });

  // --- Constellation chain -------------------------------------------------
  // Stars ignite along a nearest-neighbour "snake" path, re-rolled on every
  // upload. aChain encodes each star's ignition order; -1 marks non-stars.
  const chain = useMemo(() => {
    const starIdx: number[] = [];
    for (let i = 0; i < data.count; i++) if (randoms[i] > 0.965) starIdx.push(i);
    const total = starIdx.length;
    const chainKey = new Float32Array(data.count).fill(-1);
    const orderIdx: number[] = [];
    if (total > 0) {
      const pos = data.positions;
      const visited = new Uint8Array(total);
      let cur = Math.floor(Math.random() * total);
      for (let o = 0; o < total; o++) {
        orderIdx.push(starIdx[cur]);
        visited[cur] = 1;
        const cx = pos[starIdx[cur] * 3];
        const cy = pos[starIdx[cur] * 3 + 1];
        let best = -1;
        let bestD = Infinity;
        for (let j = 0; j < total; j++) {
          if (visited[j]) continue;
          const dx = pos[starIdx[j] * 3] - cx;
          const dy = pos[starIdx[j] * 3 + 1] - cy;
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = j; }
        }
        if (best < 0) break;
        cur = best;
      }
      const denom = Math.max(1, orderIdx.length - 1);
      orderIdx.forEach((star, o) => { chainKey[star] = o / denom; });
    }

    // Constellation wake lines: connect every few stars along the chain.
    const HUB_EVERY = 5;
    const hubs = orderIdx.filter((_, o) => o % HUB_EVERY === 0);
    const linePos: number[] = [];
    const lineKey: number[] = [];
    for (let h = 0; h + 1 < hubs.length; h++) {
      const a = hubs[h];
      const b = hubs[h + 1];
      linePos.push(data.positions[a * 3], data.positions[a * 3 + 1], data.positions[a * 3 + 2]);
      linePos.push(data.positions[b * 3], data.positions[b * 3 + 1], data.positions[b * 3 + 2]);
      lineKey.push(chainKey[a], chainKey[b]);
    }

    // Spark events: a few ignitions pop micro-sparks; the last one is a finale.
    // Ignition time matches the shader: chainStart + chainKey * 2.2s.
    const denom = Math.max(1, orderIdx.length - 1);
    const sparkEvents = orderIdx
      .map((star, o) => ({
        x: data.positions[star * 3],
        y: data.positions[star * 3 + 1],
        z: data.positions[star * 3 + 2],
        t: (o / denom) * 2.2,
        o,
      }))
      .filter(ev => ev.o % 5 === 0)
      .map(ev => ({ ...ev, big: ev.o === orderIdx.length - 1 }));

    return {
      chainKey,
      linePositions: new Float32Array(linePos),
      lineKeys: new Float32Array(lineKey),
      sparkEvents,
      total: orderIdx.length,
    };
  }, [data, randoms]);

  // --- Zodiac overlay -------------------------------------------------------
  // A real constellation figure fitted to the photo plane, or null for the
  // random snake chain. The chain clock drives both modes; in zodiac mode the
  // figure's nodes/lines form their own ignition sequence on top of the photo.
  const zodiac = useMemo(() => {
    if (constellationId === RANDOM_CHAIN_ID) return null;
    const def =
      CONSTELLATIONS.find(c => c.id === constellationId) ??
      CONSTELLATIONS.find(c => c.id === DEFAULT_CONSTELLATION_ID)!;
    const layout = layoutConstellation(def, data.aspect);
    const denom = Math.max(1, def.order.length - 1);
    // Every node throws micro-sparks when it ignites; the last one is a finale.
    const sparkEvents = def.order
      .map((nodeIndex, o) => ({
        x: layout.nodePositions[nodeIndex * 3],
        y: layout.nodePositions[nodeIndex * 3 + 1],
        z: layout.nodePositions[nodeIndex * 3 + 2] + 0.02,
        t: (o / denom) * 2.2,
        o,
      }))
      .map(ev => ({ ...ev, big: ev.o === def.order.length - 1 }));
    return { ...layout, sparkEvents };
  }, [constellationId, data.aspect]);

  // Switching figures re-runs the ignition chain over whatever is on screen.
  useEffect(() => {
    uniforms.uChainMode.value = zodiac ? 1 : 0;
    if (postRef.current.formedAt >= 0) {
      const now = clock.getElapsedTime();
      postRef.current.formedAt = now;
      postRef.current.pending = 0;
      uniforms.uChainStart.value = now;
      sweepRef.current.armed = false;
    }
  }, [constellationId, zodiac, uniforms, clock]);

  // Micro-spark pool: tiny ice sparks thrown off by ignitions.
  const SPARK_POOL = 160;  const sparks = useMemo(() => {
    const positions = new Float32Array(SPARK_POOL * 3);
    const velocities = new Float32Array(SPARK_POOL * 3);
    const colors = new Float32Array(SPARK_POOL * 3);
    const life = new Float32Array(SPARK_POOL);
    for (let i = 0; i < SPARK_POOL; i++) positions[i * 3 + 1] = -999;
    return { positions, velocities, colors, life, cursor: 0 };
  }, []);

  const postRef = useRef({ formedAt: -1, pending: 0 });

  useFrame((state, delta) => {
    const material = materialRef.current;
    if (!material) return;
    const dt = Math.min(delta, 0.08);
    const time = state.clock.elapsedTime;
    material.uniforms.uTime.value = time;
    material.uniforms.uProgress.value = THREE.MathUtils.damp(
      material.uniforms.uProgress.value,
      open ? 1 : 0,
      4.2,
      dt,
    );
    material.uniforms.uHolo.value = THREE.MathUtils.damp(
      material.uniforms.uHolo.value,
      palette === 'ice' ? 1 : 0,
      4,
      dt,
    );
    material.uniforms.uPointerStrength.value = THREE.MathUtils.damp(
      material.uniforms.uPointerStrength.value,
      open && hoverRef.current ? 1 : 0,
      7,
      dt,
    );
    const progress = material.uniforms.uProgress.value;
    if (groupRef.current) {
      groupRef.current.visible = open || progress > 0.015;
      // Gentle float once the photo has settled.
      groupRef.current.position.y = layout.y + Math.sin(time * 0.7) * 0.16 * progress;
    }

    // Post-formation sequence: constellation chain (2.2s) → water ripple.
    const post = postRef.current;
    if (open && post.formedAt < 0 && progress > 0.985) {
      post.formedAt = time;
      post.pending = 0;
      material.uniforms.uChainStart.value = time;
    }
    if (!open && progress < 0.1) {
      post.formedAt = -1;
      post.pending = 0;
      material.uniforms.uChainStart.value = -1000;
      sweepRef.current.armed = false;
    }
    if (post.formedAt >= 0) {
      const elapsed = time - post.formedAt;
      // Fire micro-sparks for ignitions that just happened.
      const events = zodiac ? zodiac.sparkEvents : chain.sparkEvents;
      while (post.pending < events.length && elapsed >= events[post.pending].t) {
        const ev = events[post.pending];
        emitSparks(ev.x, ev.y, ev.z, ev.big);
        post.pending++;
      }
      updateSparks(dt);
      // Arm the water ripple only after the chain has finished.
      if (!sweepRef.current.armed && elapsed > 2.2 + 0.25) {
        sweepRef.current.armed = true;
        sweepRef.current.start = time;
      }
    }
    if (sweepRef.current.armed) {
      // Ease-out so the wave decelerates as it crosses the photo.
      const sweepT = THREE.MathUtils.clamp((time - sweepRef.current.start) / 1.9, 0, 1);
      const eased = 1 - Math.pow(1 - sweepT, 2);
      // Start just before the corner, end fully past the opposite one so the
      // packet exits the photo and the surface settles flat.
      material.uniforms.uSweepFront.value = eased * 1.55 - 0.1;
    } else {
      material.uniforms.uSweepFront.value = -10;
    }

    // Orbiting snow dust.
    if (snowRef.current && progress > 0.02) {
      const pos = snow.positions;
      for (let i = 0; i < SNOW_COUNT; i++) {
        const phase = snow.seeds[i * 5];
        const speed = snow.seeds[i * 5 + 1];
        const rx = snow.seeds[i * 5 + 2];
        const ry = snow.seeds[i * 5 + 3];
        const zBase = snow.seeds[i * 5 + 4];
        const a = phase + time * speed;
        pos[i * 3] = Math.cos(a) * rx;
        pos[i * 3 + 1] = Math.sin(a) * ry * 0.5 + Math.sin(time * 0.6 + phase * 3.1) * 0.05;
        pos[i * 3 + 2] = zBase + Math.sin(a * 1.7) * 0.06;
      }
      (snowRef.current.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      if (snowMatRef.current) snowMatRef.current.opacity = 0.55 * progress;
    }

    // Projector beam breathes with the photo.
    if (coneMatRef.current) {
      coneMatRef.current.uniforms.uTime.value = time;
      coneMatRef.current.uniforms.uIntensity.value = 0.16 * progress;
    }
    // Constellation wake lines and figure nodes share the chain clock.
    if (lineMatRef.current) {
      lineMatRef.current.uniforms.uTime.value = time;
      lineMatRef.current.uniforms.uChainStart.value = material.uniforms.uChainStart.value;
    }
    if (nodeMatRef.current) {
      nodeMatRef.current.uniforms.uTime.value = time;
      nodeMatRef.current.uniforms.uChainStart.value = material.uniforms.uChainStart.value;
      nodeMatRef.current.uniforms.uPixelRatio.value = material.uniforms.uPixelRatio.value;
    }
  });

  const emitSparks = (x: number, y: number, z: number, big: boolean) => {
    const count = big ? 7 : 3;
    for (let n = 0; n < count; n++) {
      const i = sparks.cursor;
      sparks.cursor = (sparks.cursor + 1) % SPARK_POOL;
      const i3 = i * 3;
      sparks.positions[i3] = x;
      sparks.positions[i3 + 1] = y;
      sparks.positions[i3 + 2] = z;
      const angle = Math.random() * Math.PI * 2;
      const speed = (big ? 0.16 : 0.07) + Math.random() * (big ? 0.3 : 0.14);
      sparks.velocities[i3] = Math.cos(angle) * speed;
      sparks.velocities[i3 + 1] = Math.sin(angle) * speed * 0.7 + (big ? 0.1 : 0.05);
      sparks.velocities[i3 + 2] = 0.05 + Math.random() * 0.12;
      sparks.life[i] = (big ? 0.55 : 0.4) + Math.random() * 0.3;
    }
  };

  const updateSparks = (dt: number) => {
    let dirty = false;
    for (let i = 0; i < SPARK_POOL; i++) {
      if (sparks.life[i] <= 0) continue;
      dirty = true;
      const i3 = i * 3;
      sparks.life[i] -= dt;
      if (sparks.life[i] <= 0) {
        sparks.positions[i3 + 1] = -999;
        sparks.colors[i3] = 0;
        sparks.colors[i3 + 1] = 0;
        sparks.colors[i3 + 2] = 0;
        continue;
      }
      sparks.velocities[i3 + 1] -= dt * 0.5;
      sparks.velocities[i3] *= 1 - dt * 1.5;
      sparks.velocities[i3 + 2] *= 1 - dt * 1.5;
      sparks.positions[i3] += sparks.velocities[i3] * dt;
      sparks.positions[i3 + 1] += sparks.velocities[i3 + 1] * dt;
      sparks.positions[i3 + 2] += sparks.velocities[i3 + 2] * dt;
      const fade = Math.min(1, sparks.life[i] / 0.4);
      sparks.colors[i3] = 0.75 * fade;
      sparks.colors[i3 + 1] = 0.9 * fade;
      sparks.colors[i3 + 2] = 1.0 * fade;
    }
    if (dirty && sparkRef.current) {
      (sparkRef.current.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (sparkRef.current.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }
  };

  const updatePointer = (event: ThreeEvent<PointerEvent>) => {
    hoverRef.current = true;
    const group = groupRef.current;
    const material = materialRef.current;
    if (!group || !material) return;
    const local = group.worldToLocal(event.point.clone());
    material.uniforms.uPointer.value.set(local.x, local.y);
  };

  const handlePhotoClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 6) return; // ignore orbit drags
    const group = groupRef.current;
    const material = materialRef.current;
    if (!group || !material) return;
    const local = group.worldToLocal(event.point.clone());
    material.uniforms.uClickPos.value.set(local.x, local.y);
    material.uniforms.uClickTime.value = clock.getElapsedTime();
  };

  return (
    <group ref={groupRef} position={[0, layout.y, 8]} scale={[scale, scale, scale]}>
      <points frustumCulled={false}>
        <bufferGeometry ref={geometryRef}>
          <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
          <bufferAttribute attach="attributes-aStart" args={[starts, 3]} />
          <bufferAttribute ref={colorAttrRef} attach="attributes-aColor" args={[paletteColors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[data.sizes, 1]} />
          <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
          <bufferAttribute attach="attributes-aChain" args={[chain.chainKey, 1]} />
        </bufferGeometry>
        <shaderMaterial
          ref={materialRef}
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          depthTest
          toneMapped={false}
        />
      </points>

      {/* Orbiting snow dust, CPU-animated (240 points, negligible cost) */}
      <points ref={snowRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[snow.positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={snowMatRef}
          map={glowTexture}
          color="#CFF3FF"
          size={0.34}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
          toneMapped={false}
        />
      </points>

      {/* Micro-sparks thrown off by constellation ignitions */}
      <points ref={sparkRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sparks.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[sparks.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={glowTexture}
          color="#FFFFFF"
          vertexColors
          size={0.4}
          transparent
          opacity={0.95}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
          toneMapped={false}
        />
      </points>

      {/* Constellation wake: chain path (random) or zodiac edges. Zodiac
          lines persist as a faint sketch; random ones fade like a tail. */}
      {(zodiac ? zodiac.linePositions.length >= 4 : chain.linePositions.length >= 4) && (
        <lineSegments key={constellationId} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              args={[zodiac ? zodiac.linePositions : chain.linePositions, 3]}
            />
            <bufferAttribute
              attach="attributes-aChainKey"
              args={[zodiac ? zodiac.lineKeys : chain.lineKeys, 1]}
            />
          </bufferGeometry>
          <shaderMaterial
            ref={lineMatRef}
            vertexShader={lineVertexShader}
            fragmentShader={lineFragmentShader}
            uniforms={{
              uTime: { value: 0 },
              uChainStart: { value: -1000 },
              uPersist: { value: zodiac ? 1 : 0 },
            }}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </lineSegments>
      )}

      {/* Zodiac figure: anchor stars pop in along the ignition sequence and
          stay as a glowing constellation hovering over the photo. */}
      {zodiac && (
        <points key={`nodes-${constellationId}`} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[zodiac.nodePositions, 3]} />
            <bufferAttribute attach="attributes-aKey" args={[zodiac.nodeKeys, 1]} />
            <bufferAttribute attach="attributes-aSeed" args={[zodiac.nodeSeeds, 1]} />
          </bufferGeometry>
          <shaderMaterial
            ref={nodeMatRef}
            vertexShader={nodeVertexShader}
            fragmentShader={nodeFragmentShader}
            uniforms={{
              uTime: { value: 0 },
              uChainStart: { value: -1000 },
              uPixelRatio: { value: dpr },
            }}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </points>
      )}

      {/* Projector beam from the gift to the photo */}
      <mesh position={coneTransform.position} quaternion={coneTransform.quaternion}>
        <cylinderGeometry args={[0.4, 0.07, coneTransform.length, 36, 1, true]} />
        <shaderMaterial
          ref={coneMatRef}
          vertexShader={coneVertexShader}
          fragmentShader={coneFragmentShader}
          uniforms={{ uTime: { value: 0 }, uIntensity: { value: 0 } }}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>

      {/* Invisible interaction plane: pointer repulsion + click ripples */}
      <mesh
        visible={open}
        onPointerMove={updatePointer}
        onPointerOver={updatePointer}
        onPointerOut={() => { hoverRef.current = false; }}
        onClick={handlePhotoClick}
      >
        <planeGeometry args={[data.aspect * 1.2, 1.2]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
    </group>
  );
};
