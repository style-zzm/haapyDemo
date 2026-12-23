export type ConstellationDef = {
  id: string;
  zh: string;
  en: string;
  glyph: string;
  /** Star positions on a 0-100 grid, y pointing up. */
  nodes: [number, number][];
  /** Ignition sequence as node indices. */
  order: number[];
  /** Line segments as node-index pairs. */
  edges: [number, number][];
};

/** Random snake chain over the photo's own sparkle stars (previous behaviour). */
export const RANDOM_CHAIN_ID = 'random';

export const DEFAULT_CONSTELLATION_ID = 'sagittarius';

/**
 * Stylised stick figures of the twelve zodiac constellations — recognisable
 * silhouettes rather than star-chart-accurate maps.
 */
export const CONSTELLATIONS: ConstellationDef[] = [
  {
    // Classic arc: γ → β → Hamal α → the tail toward Pisces.
    id: 'aries', zh: '白羊座', en: 'Aries', glyph: '♈',
    nodes: [[10, 34], [32, 52], [56, 64], [78, 44], [88, 26]],
    order: [0, 1, 2, 3, 4],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4]],
  },
  {
    // The Hyades V with both horns sweeping upward from the nose.
    id: 'taurus', zh: '金牛座', en: 'Taurus', glyph: '♉',
    nodes: [[46, 18], [28, 42], [12, 66], [46, 58], [64, 40], [90, 68]],
    order: [0, 1, 2, 3, 4, 5],
    edges: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [0, 4]],
  },
  {
    id: 'gemini', zh: '双子座', en: 'Gemini', glyph: '♊',
    nodes: [[24, 16], [26, 38], [28, 60], [26, 80], [60, 82], [64, 60], [66, 38], [62, 16]],
    order: [0, 1, 2, 3, 4, 5, 6, 7],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [1, 6], [2, 5]],
  },
  {
    id: 'cancer', zh: '巨蟹座', en: 'Cancer', glyph: '♋',
    nodes: [[24, 76], [48, 50], [48, 22], [74, 72]],
    order: [0, 1, 2, 3],
    edges: [[0, 1], [1, 2], [1, 3]],
  },
  {
    // Sickle head arcing up from Regulus, body stretching back to the tail.
    id: 'leo', zh: '狮子座', en: 'Leo', glyph: '♌',
    nodes: [[14, 22], [20, 42], [30, 58], [44, 68], [56, 76], [78, 54], [94, 60], [48, 30]],
    order: [0, 1, 2, 3, 4, 5, 6, 7],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [0, 7], [7, 6]],
  },
  {
    id: 'virgo', zh: '室女座', en: 'Virgo', glyph: '♍',
    nodes: [[16, 64], [34, 54], [52, 56], [66, 44], [82, 32], [58, 76], [26, 34]],
    order: [0, 1, 2, 3, 4, 5, 6],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [1, 6]],
  },
  {
    id: 'libra', zh: '天秤座', en: 'Libra', glyph: '♎',
    nodes: [[18, 44], [38, 66], [64, 70], [84, 52], [34, 86], [68, 88]],
    order: [0, 1, 2, 3, 4, 5],
    edges: [[0, 1], [1, 2], [2, 3], [1, 4], [2, 5]],
  },
  {
    id: 'scorpius', zh: '天蝎座', en: 'Scorpius', glyph: '♏',
    nodes: [[12, 30], [20, 48], [32, 60], [46, 66], [60, 68], [74, 64], [86, 72], [94, 84], [88, 56], [96, 64], [6, 16], [14, 6]],
    order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [5, 8], [8, 9], [0, 10], [10, 11]],
  },
  {
    // The famous Teapot asterism: spout left, domed body with lid, handle right.
    id: 'sagittarius', zh: '射手座', en: 'Sagittarius', glyph: '♐',
    nodes: [[10, 42], [30, 62], [36, 80], [28, 20], [64, 14], [74, 46], [92, 54], [86, 26]],
    order: [0, 1, 2, 3, 4, 7, 6, 5],
    edges: [[0, 1], [0, 3], [1, 2], [1, 3], [3, 4], [4, 7], [7, 6], [6, 5], [5, 1]],
  },
  {
    id: 'capricornus', zh: '摩羯座', en: 'Capricornus', glyph: '♑',
    nodes: [[14, 46], [32, 30], [52, 24], [72, 32], [86, 50], [50, 8], [76, 12]],
    order: [0, 1, 2, 3, 4, 5, 6],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [3, 6]],
  },
  {
    id: 'aquarius', zh: '宝瓶座', en: 'Aquarius', glyph: '♒',
    nodes: [[24, 32], [40, 24], [56, 26], [70, 36], [36, 56], [30, 84], [62, 54], [58, 82]],
    order: [0, 1, 2, 3, 4, 5, 6, 7],
    edges: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [2, 6], [6, 7]],
  },
  {
    id: 'pisces', zh: '双鱼座', en: 'Pisces', glyph: '♓',
    nodes: [[24, 62], [48, 52], [70, 44], [88, 36], [12, 72], [20, 52], [30, 68], [94, 48], [86, 56], [76, 42]],
    order: [0, 1, 2, 3, 7, 8, 9, 4, 5, 6],
    edges: [[0, 1], [1, 2], [2, 3], [3, 7], [7, 8], [8, 9], [9, 3], [0, 4], [4, 5], [5, 6], [6, 0]],
  },
];

export type ConstellationLayout = {
  /** Node positions in the photo plane's local space (x, y, z). */
  nodePositions: Float32Array;
  /** Ignition key 0..1 per node. */
  nodeKeys: Float32Array;
  /** Random phase per node for twinkle variation. */
  nodeSeeds: Float32Array;
  /** Line-segment vertex positions (2 per edge). */
  linePositions: Float32Array;
  /** Ignition key per line vertex (both ends use the later key). */
  lineKeys: Float32Array;
  nodeCount: number;
};

const GRID = 100;

/**
 * Fit a constellation into the photo plane (86% of its area, centred),
 * preserving the figure's own aspect ratio. z lifts it above the particle
 * relief so the figure floats on top of the photo.
 */
export const layoutConstellation = (def: ConstellationDef, aspect: number): ConstellationLayout => {
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const [gx, gy] of def.nodes) {
    minX = Math.min(minX, gx); maxX = Math.max(maxX, gx);
    minY = Math.min(minY, gy); maxY = Math.max(maxY, gy);
  }
  const w = Math.max(maxX - minX, 1e-3) / GRID;
  const h = Math.max(maxY - minY, 1e-3) / GRID;
  const scale = Math.min((aspect * 0.86) / w, 0.86 / h);
  const cx = (minX + maxX) / 2 / GRID;
  const cy = (minY + maxY) / 2 / GRID;

  const nodeCount = def.nodes.length;
  const nodePositions = new Float32Array(nodeCount * 3);
  const nodeKeys = new Float32Array(nodeCount);
  const nodeSeeds = new Float32Array(nodeCount);
  const keyOf = new Float32Array(nodeCount);
  const denom = Math.max(1, def.order.length - 1);
  def.order.forEach((nodeIndex, o) => { keyOf[nodeIndex] = o / denom; });

  def.nodes.forEach(([gx, gy], i) => {
    nodePositions[i * 3] = (gx / GRID - cx) * scale;
    nodePositions[i * 3 + 1] = (gy / GRID - cy) * scale;
    nodePositions[i * 3 + 2] = 0.34;
    nodeKeys[i] = keyOf[i];
    nodeSeeds[i] = Math.random();
  });

  const linePositions = new Float32Array(def.edges.length * 6);
  const lineKeys = new Float32Array(def.edges.length * 2);
  def.edges.forEach(([a, b], e) => {
    const key = Math.max(keyOf[a], keyOf[b]);
    linePositions.set(
      [nodePositions[a * 3], nodePositions[a * 3 + 1], nodePositions[a * 3 + 2],
        nodePositions[b * 3], nodePositions[b * 3 + 1], nodePositions[b * 3 + 2]],
      e * 6,
    );
    lineKeys[e * 2] = key;
    lineKeys[e * 2 + 1] = key;
  });

  return { nodePositions, nodeKeys, nodeSeeds, linePositions, lineKeys, nodeCount };
};
