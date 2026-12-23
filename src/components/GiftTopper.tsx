import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createIceGlowTexture } from '../lib/threeTextures';

type GiftTopperProps = {
  active: boolean;
  hasPhoto: boolean;
  photoOpen: boolean;
  onToggle: () => void;
};

const BURST_COUNT = 150;

export const GiftTopper = ({ active, hasPhoto, photoOpen, onToggle }: GiftTopperProps) => {
  const groupRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.Sprite>(null);
  const burstRef = useRef<THREE.Points>(null);
  const hoveredRef = useRef(false);
  const hoverScaleRef = useRef(1);
  const revealScaleRef = useRef(0);
  const clickAgeRef = useRef(10);
  const starY = 14.3;
  const glowTexture = useMemo(createIceGlowTexture, []);

  const burst = useMemo(() => {
    const positions = new Float32Array(BURST_COUNT * 3);
    const velocities = new Float32Array(BURST_COUNT * 3);
    const life = new Float32Array(BURST_COUNT);
    for (let i = 0; i < BURST_COUNT; i++) positions[i * 3 + 1] = -999;
    return { positions, velocities, life, cursor: 0 };
  }, []);

  useEffect(() => () => {
    document.body.style.cursor = '';
  }, []);

  const emitBurst = () => {
    for (let n = 0; n < 46; n++) {
      const i = burst.cursor;
      burst.cursor = (burst.cursor + 1) % BURST_COUNT;
      const i3 = i * 3;
      burst.positions[i3] = (Math.random() - 0.5) * 1.2;
      burst.positions[i3 + 1] = 0.5 + (Math.random() - 0.5) * 0.8;
      burst.positions[i3 + 2] = (Math.random() - 0.5) * 1.2;
      burst.velocities[i3] = (Math.random() - 0.5) * 4.2;
      burst.velocities[i3 + 1] = 1.2 + Math.random() * 3.2;
      burst.velocities[i3 + 2] = (Math.random() - 0.5) * 4.2;
      burst.life[i] = 0.65 + Math.random() * 0.65;
    }
  };

  const activate = () => {
    clickAgeRef.current = 0;
    emitBurst();
    onToggle();
  };

  useFrame((rootState, delta) => {
    const dt = Math.min(delta, 0.05);
    const time = rootState.clock.elapsedTime;
    const group = groupRef.current;
    if (!group) return;

    revealScaleRef.current = THREE.MathUtils.damp(revealScaleRef.current, active ? 1 : 0, 4, dt);
    hoverScaleRef.current = THREE.MathUtils.damp(hoverScaleRef.current, hoveredRef.current ? 1.13 : 1, 9, dt);
    clickAgeRef.current += dt;

    let clickScale = 1;
    const age = clickAgeRef.current;
    if (age < 0.16) {
      clickScale = 1 - Math.sin((age / 0.16) * Math.PI) * 0.24;
    } else if (age < 1.1) {
      clickScale += Math.exp(-(age - 0.16) * 4.5) * Math.sin((age - 0.16) * 20) * 0.14;
    }

    group.scale.setScalar(Math.max(0.0001, revealScaleRef.current * hoverScaleRef.current * clickScale));
    group.rotation.y = THREE.MathUtils.damp(group.rotation.y, Math.sin(time * 0.7) * 0.16 + (photoOpen ? -0.2 : 0), 3, dt);
    group.position.y = starY + Math.sin(time * 1.2) * 0.1;

    if (glowRef.current) {
      (glowRef.current.material as THREE.SpriteMaterial).opacity = 0.24 + (hasPhoto ? 0.035 : 0) + (hoveredRef.current ? 0.12 : 0);
    }

    for (let i = 0; i < BURST_COUNT; i++) {
      if (burst.life[i] <= 0) continue;
      const i3 = i * 3;
      burst.life[i] -= dt;
      if (burst.life[i] <= 0) {
        burst.positions[i3 + 1] = -999;
        continue;
      }
      burst.velocities[i3 + 1] -= dt * 2.4;
      burst.positions[i3] += burst.velocities[i3] * dt;
      burst.positions[i3 + 1] += burst.velocities[i3 + 1] * dt;
      burst.positions[i3 + 2] += burst.velocities[i3 + 2] * dt;
    }
    if (burstRef.current) {
      (burstRef.current.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
  });

  const setHover = (value: boolean) => {
    hoveredRef.current = value;
    document.body.style.cursor = value ? 'pointer' : '';
  };

  return (
    <group ref={groupRef} position={[0, starY, 0]}>
      <pointLight intensity={17} distance={17} decay={2} color="#A5EEFF" />
      <sprite ref={glowRef} scale={[5.8, 5.8, 1]}>
        <spriteMaterial
          map={glowTexture}
          color="#7DD3FC"
          transparent
          opacity={0.26}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </sprite>

      {/* Box body */}
      <mesh castShadow>
        <boxGeometry args={[1.65, 1.35, 1.65]} />
        <meshStandardMaterial color="#7DD3FC" emissive="#38BDF8" emissiveIntensity={0.55} roughness={0.2} metalness={0.28} />
      </mesh>
      <mesh position={[0, 0.77, 0]} castShadow>
        <boxGeometry args={[1.86, 0.28, 1.86]} />
        <meshStandardMaterial color="#C9F3FF" emissive="#7DD3FC" emissiveIntensity={0.5} roughness={0.18} metalness={0.25} />
      </mesh>

      {/* Vertical ribbons */}
      {[-0.837, 0.837].map(z => (
        <mesh key={`front-back-${z}`} position={[0, -0.03, z]}>
          <boxGeometry args={[0.27, 1.34, 0.035]} />
          <meshStandardMaterial color="#E6F8FF" emissive="#7DD3FC" emissiveIntensity={0.38} roughness={0.25} metalness={0.2} />
        </mesh>
      ))}
      {[-0.837, 0.837].map(x => (
        <mesh key={`side-${x}`} position={[x, -0.03, 0]}>
          <boxGeometry args={[0.035, 1.34, 0.27]} />
          <meshStandardMaterial color="#BAE6FD" emissive="#38BDF8" emissiveIntensity={0.32} roughness={0.25} metalness={0.2} />
        </mesh>
      ))}

      {/* Lid ribbons */}
      <mesh position={[0, 0.78, 0]}>
        <boxGeometry args={[0.29, 0.31, 1.89]} />
        <meshStandardMaterial color="#F0FBFF" emissive="#7DD3FC" emissiveIntensity={0.4} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.78, 0]}>
        <boxGeometry args={[1.89, 0.31, 0.29]} />
        <meshStandardMaterial color="#BAE6FD" emissive="#38BDF8" emissiveIntensity={0.35} roughness={0.2} />
      </mesh>

      {/* Bow */}
      <mesh position={[-0.34, 1.08, 0]} rotation={[0.08, 0.18, 0.42]} scale={[1.25, 0.68, 0.58]}>
        <torusGeometry args={[0.34, 0.085, 10, 28]} />
        <meshStandardMaterial color="#E0F7FF" emissive="#7DD3FC" emissiveIntensity={0.42} roughness={0.18} metalness={0.25} />
      </mesh>
      <mesh position={[0.34, 1.08, 0]} rotation={[0.08, -0.18, -0.42]} scale={[1.25, 0.68, 0.58]}>
        <torusGeometry args={[0.34, 0.085, 10, 28]} />
        <meshStandardMaterial color="#E0F7FF" emissive="#7DD3FC" emissiveIntensity={0.42} roughness={0.18} metalness={0.25} />
      </mesh>
      <mesh position={[0, 1.06, 0.04]}>
        <sphereGeometry args={[0.17, 18, 18]} />
        <meshStandardMaterial color="#F4FCFF" emissive="#A5EEFF" emissiveIntensity={0.5} roughness={0.16} />
      </mesh>

      <points ref={burstRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[burst.positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={glowTexture}
          color="#C9F3FF"
          size={0.19}
          transparent
          opacity={0.9}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
        />
      </points>

      {/* Generous invisible hit area; delta prevents orbit-drag clicks. */}
      <mesh
        position={[0, 0.35, 0]}
        onPointerOver={event => { event.stopPropagation(); setHover(true); }}
        onPointerOut={() => setHover(false)}
        onClick={event => {
          event.stopPropagation();
          // delta = pointer travel in px; large values mean the user was orbiting.
          if (event.delta > 6) return;
          activate();
        }}
      >
        <boxGeometry args={[2.9, 2.6, 2.9]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
    </group>
  );
};
