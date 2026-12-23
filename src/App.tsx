import { useState, useMemo, useRef, useEffect, type CSSProperties, type ChangeEvent } from 'react';
import { Canvas, useFrame, extend, useThree } from '@react-three/fiber';
import {
  OrbitControls,
  PerspectiveCamera,
  shaderMaterial,
  Stars,
  Sparkles
} from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import { GiftTopper } from './components/GiftTopper';
import { PhotoParticles, type PhotoPalette } from './components/PhotoParticles';
import { CONSTELLATIONS, DEFAULT_CONSTELLATION_ID, RANDOM_CHAIN_ID, layoutConstellation } from './lib/constellations';
import { imageToParticles, type ParticleImageData } from './lib/imagePixels';
import { createIceGlowTexture } from './lib/threeTextures';

// --- 视觉配置 ---
const CONFIG = {
  colors: {
    foliage: '#5FD4F3', // 浅蓝冰晶树叶
    ice: '#A5EEFF',     // 树顶星与高光
    silver: '#E6F8FF',
    blue: '#38BDF8',
    white: '#F4FCFF',
    glow: '#BDEBFF',
    lights: ['#7DD3FC', '#BAE6FD', '#E0F2FE', '#67E8F9', '#A5F3FC'], // 冰蓝彩灯
    // 圣诞元素颜色
    giftColors: ['#38BDF8', '#7DD3FC', '#0EA5E9', '#E0F2FE', '#93C5FD']
  },
  counts: {
    foliage: 42000,
    elements: 150,    // 圣诞元素数量
    lights: 720       // 彩灯数量
  },
  tree: { height: 25, radius: 10.4 }, // 放大树体，同时为底部祝福留出空间
};

// --- Shader Material (Foliage) ---
const FoliageMaterial = shaderMaterial(
  { uTime: 0, uColor: new THREE.Color(CONFIG.colors.foliage), uProgress: 0, uDim: 0 },
  `uniform float uTime; uniform float uProgress; attribute vec3 aTargetPos; attribute float aRandom;
  varying vec2 vUv; varying float vMix; varying float vRandom;
  float cubicInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0; }
  void main() {
    vUv = uv;
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    gl_PointSize = (52.0 * (0.65 + aRandom * 0.75)) / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
    vRandom = aRandom;
  }`,
  `uniform vec3 uColor; uniform float uTime; uniform float uDim; varying float vMix; varying float vRandom;
  void main() {
    float r = distance(gl_PointCoord, vec2(0.5)); if (r > 0.5) discard;
    float alpha = smoothstep(0.5, 0.08, r) * 0.82 * mix(1.0, 0.34, uDim);
    float shimmer = 0.88 + 0.12 * sin(uTime * 1.8 + vRandom * 31.4);
    vec3 finalColor = mix(uColor * 0.32, uColor * 1.28, vMix) * shimmer;
    float frost = step(0.91, vRandom) * vMix;
    finalColor = mix(finalColor, vec3(0.78, 0.96, 1.0), frost * 0.62);
    float glint = pow(max(0.0, sin(uTime * 2.0 + vRandom * 83.0)), 22.0) * vMix;
    finalColor += glint * vec3(0.55, 0.82, 1.0);
    gl_FragColor = vec4(finalColor, alpha);
  }`
);
extend({ FoliageMaterial });

// --- Helper: Tree Shape ---
const TREE_TIERS = 12;

const getTreePosition = () => {
  const h = CONFIG.tree.height;
  const rBase = CONFIG.tree.radius;

  // A light inner cone connects the tier silhouettes so the tree does not look floating.
  if (Math.random() < 0.32) {
    const y = Math.random() * h - h / 2;
    const normalizedY = (y + h / 2) / h;
    const maxRadius = rBase * (1 - normalizedY);
    const theta = Math.random() * Math.PI * 2;
    const r = maxRadius * Math.sqrt(Math.random()) * 0.82;
    return [r * Math.cos(theta), y, r * Math.sin(theta)];
  }

  const tier = Math.floor(Math.random() * TREE_TIERS);
  const tierHeight = h / (TREE_TIERS - 1);
  const tierY = -h / 2 + tier * tierHeight;
  const normalizedY = tier / (TREE_TIERS - 1);
  const tierRadius = Math.max(0.25, rBase * (1 - normalizedY));
  const theta = Math.random() * Math.PI * 2;
  // Fine outer needle tips and gently drooping branch edges give the tree a softer silhouette.
  const r = tierRadius * (0.68 + Math.random() * 0.32);
  const y = tierY + (Math.random() - 0.42) * 0.62 - (r / tierRadius) * Math.random() * 0.78;
  return [r * Math.cos(theta), y, r * Math.sin(theta)];
};

// --- Component: Foliage ---
type FoliageMaterialImpl = THREE.ShaderMaterial & { uTime: number; uProgress: number; uDim: number };

const Foliage = ({ state, dimmed = false }: { state: 'CHAOS' | 'FORMED'; dimmed?: boolean }) => {
  const materialRef = useRef<FoliageMaterialImpl | null>(null);
  const { positions, targetPositions, randoms } = useMemo(() => {
    const count = CONFIG.counts.foliage;
    const positions = new Float32Array(count * 3); const targetPositions = new Float32Array(count * 3); const randoms = new Float32Array(count);
    const spherePoints = random.inSphere(new Float32Array(count * 3), { radius: 25 }) as Float32Array;
    for (let i = 0; i < count; i++) {
      positions[i*3] = spherePoints[i*3]; positions[i*3+1] = spherePoints[i*3+1]; positions[i*3+2] = spherePoints[i*3+2];
      const [tx, ty, tz] = getTreePosition();
      targetPositions[i*3] = tx; targetPositions[i*3+1] = ty; targetPositions[i*3+2] = tz;
      randoms[i] = Math.random();
    }
    return { positions, targetPositions, randoms };
  }, []);
  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.5, delta);
      materialRef.current.uDim = MathUtils.damp(materialRef.current.uDim, dimmed ? 1 : 0, 3, delta);
    }
  });
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
        <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
      </bufferGeometry>
      {/* @ts-expect-error custom shaderMaterial intrinsic registered via extend() */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

// --- Component: Christmas Elements ---
const ChristmasElements = ({ state, dimmed = false }: { state: 'CHAOS' | 'FORMED'; dimmed?: boolean }) => {
  const count = CONFIG.counts.elements;
  const groupRef = useRef<THREE.Group>(null);
  const dimRef = useRef(1);

  const boxGeometry = useMemo(() => new THREE.BoxGeometry(0.8, 0.8, 0.8), []);
  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(0.5, 16, 16), []);
  const caneGeometry = useMemo(() => new THREE.CylinderGeometry(0.15, 0.15, 1.2, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3((Math.random()-0.5)*60, (Math.random()-0.5)*60, (Math.random()-0.5)*60);
      const [tx, ty, tz] = getTreePosition();
      const targetPos = new THREE.Vector3(tx, ty, tz);

      const type = Math.random() < 0.72 ? 1 : (Math.random() < 0.5 ? 0 : 2);
      let color; let scale = 0.4;
      if (type === 0) { color = CONFIG.colors.giftColors[Math.floor(Math.random() * CONFIG.colors.giftColors.length)]; scale = 0.34 + Math.random() * 0.18; }
      else if (type === 1) { color = CONFIG.colors.giftColors[Math.floor(Math.random() * CONFIG.colors.giftColors.length)]; scale = 0.3 + Math.random() * 0.18; }
      else { color = Math.random() > 0.5 ? CONFIG.colors.blue : CONFIG.colors.white; scale = 0.32 + Math.random() * 0.16; }

      const rotationSpeed = { x: (Math.random()-0.5)*2.0, y: (Math.random()-0.5)*2.0, z: (Math.random()-0.5)*2.0 };
      return { type, chaosPos, targetPos, color, scale, currentPos: chaosPos.clone(), chaosRotation: new THREE.Euler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI), rotationSpeed };
    });
  }, [count]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    dimRef.current = MathUtils.damp(dimRef.current, dimmed ? 0.3 : 1, 3, delta);
    groupRef.current.children.forEach((child, i) => {
      const mesh = child as THREE.Mesh;
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 1.5);
      mesh.position.copy(objData.currentPos);
      mesh.rotation.x += delta * objData.rotationSpeed.x; mesh.rotation.y += delta * objData.rotationSpeed.y; mesh.rotation.z += delta * objData.rotationSpeed.z;
      if (mesh.material) {
        (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 * dimRef.current;
      }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => {
        let geometry; if (obj.type === 0) geometry = boxGeometry; else if (obj.type === 1) geometry = sphereGeometry; else geometry = caneGeometry;
        return ( <mesh key={i} scale={[obj.scale, obj.scale, obj.scale]} geometry={geometry} rotation={obj.chaosRotation}>
          <meshStandardMaterial color={obj.color} roughness={0.3} metalness={0.4} emissive={obj.color} emissiveIntensity={0.2} />
        </mesh> )})}
    </group>
  );
};

// --- Component: Fairy Lights ---
const FairyLights = ({ state, dimmed = false }: { state: 'CHAOS' | 'FORMED'; dimmed?: boolean }) => {
  const count = CONFIG.counts.lights;
  const groupRef = useRef<THREE.Group>(null);
  const dimRef = useRef(1);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.8, 8, 8), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map((_, index) => {
      const chaosPos = new THREE.Vector3((Math.random()-0.5)*60, (Math.random()-0.5)*60, (Math.random()-0.5)*60);
      const t = index / count;
      const angle = t * Math.PI * 2 * 4.25 + (index % 2) * Math.PI + (Math.random() - 0.5) * 0.1;
      const radius = CONFIG.tree.radius * (1 - t) + 0.42;
      const targetPos = new THREE.Vector3(
        radius * Math.cos(angle),
        -CONFIG.tree.height / 2 + t * CONFIG.tree.height + (Math.random() - 0.5) * 0.18,
        radius * Math.sin(angle),
      );
      const color = CONFIG.colors.lights[Math.floor(Math.random() * CONFIG.colors.lights.length)];
      const speed = 2 + Math.random() * 3;
      return { chaosPos, targetPos, color, speed, currentPos: chaosPos.clone(), timeOffset: Math.random() * 100 };
    });
  }, [count]);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const time = stateObj.clock.elapsedTime;
    dimRef.current = MathUtils.damp(dimRef.current, dimmed ? 0.32 : 1, 3, delta);
    groupRef.current.children.forEach((child, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * 2.0);
      const mesh = child as THREE.Mesh;
      mesh.position.copy(objData.currentPos);
      const intensity = (Math.sin(time * objData.speed + objData.timeOffset) + 1) / 2;
      if (mesh.material) { (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = (isFormed ? 1.2 + intensity * 2.1 : 0) * dimRef.current; }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => ( <mesh key={i} scale={[0.085, 0.085, 0.085]} geometry={geometry}>
          <meshStandardMaterial color={obj.color} emissive={obj.color} emissiveIntensity={0} toneMapped={false} />
        </mesh> ))}
    </group>
  );
};

// --- Opening: constellation ignition, burst, nebula condensation ---
const INTRO_IGNITE_START = 0.5;
const INTRO_IGNITE_DURATION = 2.6;
const INTRO_EXPLODE_AT = 4.6;
const INTRO_CONDENSE_AT = INTRO_EXPLODE_AT + 1.25;
const INTRO_COMPLETE_AT = INTRO_CONDENSE_AT + 3.2;
const INTRO_TRAIL_COUNT = 1500;
const INTRO_NEBULA_COUNT = 5200;

// The chosen zodiac figure hovers over the tree's own position while it
// ignites, then bursts into the nebula that condenses into the tree.
// (Rendered inside the +1.4 y group, so world height is +8.6.)
const INTRO_FIGURE_POSITION: [number, number, number] = [0, 7.2, 0];
const INTRO_FIGURE_SCALE = 18;

// World-space height of the figure centre (intro content lives in the +1.4 y
// group). The comet writes its live position into this shared probe every
// frame so the camera rig can lean its gaze toward the flight.
const INTRO_FIGURE_WORLD_Y = 1.4 + INTRO_FIGURE_POSITION[1];
const introCometProbe = new THREE.Vector3(0, INTRO_FIGURE_WORLD_Y, INTRO_FIGURE_POSITION[2]);

const introSstep = (x: number, edge0: number, edge1: number) => {
  const k = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return k * k * (3 - 2 * k);
};

// Anchor stars pop in elastically as the ignition sequence reaches them.
const introNodeVertexShader = `
  uniform float uTime;
  uniform float uStart;
  uniform float uDuration;
  uniform float uPixelRatio;
  attribute float aKey;
  attribute float aSeed;
  varying float vA;
  varying float vFlash;
  float easeOutElastic(float x) {
    if (x <= 0.0) return 0.0;
    if (x >= 1.0) return 1.0;
    const float c4 = 2.094884;
    return pow(2.0, -10.0 * x) * sin((x * 10.0 - 0.75) * c4) + 1.0;
  }
  void main() {
    float age = uTime - (uStart + aKey * uDuration);
    float lit = step(0.0, age);
    float popT = clamp(age / 0.55, 0.0, 1.0);
    float elastic = 0.6 + 0.4 * easeOutElastic(popT);
    float flash = exp(-max(age, 0.0) * 3.0) * lit;
    float twinkle = pow(0.5 + 0.5 * sin(uTime * (2.0 + aSeed * 3.0) + aSeed * 43.0), 3.0);
    vA = lit * clamp(0.75 + flash * 0.9 + twinkle * 0.3, 0.0, 1.5);
    vFlash = flash;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float size = (2.6 + aSeed * 1.2) * elastic * (1.0 + flash * 1.4);
    gl_PointSize = clamp((300.0 * size * uPixelRatio) / -mvPosition.z, 1.0, 38.0 * uPixelRatio);
  }
`;

const introNodeFragmentShader = `
  varying float vA;
  varying float vFlash;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float radius = length(p);
    if (radius > 0.5) discard;
    float core = smoothstep(0.5, 0.03, radius);
    float spike = max(0.0, 1.0 - min(abs(p.x), abs(p.y)) * 7.5) * max(0.0, 1.0 - radius * 1.5);
    float alpha = max(core * 0.95, spike * (0.5 + vFlash * 0.5));
    gl_FragColor = vec4(vec3(0.82, 0.94, 1.0), alpha * vA);
  }
`;

// Figure lines fill in from the earlier-lit node of each edge, a faint light
// ripple flowing along each one, then hold until the burst dissolves the
// whole figure into the nebula.
const introLineVertexShader = `
  uniform float uTime;
  uniform float uStart;
  uniform float uDuration;
  attribute float aKey;
  attribute float aEdgeT;
  varying float vA;
  void main() {
    float progress = (uTime - uStart) / uDuration;
    float lit = smoothstep(0.0, 0.05, progress - aKey);
    float shimmer = 0.7 + 0.3 * sin(aEdgeT * 7.0 - uTime * 2.6 + aKey * 17.0);
    vA = lit * 0.55 * shimmer * step(0.0, uStart);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const introLineFragmentShader = `
  varying float vA;
  void main() {
    gl_FragColor = vec4(vec3(0.62, 0.85, 1.0), vA);
  }
`;

const IntroSequence = ({ onCondense, onComplete, constellationId }: {
  onCondense: () => void;
  onComplete: () => void;
  constellationId: string;
}) => {
  const outerRef = useRef<THREE.Group>(null);
  const figureRef = useRef<THREE.Group>(null);
  const nodeMatRef = useRef<THREE.ShaderMaterial>(null);
  const lineMatRef = useRef<THREE.ShaderMaterial>(null);
  const glowRef = useRef<THREE.Sprite>(null);
  const figureLightRef = useRef<THREE.PointLight>(null);
  const trailPointsRef = useRef<THREE.Points>(null);
  const trailMaterialRef = useRef<THREE.PointsMaterial>(null);
  const nebulaPointsRef = useRef<THREE.Points>(null);
  const nebulaMaterialRef = useRef<THREE.PointsMaterial>(null);
  const shockwaveRef = useRef<THREE.Mesh>(null);
  const sparkRef = useRef<THREE.Sprite>(null);
  const pulseRef = useRef<THREE.Mesh>(null);

  const clockStartRef = useRef(-1);
  const explodedRef = useRef(false);
  const condensedRef = useRef(false);
  const completedRef = useRef(false);
  const ignitedRef = useRef(0);
  const pulsedRef = useRef(false);
  const pulseAgeRef = useRef(0);
  const tmpOriginRef = useRef(new THREE.Vector3());

  const dpr = useThree(state => state.viewport.dpr);
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height));
  const glowTexture = useMemo(createIceGlowTexture, []);

  // The selected zodiac figure, fitted to the viewport aspect. Line keys are
  // per-endpoint so each edge fills in from its earlier-lit node.
  const figure = useMemo(() => {
    const def =
      CONSTELLATIONS.find(c => c.id === constellationId) ??
      CONSTELLATIONS.find(c => c.id === DEFAULT_CONSTELLATION_ID)!;
    const layout = layoutConstellation(def, aspect);
    const keyOf = new Float32Array(def.nodes.length);
    const denom = Math.max(1, def.order.length - 1);
    def.order.forEach((nodeIndex, o) => { keyOf[nodeIndex] = o / denom; });
    const lineKeys = new Float32Array(def.edges.length * 2);
    def.edges.forEach(([a, b], e) => {
      lineKeys[e * 2] = keyOf[a];
      lineKeys[e * 2 + 1] = keyOf[b];
    });
    // Ignition schedule in intro time; positions pre-multiplied to world units.
    const nodeEvents = def.order.map((nodeIndex, o) => ({
      x: layout.nodePositions[nodeIndex * 3] * INTRO_FIGURE_SCALE,
      y: layout.nodePositions[nodeIndex * 3 + 1] * INTRO_FIGURE_SCALE,
      t: INTRO_IGNITE_START + (o / denom) * INTRO_IGNITE_DURATION,
    }));
    // The comet tours the figure along a chain of quadratic Bézier arcs, one
    // per consecutive anchor pair. Each control point bows perpendicular to
    // its segment (alternating sides, subtle random depth) so the flight
    // wanders instead of running dead straight.
    const path = nodeEvents.slice(0, -1).map((from, s) => {
      const to = nodeEvents[s + 1];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const bow = (0.16 + Math.random() * 0.14) * (s % 2 === 0 ? 1 : -1);
      return {
        ax: from.x,
        ay: from.y,
        bx: to.x,
        by: to.y,
        cx: (from.x + to.x) / 2 - dy * bow,
        cy: (from.y + to.y) / 2 + dx * bow,
      };
    });
    // Per-vertex 0/1 along each edge so the shimmer ripple runs end to end.
    const lineT = new Float32Array(def.edges.length * 2);
    def.edges.forEach((_, e) => {
      lineT[e * 2] = 0;
      lineT[e * 2 + 1] = 1;
    });
    return { ...layout, lineKeys, lineT, nodeEvents, path };
  }, [constellationId, aspect]);

  const trail = useMemo(() => {
    const positions = new Float32Array(INTRO_TRAIL_COUNT * 3);
    const velocities = new Float32Array(INTRO_TRAIL_COUNT * 3);
    const life = new Float32Array(INTRO_TRAIL_COUNT);
    for (let i = 0; i < INTRO_TRAIL_COUNT; i++) positions[i * 3 + 1] = -999;
    return { positions, velocities, life, cursor: 0 };
  }, []);

  const nebula = useMemo(() => {
    const positions = new Float32Array(INTRO_NEBULA_COUNT * 3);
    const velocities = new Float32Array(INTRO_NEBULA_COUNT * 3);
    const targets = new Float32Array(INTRO_NEBULA_COUNT * 3);
    const colors = new Float32Array(INTRO_NEBULA_COUNT * 3);
    const color = new THREE.Color();

    for (let i = 0; i < INTRO_NEBULA_COUNT; i++) {
      positions[i * 3 + 1] = -999;
      const [x, y, z] = getTreePosition();
      targets[i * 3] = x;
      targets[i * 3 + 1] = y;
      targets[i * 3 + 2] = z;
      color.set(Math.random() > 0.35 ? CONFIG.colors.ice : CONFIG.colors.blue);
      color.toArray(colors, i * 3);
    }
    return { positions, velocities, targets, colors };
  }, []);

  const emitTrail = (count: number, burst: boolean, origin: THREE.Vector3) => {
    for (let n = 0; n < count; n++) {
      const i = trail.cursor;
      trail.cursor = (trail.cursor + 1) % INTRO_TRAIL_COUNT;
      const i3 = i * 3;
      const scatter = burst ? 5.2 : 1.35;
      trail.positions[i3] = origin.x + (Math.random() - 0.5) * 0.7;
      trail.positions[i3 + 1] = origin.y + (Math.random() - 0.5) * 0.7;
      trail.positions[i3 + 2] = origin.z + (Math.random() - 0.5) * 0.45;
      trail.velocities[i3] = (Math.random() - 0.5) * scatter;
      trail.velocities[i3 + 1] = (Math.random() * 0.75 + 0.1) * scatter * 0.55;
      trail.velocities[i3 + 2] = (Math.random() - 0.5) * scatter;
      trail.life[i] = (burst ? 0.9 : 0.65) + Math.random() * (burst ? 1.05 : 0.7);
    }
  };

  useFrame((rootState, delta) => {
    const dt = Math.min(delta, 0.05);
    const renderTime = rootState.clock.elapsedTime;
    if (clockStartRef.current < 0) clockStartRef.current = renderTime;
    const introTime = renderTime - clockStartRef.current;

    // Figure shaders share the intro clock.
    const igniteStart = clockStartRef.current + INTRO_IGNITE_START;
    if (nodeMatRef.current) {
      nodeMatRef.current.uniforms.uTime.value = renderTime;
      nodeMatRef.current.uniforms.uStart.value = igniteStart;
    }
    if (lineMatRef.current) {
      lineMatRef.current.uniforms.uTime.value = renderTime;
      lineMatRef.current.uniforms.uStart.value = igniteStart;
    }

    // Ignition: each node throws a small spark burst as it lights up.
    if (!explodedRef.current) {
      while (
        ignitedRef.current < figure.nodeEvents.length &&
        introTime >= figure.nodeEvents[ignitedRef.current].t
      ) {
        const ev = figure.nodeEvents[ignitedRef.current];
        emitTrail(30, false, tmpOriginRef.current.set(
          INTRO_FIGURE_POSITION[0] + ev.x,
          INTRO_FIGURE_POSITION[1] + ev.y,
          INTRO_FIGURE_POSITION[2] + 0.5,
        ));
        ignitedRef.current++;
      }
      if (trailMaterialRef.current) trailMaterialRef.current.opacity = 0.9;
    }

    // A comet spark tours the figure along the Bézier chain. Per-segment
    // smoothstep makes it dwell a beat at every anchor — and because each
    // segment still consumes an equal slice of the schedule, nodes ignite
    // exactly when the comet arrives (linear keys, no drift).
    if (!explodedRef.current && sparkRef.current) {
      const travel = THREE.MathUtils.clamp(
        (introTime - INTRO_IGNITE_START) / INTRO_IGNITE_DURATION,
        0,
        1,
      );
      const cometActive = travel > 0 && travel < 1 && figure.path.length > 0;
      sparkRef.current.visible = cometActive;
      if (cometActive) {
        const segF = travel * figure.path.length;
        const segIndex = Math.min(figure.path.length - 1, Math.floor(segF));
        const rawU = segF - segIndex;
        const u = rawU * rawU * (3 - 2 * rawU);
        const seg = figure.path[segIndex];
        const iu = 1 - u;
        const px = iu * iu * seg.ax + 2 * iu * u * seg.cx + u * u * seg.bx;
        const py = iu * iu * seg.ay + 2 * iu * u * seg.cy + u * u * seg.by;
        sparkRef.current.position.set(
          INTRO_FIGURE_POSITION[0] + px,
          INTRO_FIGURE_POSITION[1] + py,
          INTRO_FIGURE_POSITION[2] + 0.5,
        );
        introCometProbe.set(
          INTRO_FIGURE_POSITION[0] + px,
          INTRO_FIGURE_WORLD_Y + py,
          INTRO_FIGURE_POSITION[2] + 0.5,
        );
        emitTrail(4, false, sparkRef.current.position);
      }
    }

    // The halo and light swell as the figure completes, then surge once the
    // final anchor catches fire.
    const igniteProgress = THREE.MathUtils.clamp(
      (introTime - INTRO_IGNITE_START) / INTRO_IGNITE_DURATION,
      0,
      1,
    );
    const kickAge = introTime - (INTRO_IGNITE_START + INTRO_IGNITE_DURATION);
    const igniteKick = kickAge > 0 ? Math.exp(-kickAge * 3) : 0;
    if (!explodedRef.current && glowRef.current) {
      const pulse = 0.26 + igniteProgress * 0.5 + Math.sin(renderTime * 4.2) * 0.05;
      (glowRef.current.material as THREE.SpriteMaterial).opacity = Math.min(1, pulse + igniteKick * 0.22);
      const glowSize = 9 + igniteProgress * 5 + Math.sin(renderTime * 5) * 0.5 + igniteKick * 3.5;
      glowRef.current.scale.set(glowSize, glowSize, 1);
    }
    if (!explodedRef.current && figureLightRef.current) {
      figureLightRef.current.intensity = 40 + igniteProgress * 110 + igniteKick * 60;
    }

    // Completion pulse: a ring washes out from the finished figure.
    if (!pulsedRef.current && introTime >= INTRO_IGNITE_START + INTRO_IGNITE_DURATION) {
      pulsedRef.current = true;
      pulseAgeRef.current = 0;
    }
    if (pulsedRef.current && pulseRef.current) {
      pulseAgeRef.current = Math.min(0.7, pulseAgeRef.current + dt);
      const pt = pulseAgeRef.current / 0.7;
      const eased = 1 - (1 - pt) * (1 - pt);
      const ringSize = 2 + eased * 13;
      pulseRef.current.visible = pt < 1;
      pulseRef.current.scale.set(ringSize, ringSize, ringSize);
      (pulseRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - pt) * 0.5;
    }

    // The finished figure bursts into a spherical ice nebula.
    if (introTime >= INTRO_EXPLODE_AT && !explodedRef.current) {
      explodedRef.current = true;
      if (figureRef.current) figureRef.current.visible = false;
      const origin = tmpOriginRef.current.set(
        INTRO_FIGURE_POSITION[0],
        INTRO_FIGURE_POSITION[1],
        INTRO_FIGURE_POSITION[2],
      );
      emitTrail(160, true, origin);

      for (let i = 0; i < INTRO_NEBULA_COUNT; i++) {
        const i3 = i * 3;
        const theta = Math.random() * Math.PI * 2;
        const y = Math.random() * 2 - 1;
        const radial = Math.sqrt(1 - y * y);
        const speed = 4 + Math.random() * 13;
        nebula.positions[i3] = origin.x;
        nebula.positions[i3 + 1] = origin.y;
        nebula.positions[i3 + 2] = origin.z;
        nebula.velocities[i3] = radial * Math.cos(theta) * speed;
        nebula.velocities[i3 + 1] = y * speed + 1.5;
        nebula.velocities[i3 + 2] = radial * Math.sin(theta) * speed;
      }
      if (nebulaPointsRef.current) {
        (nebulaPointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
      if (shockwaveRef.current) {
        shockwaveRef.current.position.copy(origin);
        shockwaveRef.current.visible = true;
      }
    }

    const trailFade = explodedRef.current
      ? Math.max(0, 1 - (introTime - INTRO_EXPLODE_AT) / 1.25)
      : 1;
    if (trailMaterialRef.current) trailMaterialRef.current.opacity = trailFade * 0.9;

    for (let i = 0; i < INTRO_TRAIL_COUNT; i++) {
      if (trail.life[i] <= 0) continue;
      const i3 = i * 3;
      trail.life[i] -= dt;
      if (trail.life[i] <= 0) {
        trail.positions[i3 + 1] = -999;
        continue;
      }
      const drag = Math.exp(-dt * 0.85);
      trail.velocities[i3] *= drag;
      trail.velocities[i3 + 1] = trail.velocities[i3 + 1] * drag - dt * 1.65;
      trail.velocities[i3 + 2] *= drag;
      trail.positions[i3] += trail.velocities[i3] * dt;
      trail.positions[i3 + 1] += trail.velocities[i3 + 1] * dt;
      trail.positions[i3 + 2] += trail.velocities[i3 + 2] * dt;
    }
    if (trailPointsRef.current) {
      (trailPointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    if (explodedRef.current) {
      const nebulaAge = introTime - INTRO_EXPLODE_AT;
      const gather = THREE.MathUtils.smoothstep(introTime, INTRO_CONDENSE_AT, INTRO_COMPLETE_AT);
      const rotation = dt * (0.32 - gather * 0.2);
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);

      for (let i = 0; i < INTRO_NEBULA_COUNT; i++) {
        const i3 = i * 3;
        if (introTime < INTRO_CONDENSE_AT) {
          const drag = Math.exp(-dt * 1.25);
          nebula.velocities[i3] *= drag;
          nebula.velocities[i3 + 1] *= drag;
          nebula.velocities[i3 + 2] *= drag;
          const x = nebula.positions[i3];
          const z = nebula.positions[i3 + 2];
          nebula.positions[i3] = x * cos - z * sin + nebula.velocities[i3] * dt;
          nebula.positions[i3 + 1] += nebula.velocities[i3 + 1] * dt;
          nebula.positions[i3 + 2] = x * sin + z * cos + nebula.velocities[i3 + 2] * dt;
        } else {
          const pull = 1 - Math.exp(-dt * (1.1 + gather * 5.5));
          nebula.positions[i3] += (nebula.targets[i3] - nebula.positions[i3]) * pull;
          nebula.positions[i3 + 1] += (nebula.targets[i3 + 1] - nebula.positions[i3 + 1]) * pull;
          nebula.positions[i3 + 2] += (nebula.targets[i3 + 2] - nebula.positions[i3 + 2]) * pull;
        }
      }

      if (nebulaPointsRef.current) {
        (nebulaPointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
      if (nebulaMaterialRef.current) {
        nebulaMaterialRef.current.opacity = 0.95 * (1 - THREE.MathUtils.smoothstep(introTime, INTRO_COMPLETE_AT - 0.65, INTRO_COMPLETE_AT));
      }

      const flashAge = nebulaAge;
      const flash = Math.max(0, 1 - flashAge / 1.15);
      if (shockwaveRef.current) {
        const waveProgress = Math.min(1, flashAge / 0.9);
        shockwaveRef.current.scale.setScalar(0.5 + waveProgress * 13);
        const waveMaterial = shockwaveRef.current.material as THREE.MeshBasicMaterial;
        waveMaterial.opacity = (1 - waveProgress) * 0.65;
        if (waveProgress >= 1) shockwaveRef.current.visible = false;
      }
      if (glowRef.current) {
        const glowSize = 7 + flashAge * 17;
        glowRef.current.scale.set(glowSize, glowSize, 1);
        (glowRef.current.material as THREE.SpriteMaterial).opacity = flash * 0.85;
      }
      if (figureLightRef.current) figureLightRef.current.intensity = 130 * flash;
      if (outerRef.current && flashAge > 1.4) outerRef.current.visible = false;
    }

    if (introTime >= INTRO_CONDENSE_AT && !condensedRef.current) {
      condensedRef.current = true;
      onCondense();
    }
    if (introTime >= INTRO_COMPLETE_AT && !completedRef.current) {
      completedRef.current = true;
      onComplete();
    }
  });

  return (
    <group>
      <points ref={trailPointsRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[trail.positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={trailMaterialRef}
          map={glowTexture}
          color={CONFIG.colors.ice}
          size={0.5}
          transparent
          opacity={0.9}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
        />
      </points>

      <points ref={nebulaPointsRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[nebula.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[nebula.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={nebulaMaterialRef}
          map={glowTexture}
          size={0.42}
          vertexColors
          transparent
          opacity={0.95}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
          toneMapped={false}
        />
      </points>

      <mesh ref={shockwaveRef} visible={false}>
        <ringGeometry args={[1, 1.08, 96]} />
        <meshBasicMaterial
          color={CONFIG.colors.ice}
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      <group ref={outerRef} position={INTRO_FIGURE_POSITION}>
        <pointLight ref={figureLightRef} intensity={40} distance={30} decay={2} color={CONFIG.colors.ice} />
        <sprite ref={glowRef} scale={[9, 9, 1]}>
          <spriteMaterial
            map={glowTexture}
            color={CONFIG.colors.ice}
            transparent
            opacity={0.26}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </sprite>
        <group ref={figureRef} scale={[INTRO_FIGURE_SCALE, INTRO_FIGURE_SCALE, 1]}>
          <points frustumCulled={false}>
            <bufferGeometry>
              <bufferAttribute attach="attributes-position" args={[figure.nodePositions, 3]} />
              <bufferAttribute attach="attributes-aKey" args={[figure.nodeKeys, 1]} />
              <bufferAttribute attach="attributes-aSeed" args={[figure.nodeSeeds, 1]} />
            </bufferGeometry>
            <shaderMaterial
              ref={nodeMatRef}
              vertexShader={introNodeVertexShader}
              fragmentShader={introNodeFragmentShader}
              uniforms={{
                uTime: { value: 0 },
                uStart: { value: -1000 },
                uDuration: { value: INTRO_IGNITE_DURATION },
                uPixelRatio: { value: dpr },
              }}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </points>
          {figure.linePositions.length >= 4 && (
            <lineSegments frustumCulled={false}>
              <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[figure.linePositions, 3]} />
                <bufferAttribute attach="attributes-aKey" args={[figure.lineKeys, 1]} />
                <bufferAttribute attach="attributes-aEdgeT" args={[figure.lineT, 1]} />
              </bufferGeometry>
              <shaderMaterial
                ref={lineMatRef}
                vertexShader={introLineVertexShader}
                fragmentShader={introLineFragmentShader}
                uniforms={{
                  uTime: { value: 0 },
                  uStart: { value: -1000 },
                  uDuration: { value: INTRO_IGNITE_DURATION },
                }}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
                toneMapped={false}
              />
            </lineSegments>
          )}
        </group>
      </group>

      {/* Comet spark riding the Bézier chain, plus the completion pulse ring. */}
      <sprite ref={sparkRef} visible={false} scale={[3.4, 3.4, 1]}>
        <spriteMaterial
          map={glowTexture}
          color={CONFIG.colors.white}
          transparent
          opacity={0.95}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </sprite>
      <mesh ref={pulseRef} visible={false} position={INTRO_FIGURE_POSITION}>
        <ringGeometry args={[1, 1.05, 64]} />
        <meshBasicMaterial
          color={CONFIG.colors.ice}
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
};

// --- Cinematic intro camera ---
type IntroCamSave = { pos: THREE.Vector3; look: THREE.Vector3; fov: number };
type IntroCamKey = { t: number; pos: [number, number, number]; look: [number, number, number]; fov: number };
type ControlsLike = { enabled: boolean; target: THREE.Vector3; update: () => void };

// Shot list: wide establish → drift with the comet → hard push-in on the
// finished figure → blast recoil with an FOV punch → tilt down to the
// condensing tree → final hero push-in → breathe back out to the resting
// view. First/last keys come from the captured camera state, so the handoff
// to OrbitControls is always seamless (even mid-replay from an odd angle).
const buildIntroCamKeys = (s: IntroCamSave): IntroCamKey[] => {
  const p0: [number, number, number] = [s.pos.x, s.pos.y, s.pos.z];
  const l0: [number, number, number] = [s.look.x, s.look.y, s.look.z];
  const f0 = s.fov;
  const fy = INTRO_FIGURE_WORLD_Y;
  return [
    { t: 0, pos: p0, look: l0, fov: f0 },
    { t: 1.1, pos: [9, fy + 2, 41], look: [0, fy, 0], fov: f0 },
    { t: 2.2, pos: [-7, fy + 1, 33], look: [0, fy, 0], fov: f0 },
    { t: 3.4, pos: [4, fy + 0.3, 26.5], look: [0, fy, 0], fov: f0 },
    { t: 4.55, pos: [0, fy, 17.5], look: [0, fy, 0], fov: f0 - 2 },
    { t: 5.2, pos: [0, fy + 3.4, 27], look: [0, fy, 0], fov: f0 + 8 },
    { t: 7.2, pos: [0, 8.2, 25], look: [0, 6.4, 0], fov: f0 + 2 },
    { t: 7.95, pos: [0, 7.4, 19.5], look: [0, 6.8, 0], fov: f0 - 2 },
    { t: 8.95, pos: p0, look: l0, fov: f0 },
  ];
};

const IntroCameraRig = () => {
  const camera = useThree(state => state.camera);
  const controls = useThree(state => state.controls) as unknown as ControlsLike | null;

  const clockStartRef = useRef(-1);
  const savedRef = useRef<IntroCamSave | null>(null);
  const keysRef = useRef<IntroCamKey[]>([]);
  const controlsRef = useRef<ControlsLike | null>(null);
  controlsRef.current = controls;

  // Give control back the moment the intro ends — natural completion or the
  // skip button — restoring exactly the view the camera was captured in.
  useEffect(() => {
    const c = controlsRef.current;
    if (c) c.enabled = false;
    return () => {
      const persp = camera as THREE.PerspectiveCamera;
      const s = savedRef.current;
      if (s) {
        camera.position.copy(s.pos);
        camera.lookAt(s.look);
        persp.fov = s.fov;
        persp.updateProjectionMatrix();
      }
      if (c) {
        c.target.copy(s ? s.look : new THREE.Vector3());
        c.enabled = true;
        c.update();
      }
    };
  }, [camera, controls]);

  useFrame((rootState) => {
    const persp = camera as THREE.PerspectiveCamera;
    if (clockStartRef.current < 0) {
      clockStartRef.current = rootState.clock.elapsedTime;
      const c = controlsRef.current;
      savedRef.current = {
        pos: camera.position.clone(),
        look: c ? c.target.clone() : new THREE.Vector3(0, 0, 0),
        fov: persp.fov,
      };
      keysRef.current = buildIntroCamKeys(savedRef.current);
      if (c) c.enabled = false;
    }
    const keys = keysRef.current;
    if (!keys.length) return;
    const t = rootState.clock.elapsedTime - clockStartRef.current;

    // Per-segment smoothstep between keyframes; hold on the last key.
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const u = THREE.MathUtils.clamp((t - a.t) / Math.max(1e-4, b.t - a.t), 0, 1);
    const e = u * u * (3 - 2 * u);

    let px = a.pos[0] + (b.pos[0] - a.pos[0]) * e;
    let py = a.pos[1] + (b.pos[1] - a.pos[1]) * e;
    const pz = a.pos[2] + (b.pos[2] - a.pos[2]) * e;
    let lx = a.look[0] + (b.look[0] - a.look[0]) * e;
    let ly = a.look[1] + (b.look[1] - a.look[1]) * e;
    let lz = a.look[2] + (b.look[2] - a.look[2]) * e;
    const fov = a.fov + (b.fov - a.fov) * e;

    // While the comet tours the figure, lean the gaze toward it.
    const bias = 0.26 * introSstep(t, 0.5, 1.0) * (1 - introSstep(t, 2.85, 3.3));
    if (bias > 0) {
      lx += (introCometProbe.x - lx) * bias;
      ly += (introCometProbe.y - ly) * bias;
      lz += (introCometProbe.z - lz) * bias;
    }

    // Blast shake, decaying quickly after the burst.
    if (t > 4.6 && t < 6.8) {
      const shake = Math.exp(-(t - 4.6) * 2.6) * 0.5;
      px += shake * Math.sin(t * 47.3);
      py += shake * Math.sin(t * 39.1 + 1.7);
    }

    camera.position.set(px, py, pz);
    camera.lookAt(lx, ly, lz);
    persp.fov = fov;
    persp.updateProjectionMatrix();

    // Dev-only camera probe for automated verification; stripped from builds.
    if (import.meta.env.DEV) {
      const probeHost = window as typeof window & { __introCamProbe?: number[][] };
      if (probeHost.__introCamProbe && probeHost.__introCamProbe.length < 400) {
        probeHost.__introCamProbe.push([t, px, py, pz, fov]);
      }
    }
  });

  return null;
};

// --- Main Scene Experience ---
type SceneState = 'CHAOS' | 'FORMED';

type ExperienceProps = {
  sceneState: SceneState;
  introActive: boolean;
  treeVisible: boolean;
  imageData: ParticleImageData | null;
  photoOpen: boolean;
  palette: PhotoPalette;
  constellationId: string;
  onGiftToggle: () => void;
  onIntroCondense: () => void;
  onIntroComplete: () => void;
};

// How far the tree body recedes while a particle photo is on display,
// so bottom branches never poke in front of the photo plane (z = 8).
const TREE_REcede_Z = -5.2;

// Post-processing is the heaviest pass; keep it off on narrow/low-end screens.
const ENABLE_BLOOM = typeof window !== 'undefined' && window.innerWidth >= 760;

const Experience = ({
  sceneState,
  introActive,
  treeVisible,
  imageData,
  photoOpen,
  palette,
  constellationId,
  onGiftToggle,
  onIntroCondense,
  onIntroComplete,
}: ExperienceProps) => {
  const haloTexture = useMemo(createIceGlowTexture, []);
  const treeShiftRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!treeShiftRef.current) return;
    treeShiftRef.current.position.z = MathUtils.damp(
      treeShiftRef.current.position.z,
      photoOpen ? TREE_REcede_Z : 0,
      2.6,
      Math.min(delta, 0.08),
    );
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 7, 64]} fov={42} />
      <OrbitControls
        makeDefault
        enablePan={false}
        enableZoom={true}
        minDistance={30}
        maxDistance={120}
        autoRotate={sceneState === 'FORMED' && !photoOpen}
        autoRotateSpeed={0.3}
        maxPolarAngle={Math.PI / 1.7}
      />

      <color attach="background" args={['#03111F']} />
      <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />

      <ambientLight intensity={0.55} color="#164E63" />
      <pointLight position={[30, 30, 30]} intensity={100} color={CONFIG.colors.glow} />
      <pointLight position={[-30, 10, -30]} intensity={65} color={CONFIG.colors.blue} />
      <pointLight position={[0, -20, 10]} intensity={35} color={CONFIG.colors.white} />

      <group position={[0, 1.4, 0]}>
        {introActive && <IntroSequence onCondense={onIntroCondense} onComplete={onIntroComplete} constellationId={constellationId} />}
        <group visible={treeVisible}>
          {/* Tree body: dims and recedes while the photo is open. */}
          <group ref={treeShiftRef}>
            <sprite position={[0, 1, -9]} scale={[39, 39, 1]}>
              <spriteMaterial
                map={haloTexture}
                color={CONFIG.colors.blue}
                transparent
                opacity={0.13}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
              />
            </sprite>
            <Foliage state={sceneState} dimmed={photoOpen} />
            <ChristmasElements state={sceneState} dimmed={photoOpen} />
            <FairyLights state={sceneState} dimmed={photoOpen} />
            <Sparkles count={900} scale={50} size={4} speed={0.32} opacity={0.28} color={CONFIG.colors.silver} />
          </group>
          {/* Photo and gift stay in front, unaffected by the shift. */}
          {imageData && <PhotoParticles key={imageData.id} data={imageData} open={photoOpen} palette={palette} constellationId={constellationId} />}
          <GiftTopper active={!introActive} hasPhoto={Boolean(imageData)} photoOpen={photoOpen} onToggle={onGiftToggle} />
        </group>
      </group>

      {/* Hand the camera to the cinematic rig for the whole intro. */}
      {introActive && <IntroCameraRig />}

      {ENABLE_BLOOM && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur intensity={0.65} luminanceThreshold={0.52} luminanceSmoothing={0.25} />
          <Vignette offset={0.22} darkness={0.5} />
        </EffectComposer>
      )}
    </>
  );
};

// --- Greeting text assembled particle by particle ---
const ParticleGreeting = ({ customText, runId }: { customText: string; runId: number }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let particles: Array<{
      x: number; y: number; startX: number; startY: number;
      delay: number; duration: number; size: number; phase: number; custom: boolean;
    }> = [];
    const startedAt = performance.now();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const buildParticles = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (width < 10 || height < 10) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = Math.round(width);
      sampleCanvas.height = Math.round(height);
      const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true });
      if (!sampleContext) return;

      const englishSize = Math.max(20, Math.min(42, width * 0.046, height * 0.3));
      const customSize = Math.max(14, Math.min(20, width * 0.019, height * 0.13));
      sampleContext.fillStyle = '#FFFFFF';
      sampleContext.textAlign = 'center';
      sampleContext.textBaseline = 'middle';
      sampleContext.font = `700 ${englishSize}px Georgia, "Times New Roman", serif`;
      sampleContext.fillText('MERRY CHRISTMAS', width / 2, height * 0.31, width * 0.94);
      sampleContext.font = `500 ${customSize}px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif`;
      sampleContext.fillText(customText, width / 2, height * 0.73, width * 0.9);

      const image = sampleContext.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
      // Sample every painted pixel: dense enough to keep both English and Chinese legible.
      const step = 1;
      const nextParticles: typeof particles = [];

      for (let y = 0; y < sampleCanvas.height; y += step) {
        for (let x = 0; x < sampleCanvas.width; x += step) {
          if (image[(y * sampleCanvas.width + x) * 4 + 3] < 110) continue;
          const isCustom = y > height * 0.52;
          nextParticles.push({
            x,
            y,
            startX: width / 2 + (Math.random() - 0.5) * width * 0.85,
            startY: height / 2 + (Math.random() - 0.5) * height * 1.2,
            delay: reduceMotion ? 0 : Math.random() * 1.45,
            duration: reduceMotion ? 0.05 : 1.8 + Math.random() * 0.65,
            size: 0.48 + Math.random() * 0.58,
            phase: Math.random() * Math.PI * 2,
            custom: isCustom,
          });
        }
      }
      particles = nextParticles;
    };

    const render = (now: number) => {
      const elapsed = (now - startedAt) / 1000;
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = 'lighter';

      for (const particle of particles) {
        const progress = MathUtils.clamp((elapsed - particle.delay) / particle.duration, 0, 1);
        if (progress <= 0) continue;
        const ease = 1 - Math.pow(1 - progress, 3);
        const x = particle.startX + (particle.x - particle.startX) * ease;
        const y = particle.startY + (particle.y - particle.startY) * ease;
        const twinkle = 0.84 + Math.sin(now * 0.0018 + particle.phase) * 0.16;

        context.globalAlpha = ease * twinkle;
        context.fillStyle = particle.custom ? '#BAE6FD' : '#F0FBFF';
        context.beginPath();
        context.arc(x, y, particle.size, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      frame = requestAnimationFrame(render);
    };

    buildParticles();
    frame = requestAnimationFrame(render);
    const observer = new ResizeObserver(buildParticles);
    observer.observe(canvas);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [customText, runId]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={`Merry Christmas，${customText}`}
      role="img"
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  );
};

// --- App Entry ---
const DEFAULT_GREETING = '愿每一个心愿，都如星光般闪耀';

const glassPanelStyle: CSSProperties = {
  background: 'linear-gradient(145deg, rgba(8, 38, 61, 0.82), rgba(3, 17, 31, 0.72))',
  border: '1px solid rgba(125, 211, 252, 0.28)',
  boxShadow: '0 12px 40px rgba(0, 8, 20, 0.35), inset 0 1px rgba(224, 247, 255, 0.08)',
  backdropFilter: 'blur(14px)',
  borderRadius: 14,
};

const controlButtonStyle: CSSProperties = {
  padding: '9px 12px',
  backgroundColor: 'rgba(3, 17, 31, 0.55)',
  border: '1px solid rgba(165, 238, 255, 0.4)',
  borderRadius: 8,
  color: '#A5EEFF',
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: '0.06em',
  cursor: 'pointer',
};

export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<SceneState>('CHAOS');
  const [introRunId, setIntroRunId] = useState(0);
  const [introActive, setIntroActive] = useState(true);
  const [introStage, setIntroStage] = useState('星座 · 点燃');
  const [treeVisible, setTreeVisible] = useState(false);
  const [greetingActive, setGreetingActive] = useState(false);
  const [customText, setCustomText] = useState(DEFAULT_GREETING);
  const [draftText, setDraftText] = useState(DEFAULT_GREETING);
  const [panelOpen, setPanelOpen] = useState(true);
  const [imageData, setImageData] = useState<ParticleImageData | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [palette, setPalette] = useState<PhotoPalette>('original');
  const [constellationId, setConstellationId] = useState<string>(DEFAULT_CONSTELLATION_ID);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [giftHintVisible, setGiftHintVisible] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const giftHintTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 760px)');
    const syncPanel = () => setPanelOpen(!query.matches);
    syncPanel();
    query.addEventListener('change', syncPanel);
    return () => query.removeEventListener('change', syncPanel);
  }, []);

  useEffect(() => () => window.clearTimeout(giftHintTimerRef.current), []);

  const handleIntroCondense = () => {
    setTreeVisible(true);
    setSceneState('FORMED');
    setGreetingActive(true);
    setIntroStage('星云 · 凝聚成树');
  };

  const handleIntroComplete = () => {
    setIntroActive(false);
    setIntroStage('');
    // Even when a photo is uploaded it stays folded after the intro —
    // clicking the gift box is what unveils it.
    setPhotoOpen(false);
  };

  const replayIntro = () => {
    // Collapse the control panel so the replayed intro stays unobstructed.
    setPanelOpen(false);
    setPhotoOpen(false);
    setIntroRunId(id => id + 1);
    setIntroActive(true);
    setIntroStage('星座 · 点燃');
    setTreeVisible(false);
    setGreetingActive(false);
    setSceneState('CHAOS');
  };

  const skipIntro = () => {
    handleIntroCondense();
    handleIntroComplete();
  };

  const handleGiftToggle = () => {
    if (!imageData) {
      // No photo yet: the gift only plays its elastic squeeze, so just remind
      // the user where to upload instead of hijacking the click with a dialog.
      setGiftHintVisible(true);
      window.clearTimeout(giftHintTimerRef.current);
      giftHintTimerRef.current = window.setTimeout(() => setGiftHintVisible(false), 4000);
      return;
    }
    setPhotoOpen(open => !open);
  };

  const togglePalette = () => {
    setPalette(palette => (palette === 'original' ? 'ice' : 'original'));
  };

  const handleImageSelection = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploading(true);
    setUploadError('');
    try {
      const data = await imageToParticles(file);
      setImageData(data);
      // During the intro the photo stays folded away; the gift box unveils
      // it afterwards. Otherwise open right away as upload feedback.
      setPhotoOpen(!introActive);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : '图片处理失败，请重试。');
    } finally {
      setUploading(false);
    }
  };

  const removeImage = () => {
    setImageData(null);
    setPhotoOpen(false);
    setPalette('original');
    setUploadError('');
  };

  const submitGreeting = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const nextText = draftText.trim();
    if (!nextText) return;
    setCustomText(nextText);
    replayIntro();
  };

  return (
    <div style={{ width: '100vw', height: '100vh', background: 'radial-gradient(circle at 50% 35%, #0B3553 0%, #061D31 42%, #020817 100%)', position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows>
            <Experience
              sceneState={sceneState}
              introActive={introActive}
              treeVisible={treeVisible}
              imageData={imageData}
              photoOpen={photoOpen}
              palette={palette}
              constellationId={constellationId}
              onGiftToggle={handleGiftToggle}
              onIntroCondense={handleIntroCondense}
              onIntroComplete={handleIntroComplete}
            />
        </Canvas>
      </div>

      {/* Top-left scene information */}
      <div className="scene-stats" style={{ position: 'absolute', top: 28, left: 32, zIndex: 10, color: '#6E93AA', fontFamily: 'sans-serif', userSelect: 'none', pointerEvents: 'none' }}>
        <p style={{ margin: '0 0 14px', color: '#A5EEFF', fontSize: 11, letterSpacing: '0.28em' }}>ICE &amp; LIGHT</p>
        <p style={{ margin: 0, fontSize: 23, lineHeight: 1.2, color: '#5FD4F3', fontWeight: 700 }}>
          {(CONFIG.counts.foliage / 1000).toFixed(0)}K <span style={{ fontSize: 10, color: '#6E93AA', fontWeight: 400, letterSpacing: '0.12em' }}>ICE CRYSTALS</span>
        </p>
        <p style={{ margin: '7px 0 0', fontSize: 11, letterSpacing: '0.12em' }}>{TREE_TIERS} LAYERS · WINTER PINE</p>
      </div>

      {/* Reserved bottom area for particle greeting */}
      <div className="greeting-stage" style={{ position: 'absolute', left: '50%', bottom: 12, transform: 'translateX(-50%)', width: 'min(1120px, 92vw)', height: 176, zIndex: 8, pointerEvents: 'none' }}>
        {greetingActive && <ParticleGreeting key={introRunId} customText={customText} runId={introRunId} />}
      </div>

      {/* Custom greeting + replay controls */}
      <form className={`greeting-panel ${panelOpen ? 'panel-open' : 'panel-collapsed'}`} onSubmit={submitGreeting} style={{ ...glassPanelStyle, position: 'absolute', top: 24, right: 28, zIndex: 20, width: 264, padding: 17 }}>
        <button
          type="button"
          className="panel-toggle"
          onClick={() => setPanelOpen(open => !open)}
          aria-expanded={panelOpen}
          aria-label={panelOpen ? '收起控制面板' : '展开控制面板'}
          title={panelOpen ? '收起控制面板' : '展开控制面板'}
        >
          <span className="panel-triangle" aria-hidden="true" />
        </button>
        <div className="panel-content">
        <label htmlFor="custom-greeting" style={{ display: 'block', marginBottom: 9, color: '#E0F7FF', fontSize: 12, fontWeight: 600, letterSpacing: '0.08em' }}>
          自定义圣诞祝福
        </label>
        <input
          id="custom-greeting"
          value={draftText}
          onChange={event => setDraftText(event.target.value)}
          maxLength={32}
          required
          placeholder="输入想说的话"
          style={{ width: '100%', padding: '10px 11px', borderRadius: 8, border: '1px solid rgba(125, 211, 252, 0.3)', outline: 'none', background: 'rgba(2, 8, 23, 0.58)', color: '#F0FBFF', fontSize: 13 }}
        />
        <button type="submit" style={{ ...controlButtonStyle, width: '100%', marginTop: 10, padding: '10px 12px', background: 'rgba(56, 189, 248, 0.18)', borderColor: 'rgba(165, 238, 255, 0.65)', color: '#E0F7FF' }}>
          确定并重播开场
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleImageSelection}
          style={{ display: 'none' }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          style={{ ...controlButtonStyle, width: '100%', marginTop: 9, opacity: uploading ? 0.6 : 1 }}
        >
          {uploading ? '正在解析图片像素…' : imageData ? '更换粒子图片' : '上传图片生成粒子照片'}
        </button>
        <label
          htmlFor="constellation-select"
          style={{ display: 'block', margin: '9px 0 6px', color: '#E0F7FF', fontSize: 12, fontWeight: 600, letterSpacing: '0.08em' }}
        >
          星座图样
        </label>
        <select
          id="constellation-select"
          value={constellationId}
          onChange={event => setConstellationId(event.target.value)}
          style={{ width: '100%', padding: '10px 11px', borderRadius: 8, border: '1px solid rgba(125, 211, 252, 0.3)', outline: 'none', background: 'rgba(2, 8, 23, 0.58)', color: '#F0FBFF', fontSize: 13, cursor: 'pointer' }}
        >
          <option value={RANDOM_CHAIN_ID}>随机星链 ✨</option>
          {CONSTELLATIONS.map(c => (
            <option key={c.id} value={c.id}>{c.zh} {c.glyph}</option>
          ))}
        </select>
        {imageData && (
          <>
            <button
              type="button"
              onClick={togglePalette}
              style={{ ...controlButtonStyle, width: '100%', marginTop: 9 }}
            >
              {palette === 'original' ? '配色：原图色 → 切换冰蓝' : '配色：冰蓝化 → 恢复原色'}
            </button>
            <div style={{ display: 'flex', gap: 8, marginTop: 9 }}>
              <button type="button" onClick={() => setPhotoOpen(open => !open)} style={{ ...controlButtonStyle, flex: 1 }}>
                {photoOpen ? '收起照片' : '展开照片'}
              </button>
              <button type="button" onClick={removeImage} style={{ ...controlButtonStyle, flex: 1 }}>
                移除图片
              </button>
            </div>
          </>
        )}
        {uploadError && (
          <p role="alert" style={{ margin: '9px 0 0', color: '#FCA5A5', fontSize: 11, lineHeight: 1.5 }}>
            {uploadError}
          </p>
        )}
        <p style={{ margin: '9px 0 0', color: '#6E93AA', fontSize: 10, lineHeight: 1.5 }}>
          {imageData ? `已生成 ${imageData.count.toLocaleString()} 颗粒子 · 点击树顶礼盒展开/收起` : '图片仅在本地处理 · 点击树顶礼盒也可上传'}
        </p>
        <button
          type="button"
          disabled={introActive || !treeVisible}
          onClick={() => setSceneState(state => state === 'CHAOS' ? 'FORMED' : 'CHAOS')}
          style={{ ...controlButtonStyle, width: '100%', marginTop: 9, opacity: introActive ? 0.45 : 1, cursor: introActive ? 'wait' : 'pointer' }}
        >
          {sceneState === 'CHAOS' ? '凝聚圣诞树' : '散开星云'}
        </button>
        </div>
      </form>

      {introActive && (
        <>
          {/* Cinematic letterbox for the ignition act; fades out for the reveal. */}
          <div
            aria-hidden="true"
            className={introStage === '星座 · 点燃' ? 'intro-bar intro-bar-top' : 'intro-bar intro-bar-top intro-bar-out'}
          />
          <div
            aria-hidden="true"
            className={introStage === '星座 · 点燃' ? 'intro-bar intro-bar-bottom' : 'intro-bar intro-bar-bottom intro-bar-out'}
          />
          <div style={{ position: 'absolute', top: 28, left: '50%', transform: 'translateX(-50%)', zIndex: 10, color: 'rgba(165, 238, 255, 0.72)', fontSize: 11, letterSpacing: '0.22em', pointerEvents: 'none', whiteSpace: 'nowrap' }}>
            {introStage}
          </div>
          <button type="button" onClick={skipIntro} style={{ ...controlButtonStyle, position: 'absolute', top: 57, left: '50%', transform: 'translateX(-50%)', zIndex: 20, fontSize: 11, padding: '6px 13px' }}>
            跳过开场 →
          </button>
        </>
      )}

      {/* Hint shown when the gift is clicked before any photo was uploaded */}
      <div
        role="status"
        style={{
          ...glassPanelStyle,
          position: 'absolute',
          top: 96,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 30,
          padding: '10px 18px',
          fontSize: 12,
          letterSpacing: '0.04em',
          color: '#E0F7FF',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          opacity: giftHintVisible ? 1 : 0,
          transition: 'opacity 0.35s ease',
        }}
      >
        🎁 点击右上角「上传图片」，生成属于你的粒子相册
      </div>
    </div>
  );
}