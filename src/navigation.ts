// Carte des endroits où un soldat peut marcher, et recherche de chemin. Sans dépendance au rendu.
import { STAND_HEIGHT, STEP_HEIGHT, type Colliders, type Vec3 } from './physics';

const CELL = 0.5;
const CLEARANCE = 0.4;
const MAX_VISITS = 14000;
const LOWEST = 0.35;

const enum Kind { Libre, Serré, Bloqué }

export class Navigation {
  readonly size: number;
  private readonly floors: Float32Array;
  private readonly kinds: Uint8Array;
  // Tableaux de recherche réutilisés : `stamp` évite de les vider à chaque appel.
  private readonly cost: Float32Array;
  private readonly from: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private search = 0;
  private readonly heap: number[] = [];
  private readonly rank: Float32Array;

  constructor(private readonly extent: number, ground: (x: number, z: number) => number, colliders: Colliders) {
    const n = (this.size = Math.ceil((extent * 2) / CELL));
    this.floors = new Float32Array(n * n);
    this.kinds = new Uint8Array(n * n);
    this.cost = new Float32Array(n * n);
    this.rank = new Float32Array(n * n);
    this.from = new Int32Array(n * n);
    this.stamp = new Uint32Array(n * n);
    this.closed = new Uint32Array(n * n);
    const { floors, kinds } = this;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) floors[j * n + i] = ground(this.at(i), this.at(j));

    const cover = (b: { min: Vec3; max: Vec3 }, grow: number, visit: (k: number) => void) => {
      const [i0, i1] = [this.index(b.min.x - grow), this.index(b.max.x + grow)];
      const [j0, j1] = [this.index(b.min.z - grow), this.index(b.max.z + grow)];
      for (let j = j0; j <= j1; j++) {
        const z = this.at(j);
        if (z < b.min.z - grow || z > b.max.z + grow) continue;
        for (let i = i0; i <= i1; i++) {
          const x = this.at(i);
          if (x >= b.min.x - grow && x <= b.max.x + grow) visit(j * n + i);
        }
      }
    };
    // Dalles et marches basses : le sol monte. Triées pour empiler une dalle puis une marche.
    for (const b of [...colliders.all].sort((p, q) => p.max.y - q.max.y)) {
      cover(b, 0, (k) => { const rise = b.max.y - floors[k]!; if (rise > 0 && (rise <= STEP_HEIGHT || floors[k]! < LOWEST && b.max.y < 3)) floors[k] = b.max.y; });
    }
    for (let j = 1; j < n - 1; j++) {
      for (let i = 1; i < n - 1; i++) {
        const k = j * n + i;
        const rise = Math.max(Math.abs(floors[k + 1]! - floors[k - 1]!), Math.abs(floors[k + n]! - floors[k - n]!));
        if (floors[k]! < LOWEST || rise > 1.05) kinds[k] = Kind.Bloqué;
      }
    }
    const blocks = (b: { min: Vec3; max: Vec3 }, k: number) => b.max.y > floors[k]! + STEP_HEIGHT && b.min.y < floors[k]! + STAND_HEIGHT;
    for (const b of colliders.all) {
      cover(b, CLEARANCE + 0.55, (k) => { if (kinds[k] === Kind.Libre && blocks(b, k)) kinds[k] = Kind.Serré; });
      cover(b, CLEARANCE, (k) => { if (blocks(b, k)) kinds[k] = Kind.Bloqué; });
    }
    for (let i = 0; i < n; i++) kinds[i] = kinds[(n - 1) * n + i] = kinds[i * n] = kinds[i * n + n - 1] = Kind.Bloqué;
    this.keepLargest();
  }

  /** Ferme les poches isolées : partout où l'on peut marcher, on peut aussi aller. */
  private keepLargest(): void {
    const { size: n, kinds, floors } = this;
    const group = new Int32Array(n * n);
    const stack = this.from;
    let best = 0;
    let most = 0;
    let id = 0;
    for (let k = 0; k < n * n; k++) {
      if (group[k] || kinds[k] === Kind.Bloqué) continue;
      let top = 0;
      let count = 0;
      group[k] = ++id;
      stack[top++] = k;
      while (top) {
        const c = stack[--top]!;
        count++;
        for (const d of [1, -1, n, -n]) {
          const m = c + d;
          if (group[m] || kinds[m] === Kind.Bloqué || Math.abs(floors[m]! - floors[c]!) > STEP_HEIGHT + 0.1) continue;
          group[m] = id;
          stack[top++] = m;
        }
      }
      if (count > most) { most = count; best = id; }
    }
    for (let k = 0; k < n * n; k++) if (group[k] !== best) kinds[k] = Kind.Bloqué;
  }

  private at(i: number): number { return (i + 0.5) * CELL - this.extent; }
  private index(v: number): number { return Math.min(this.size - 1, Math.max(0, Math.floor((v + this.extent) / CELL))); }
  private cell(x: number, z: number): number { return this.index(z) * this.size + this.index(x); }

  floor(x: number, z: number): number { return this.floors[this.cell(x, z)]!; }
  /** Hauteur exacte sous un pied : le relief, ou la dalle posée dessus. */
  surface(x: number, z: number, terrain: { height(x: number, z: number): number }): number {
    const h = terrain.height(x, z);
    const floor = this.floor(x, z);
    return floor > h + 0.12 ? floor : h;
  }
  walkable(x: number, z: number): boolean { return this.kinds[this.cell(x, z)] !== Kind.Bloqué; }

  /** Case libre la plus proche, dans un rayon de 3 m. */
  private nearest(x: number, z: number): number {
    const i0 = this.index(x);
    const j0 = this.index(z);
    for (let r = 0; r <= 6; r++) {
      let best = -1;
      let gap = Infinity;
      for (let j = j0 - r; j <= j0 + r; j++) {
        for (let i = i0 - r; i <= i0 + r; i++) {
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r || i < 0 || j < 0 || i >= this.size || j >= this.size) continue;
          const d = Math.hypot(this.at(i) - x, this.at(j) - z);
          if (this.kinds[j * this.size + i] !== Kind.Bloqué && d < gap) { gap = d; best = j * this.size + i; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Trajet lissé de a vers b, sans le point de départ, ou null si b est hors d'atteinte. */
  path(a: Vec3, b: Vec3): Vec3[] | null {
    const { size: n, kinds, floors, cost, from, stamp, closed, rank, heap } = this;
    const start = this.nearest(a.x, a.z);
    const goal = this.nearest(b.x, b.z);
    if (start < 0 || goal < 0) return null;
    const id = ++this.search;
    const gi = goal % n;
    const gj = Math.floor(goal / n);
    const guess = (k: number) => { const dx = Math.abs((k % n) - gi); const dz = Math.abs(Math.floor(k / n) - gj); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    heap.length = 0;
    cost[start] = 0;
    stamp[start] = id;
    from[start] = -1;
    rank[start] = guess(start);
    this.push(start);
    let visits = 0;
    while (heap.length) {
      const k = this.pop();
      if (closed[k] === id) continue;
      closed[k] = id;
      if (k === goal) return this.smooth(k, a);
      if (++visits > MAX_VISITS) return null;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const m = k + dj * n + di;
          if (kinds[m] === Kind.Bloqué || closed[m] === id || Math.abs(floors[m]! - floors[k]!) > STEP_HEIGHT + 0.1) continue;
          // Pas de coupe en diagonale à travers l'angle d'un mur.
          if (di && dj && (kinds[k + di] === Kind.Bloqué || kinds[k + dj * n] === Kind.Bloqué)) continue;
          const g = cost[k]! + (di && dj ? 1.414 : 1) * (kinds[m] === Kind.Serré ? 1.9 : 1) + Math.abs(floors[m]! - floors[k]!) * 1.5;
          if (stamp[m] === id && g >= cost[m]!) continue;
          stamp[m] = id;
          cost[m] = g;
          from[m] = k;
          rank[m] = g + guess(m);
          this.push(m);
        }
      }
    }
    return null;
  }

  /** Vrai si l'on peut marcher tout droit de a à b. */
  straight(ax: number, az: number, bx: number, bz: number): boolean {
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL * 0.5));
    let before = this.floor(ax, az);
    for (let s = 1; s <= steps; s++) {
      const k = this.cell(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps);
      if (this.kinds[k] === Kind.Bloqué || Math.abs(this.floors[k]! - before) > STEP_HEIGHT + 0.1) return false;
      before = this.floors[k]!;
    }
    return true;
  }

  private smooth(goal: number, a: Vec3): Vec3[] {
    const raw: Vec3[] = [];
    for (let k = goal; k >= 0; k = this.from[k]!) raw.push({ x: this.at(k % this.size), y: this.floors[k]!, z: this.at(Math.floor(k / this.size)) });
    raw.reverse();
    const out: Vec3[] = [];
    let here = { x: a.x, z: a.z };
    for (let i = 0; i < raw.length;) {
      // On saute au point le plus lointain visible en ligne droite, sans dépasser 12 m.
      let far = i;
      for (let j = i + 1; j < raw.length && j < i + 30; j++) if (this.straight(here.x, here.z, raw[j]!.x, raw[j]!.z)) far = j;
      out.push(raw[far]!);
      here = raw[far]!;
      i = far + 1;
    }
    return out;
  }

  private push(k: number): void {
    const { heap, rank } = this;
    let i = heap.push(k) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (rank[heap[p]!]! <= rank[k]!) break;
      heap[i] = heap[p]!;
      i = p;
    }
    heap[i] = k;
  }

  private pop(): number {
    const { heap, rank } = this;
    const top = heap[0]!;
    const last = heap.pop()!;
    const n = heap.length;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= n) break;
      if (c + 1 < n && rank[heap[c + 1]!]! < rank[heap[c]!]!) c++;
      if (rank[heap[c]!]! >= rank[last]!) break;
      heap[i] = heap[c]!;
      i = c;
    }
    heap[i] = last;
    return top;
  }
}
