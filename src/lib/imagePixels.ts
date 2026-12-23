export type ParticleImageData = {
  id: string;
  positions: Float32Array;
  /** 原图色 + 少量冰蓝高光（默认配色） */
  colors: Float32Array;
  /** 冰蓝化配色（单色系，与 colors 一一对应） */
  colorsIce: Float32Array;
  sizes: Float32Array;
  count: number;
  aspect: number;
  width: number;
  height: number;
};

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_SAMPLE_EDGE = 280;
const TARGET_PARTICLE_COUNT = 18000;

const loadImage = (file: File): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    URL.revokeObjectURL(url);
    resolve(image);
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    reject(new Error('图片读取失败，请换一张 JPG、PNG 或 WebP 图片。'));
  };
  image.src = url;
});

/**
 * Draw an uploaded image to an offscreen canvas and sample its RGBA pixels.
 * The returned X/Y coordinates are normalized to a 1-unit-high image plane.
 */
export const imageToParticles = async (file: File): Promise<ParticleImageData> => {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片文件。');
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('图片不能超过 10 MB。');
  }

  const image = await loadImage(file);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) throw new Error('无法读取这张图片的尺寸。');

  const scale = Math.min(1, MAX_SAMPLE_EDGE / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('当前浏览器不支持 Canvas 像素读取。');

  context.clearRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;

  type Candidate = { x: number; y: number; r: number; g: number; b: number; brightness: number };
  const candidates: Candidate[] = [];
  // Full-resolution luminance map so edge detection works across the whole image.
  const brightnessMap = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const alpha = pixels[index + 3];
      if (alpha < 55) continue;

      const r = pixels[index] / 255;
      const g = pixels[index + 1] / 255;
      const b = pixels[index + 2] / 255;
      const brightness = r * 0.2126 + g * 0.7152 + b * 0.0722;
      // Preserve dark details, but discard nearly invisible transparent edge noise.
      if (alpha < 150 && brightness < 0.08) continue;
      brightnessMap[y * width + x] = brightness;
      candidates.push({ x, y, r, g, b, brightness });
    }
  }

  if (candidates.length === 0) {
    throw new Error('这张图片没有可生成粒子的可见像素，请换一张。');
  }

  // Sobel magnitude highlights silhouettes and strong details; the sampled
  // pixels along them turn into brighter, larger "frost etching" crystals.
  const luminanceAt = (x: number, y: number) => {
    const xi = x < 0 ? 0 : x >= width ? width - 1 : x;
    const yi = y < 0 ? 0 : y >= height ? height - 1 : y;
    return brightnessMap[yi * width + xi];
  };
  const edgeStrength = (x: number, y: number) => {
    const tl = luminanceAt(x - 1, y - 1); const tc = luminanceAt(x, y - 1); const tr = luminanceAt(x + 1, y - 1);
    const ml = luminanceAt(x - 1, y); const mr = luminanceAt(x + 1, y);
    const bl = luminanceAt(x - 1, y + 1); const bc = luminanceAt(x, y + 1); const br = luminanceAt(x + 1, y + 1);
    const gx = tl + 2 * ml + bl - tr - 2 * mr - br;
    const gy = tl + 2 * tc + tr - bl - 2 * bc - br;
    return Math.min(1, Math.sqrt(gx * gx + gy * gy) * 2.4);
  };

  let selected = candidates;
  if (candidates.length > TARGET_PARTICLE_COUNT) {
    const stride = candidates.length / TARGET_PARTICLE_COUNT;
    selected = Array.from({ length: TARGET_PARTICLE_COUNT }, (_, i) => candidates[Math.floor(i * stride)]);
  }

  const count = selected.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const colorsIce = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  selected.forEach((pixel, i) => {
    const i3 = i * 3;
    const edge = edgeStrength(pixel.x, pixel.y);
    positions[i3] = (pixel.x / Math.max(1, width - 1) - 0.5) * (width / height);
    positions[i3 + 1] = -(pixel.y / Math.max(1, height - 1) - 0.5);
    // Luminosity, edges and a little randomness create a tactile, layered relief.
    positions[i3 + 2] = pixel.brightness * 0.16 + edge * 0.06 + Math.random() * 0.035;

    // Keep the source colors; edges frost over toward icy white.
    const iceMix = pixel.brightness * 0.12;
    const frost = edge * 0.55;
    colors[i3] = (pixel.r * (1 - iceMix) + 0.65 * iceMix) * (1 - frost) + 0.93 * frost;
    colors[i3 + 1] = (pixel.g * (1 - iceMix) + 0.9 * iceMix) * (1 - frost) + 0.985 * frost;
    colors[i3 + 2] = (pixel.b * (1 - iceMix) + 1.0 * iceMix) * (1 - frost) + 1.0 * frost;

    // Icy monochrome variant: luminance mapped onto the #38BDF8 → #F0FBFF ramp,
    // keeping a whisper of the original chroma for depth.
    const t = Math.min(1, pixel.brightness * 1.25);
    colorsIce[i3] = pixel.r * 0.12 + (0.22 + t * 0.72) * 0.88;
    colorsIce[i3 + 1] = pixel.g * 0.12 + (0.74 + t * 0.24) * 0.88;
    colorsIce[i3 + 2] = pixel.b * 0.12 + (0.97 + t * 0.03) * 0.88;
    const iceFrost = edge * 0.4;
    colorsIce[i3] = colorsIce[i3] * (1 - iceFrost) + 0.94 * iceFrost;
    colorsIce[i3 + 1] = colorsIce[i3 + 1] * (1 - iceFrost) + 0.995 * iceFrost;
    colorsIce[i3 + 2] = colorsIce[i3 + 2] * (1 - iceFrost) + 1.0 * iceFrost;
    sizes[i] = 0.72 + Math.random() * 0.62 + edge * 0.55;
  });

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    positions,
    colors,
    colorsIce,
    sizes,
    count,
    aspect: width / height,
    width,
    height,
  };
};
