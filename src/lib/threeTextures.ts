import * as THREE from 'three';

export const createIceGlowTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(224, 247, 255, 0.95)');
  gradient.addColorStop(0.22, 'rgba(125, 211, 252, 0.55)');
  gradient.addColorStop(0.55, 'rgba(56, 189, 248, 0.16)');
  gradient.addColorStop(1, 'rgba(56, 189, 248, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};
