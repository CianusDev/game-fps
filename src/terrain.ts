// Relief de l'île, sans dépendance au rendu : la même carte sert à l'image, à la physique et plus tard au serveur.

export const MAP_SIZE = 512;
export const CELL = 2;
export const GRID = MAP_SIZE / CELL + 1;
export const SEA_FLOOR = -7;

/** Matières du sol, dans l'ordre des tuiles de `ground.webp`. */
export const LAYERS = ['herbe', 'forêt', 'sable', 'roche', 'terre', 'béton', 'bitume'] as const;
export const LAYER_COUNT = LAYERS.length;

export interface Zone { name: string; x: number; z: number; radius: number }
/** Lieux de la carte : chacun a une silhouette visible de loin, reliée aux autres par une route. */
export const ZONES: Zone[] = [
  { name: 'Port', x: -10, z: 148, radius: 58 },
  { name: 'Village', x: 98, z: -42, radius: 50 },
  { name: 'Phare', x: -168, z: -72, radius: 34 },
  { name: 'Dépôt', x: -96, z: 44, radius: 34 },
  { name: 'Belvédère', x: -14, z: -84, radius: 34 },
];

/** Aires aplanies : demi-largeurs, altitude et distance de raccord avec le relief. */
interface Pad { x: number; z: number; hx: number; hz: number; y: number; blend: number }
const PADS: Pad[] = [
  { x: -10, z: 150, hx: 50, hz: 34, y: 2.2, blend: 26 },
  { x: 98, z: -42, hx: 40, hz: 36, y: 9, blend: 30 },
  { x: -168, z: -72, hx: 13, hz: 11, y: 17, blend: 24 },
  { x: -96, z: 44, hx: 21, hz: 18, y: 10, blend: 24 },
];
/** Bord du quai : au-delà, la mer. */
export const QUAY = { minX: -60, maxX: 40, z: 184, y: 2.2 };

const ROAD_POINTS: [number, number][][] = [
  [[-4, 122], [6, 92], [34, 62], [58, 30], [70, 2], [84, -20], [98, -42]],
  [[-4, 122], [-34, 100], [-70, 76], [-96, 44], [-118, 8], [-142, -24], [-156, -56]],
  [[-96, 44], [-66, 10], [-44, -26], [-26, -62]],
];

/** Routes adoucies : une courbe passe par chaque point. */
export const ROADS: [number, number][][] = ROAD_POINTS.map((points) => {
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))]!;
  const out: [number, number][] = [points[0]!];
  for (let i = 0; i < points.length - 1; i++) {
    for (let k = 1; k <= 4; k++) {
      const t = k / 4;
      const curve = (axis: 0 | 1) => {
        const [a, b, c, d] = [at(i - 1)[axis], at(i)[axis], at(i + 1)[axis], at(i + 2)[axis]];
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
      };
      out.push([curve(0), curve(1)]);
    }
  }
  return out;
});

function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Nombre pseudo-aléatoire stable pour une case : la carte est identique chez tous les joueurs. */
export const cellRandom = (x: number, z: number, salt = 0): number => hash(x + salt * 7919, z - salt * 104729);

export function noise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const top = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * sx;
  const bottom = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * sx;
  return top + (bottom - top) * sz;
}
function fbm(x: number, z: number, octaves: number): number {
  let sum = 0;
  let amplitude = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, z) * amplitude;
    x = x * 2.03 + 17.1;
    z = z * 2.03 - 9.7;
    amplitude *= 0.5;
  }
  return sum;
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const bump = (x: number, z: number, cx: number, cz: number, r: number) => { const d = Math.hypot(x - cx, z - cz) / r; return Math.exp(-d * d); };

function wildHeight(x: number, z: number): number {
  const angle = Math.atan2(z, x);
  const coast = 212 + 26 * Math.sin(angle * 3 + 1.2) + 14 * Math.sin(angle * 5 - 0.6) + (fbm(x / 60, z / 60, 3) - 0.45) * 44;
  const inside = 1 - Math.hypot(x, z) / coast;
  if (inside < 0) return Math.max(SEA_FLOOR, inside * 42);
  const hills = fbm(x / 95 + 3, z / 95 + 8, 4);
  const beach = Math.min(inside * 26, 2.4);
  const inland = smooth(0.06, 0.34, inside);
  const peaks = 27 * bump(x, z, -14, -84, 50) + 13 * bump(x, z, -170, -80, 44) + 12 * bump(x, z, 20, -160, 40) + 9 * bump(x, z, 150, 50, 42);
  return beach + inland * (2 + hills * 17) + smooth(0.02, 0.24, inside) * peaks;
}

const padDistance = (p: Pad, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x - p.x) - p.hx), Math.max(0, Math.abs(z - p.z) - p.hz));

function roadAt(x: number, z: number): { distance: number; x: number; z: number } {
  let best = { distance: Infinity, x, z };
  for (const road of ROADS) {
    for (let i = 1; i < road.length; i++) {
      const [ax, az] = road[i - 1]!;
      const [bx, bz] = road[i]!;
      const t = clamp01(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2));
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const distance = Math.hypot(x - px, z - pz);
      if (distance < best.distance) best = { distance, x: px, z: pz };
    }
  }
  return best;
}

function padded(x: number, z: number): number {
  let h = wildHeight(x, z);
  for (const p of PADS) h = mix(p.y, h, smooth(0, p.blend, padDistance(p, x, z)));
  if (x > QUAY.minX - 6 && x < QUAY.maxX + 6 && z > QUAY.z - 1) h = SEA_FLOOR;
  return h;
}

export class Terrain {
  readonly heights = new Float32Array(GRID * GRID);
  readonly roadDistance = new Float32Array(GRID * GRID);

  constructor() {
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = i * CELL - MAP_SIZE / 2;
        const z = j * CELL - MAP_SIZE / 2;
        const road = roadAt(x, z);
        let h = padded(x, z);
        if (road.distance < 11 && h > 0) {
          // La route suit le relief moyen de son axe, sans dévers.
          const axis = (padded(road.x, road.z) * 2 + padded(road.x + 6, road.z) + padded(road.x - 6, road.z) + padded(road.x, road.z + 6) + padded(road.x, road.z - 6)) / 6;
          if (axis > 1) h = mix(axis, h, smooth(3.5, 11, road.distance));
        }
        this.heights[j * GRID + i] = h;
        this.roadDistance[j * GRID + i] = road.distance;
      }
    }
  }

  private sample(field: Float32Array, x: number, z: number): number {
    const u = Math.min(GRID - 1.001, Math.max(0, (x + MAP_SIZE / 2) / CELL));
    const v = Math.min(GRID - 1.001, Math.max(0, (z + MAP_SIZE / 2) / CELL));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fz = v - j;
    const a = field[j * GRID + i]!;
    const b = field[j * GRID + i + 1]!;
    const c = field[(j + 1) * GRID + i]!;
    const d = field[(j + 1) * GRID + i + 1]!;
    // Mêmes triangles que le maillage affiché : les pieds touchent exactement le sol.
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  height(x: number, z: number): number { return this.sample(this.heights, x, z); }
  road(x: number, z: number): number { return this.sample(this.roadDistance, x, z); }

  /** Pente : 0 à plat, 1 à 45°. */
  slope(x: number, z: number): number {
    return Math.hypot(this.height(x + 1.5, z) - this.height(x - 1.5, z), this.height(x, z + 1.5) - this.height(x, z - 1.5)) / 3;
  }

  /** Distance à l'aire aplanie la plus proche. */
  padDistance(x: number, z: number): number { return Math.min(...PADS.map((p) => padDistance(p, x, z))); }

  /** Part de chaque matière au sol, dans l'ordre de `LAYERS`. */
  layers(x: number, z: number, out: number[] = []): number[] {
    const h = this.height(x, z);
    const slope = this.slope(x, z);
    const patch = fbm(x / 22 + 40, z / 22, 3);
    const rock = smooth(0.62, 0.95, slope + (patch - 0.45) * 0.3);
    const sand = (1 - smooth(2.1, 3.6, h + (patch - 0.45) * 2.5)) * (1 - rock * 0.8);
    const forest = smooth(0.42, 0.56, forestDensity(x, z)) * (1 - sand);
    const road = 1 - smooth(2.6, 4, this.road(x, z) + (patch - 0.45) * 1.6);
    const port = padDistance(PADS[0]!, x, z);
    const concrete = h > 1.5 ? 1 - smooth(0, 3, port + (patch - 0.45) * 3) : 0;
    const packed = Math.max(...PADS.slice(1).map((p) => 1 - smooth(-6, 10, padDistance(p, x, z) + (patch - 0.35) * 40)));
    out.length = 0;
    out.push(1, 0, 0, 0, 0, 0, 0);
    const over = (layer: number, amount: number) => { for (let k = 0; k < LAYER_COUNT; k++) out[k]! *= 1 - amount; out[layer]! += amount; };
    over(1, forest);
    over(4, clamp01(packed * 0.9));
    over(2, clamp01(sand));
    over(3, rock);
    over(6, h > 1 ? road : 0);
    over(5, concrete);
    return out;
  }
}

/** Densité de forêt entre 0 et 1, avant d'enlever routes, plages et lieux. */
export const forestDensity = (x: number, z: number): number => fbm(x / 58 + 11, z / 58 - 23, 3) + 0.12 * bump(x, z, -60, -120, 80) + 0.12 * bump(x, z, 60, 90, 50);
