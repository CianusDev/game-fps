// Physique sans dépendance au rendu, pour être testée seule et réutilisée plus tard côté serveur.

export interface Vec3 { x: number; y: number; z: number }
export interface Box { min: Vec3; max: Vec3 }
/** `pos` est au niveau des pieds. `height` change quand le joueur s'accroupit. */
export interface Body { pos: Vec3; vel: Vec3; onGround: boolean; height: number }

export const BODY_RADIUS = 0.35;
export const STAND_HEIGHT = 1.78;
export const CROUCH_HEIGHT = 1.15;
export const GRAVITY = 19;
/** Marche la plus haute montée sans sauter. */
export const STEP_HEIGHT = 0.42;
const CELL = 16;

export function box(x: number, y: number, z: number, w: number, h: number, d: number): Box {
  return { min: { x: x - w / 2, y, z: z - d / 2 }, max: { x: x + w / 2, y: y + h, z: z + d / 2 } };
}

/** Obstacles rangés par cases de 16 m : sur une grande carte, on ne teste que ce qui est proche. */
export class Colliders {
  readonly all: Box[] = [];
  private readonly cells = new Map<number, Box[]>();
  private readonly seen = new Set<Box>();
  private readonly found: Box[] = [];

  private key(i: number, j: number): number { return (i + 512) * 1024 + j + 512; }

  add(...boxes: Box[]): void {
    for (const b of boxes) {
      this.all.push(b);
      for (let i = Math.floor(b.min.x / CELL); i <= Math.floor(b.max.x / CELL); i++) {
        for (let j = Math.floor(b.min.z / CELL); j <= Math.floor(b.max.z / CELL); j++) {
          const k = this.key(i, j);
          const cell = this.cells.get(k);
          if (cell) cell.push(b); else this.cells.set(k, [b]);
        }
      }
    }
  }

  /** Obstacles des cases qui touchent ce rectangle. Le tableau est réutilisé à l'appel suivant. */
  near(minX: number, minZ: number, maxX: number, maxZ: number): readonly Box[] {
    this.seen.clear();
    this.found.length = 0;
    for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
      for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
        for (const b of this.cells.get(this.key(i, j)) ?? []) {
          if (this.seen.has(b)) continue;
          this.seen.add(b);
          this.found.push(b);
        }
      }
    }
    return this.found;
  }

  /** Premier obstacle touché par le segment a→b, ou null. */
  cast(a: Vec3, b: Vec3): { t: number; box: Box } | null {
    let best: { t: number; box: Box } | null = null;
    for (const target of this.near(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z))) {
      const t = segmentBox(a, b, target);
      if (t !== null && (!best || t < best.t)) best = { t, box: target };
    }
    return best;
  }
}

function overlaps(p: Vec3, height: number, b: Box): boolean {
  return (
    p.x + BODY_RADIUS > b.min.x && p.x - BODY_RADIUS < b.max.x &&
    p.z + BODY_RADIUS > b.min.z && p.z - BODY_RADIUS < b.max.z &&
    p.y + height > b.min.y && p.y < b.max.y
  );
}

/** Vrai si un corps de cette hauteur tient à cet endroit sans toucher d'obstacle. */
export function fits(pos: Vec3, height: number, colliders: Colliders): boolean {
  return !colliders.near(pos.x - 1, pos.z - 1, pos.x + 1, pos.z + 1).some((b) => overlaps(pos, height, b));
}

/** Avance le corps d'un pas, un axe à la fois, pour glisser le long des murs et monter les marches. */
export function moveBody(body: Body, dt: number, colliders: Colliders, ground: (x: number, z: number) => number, limit = 250): void {
  const { pos, vel } = body;
  const wasOnGround = body.onGround;
  const boxes = colliders.near(pos.x - 2, pos.z - 2, pos.x + 2, pos.z + 2);
  for (const axis of ['x', 'z'] as const) {
    pos[axis] = Math.min(limit, Math.max(-limit, pos[axis] + vel[axis] * dt));
    for (const b of boxes) {
      if (!overlaps(pos, body.height, b)) continue;
      const rise = b.max.y - pos.y;
      if (wasOnGround && rise <= STEP_HEIGHT) {
        const lifted = { x: pos.x, y: b.max.y, z: pos.z };
        if (!boxes.some((o) => overlaps(lifted, body.height, o))) {
          pos.y = b.max.y;
          continue;
        }
      }
      pos[axis] = vel[axis] > 0 ? b.min[axis] - BODY_RADIUS : b.max[axis] + BODY_RADIUS;
      vel[axis] = 0;
    }
  }

  vel.y -= GRAVITY * dt;
  pos.y += vel.y * dt;
  body.onGround = false;
  for (const b of boxes) {
    if (!overlaps(pos, body.height, b)) continue;
    if (vel.y > 0) {
      pos.y = b.min.y - body.height;
    } else {
      pos.y = b.max.y;
      body.onGround = true;
    }
    vel.y = 0;
  }
  const floor = ground(pos.x, pos.z);
  // En descente, on reste collé au sol au lieu de rebondir.
  if (pos.y <= floor || (wasOnGround && !body.onGround && vel.y <= 0 && pos.y - floor < 0.3)) {
    pos.y = floor;
    vel.y = 0;
    body.onGround = true;
  }
}

/** Position (0 à 1) du premier contact du segment a→b avec la boîte, ou null. */
export function segmentBox(a: Vec3, b: Vec3, target: Box): number | null {
  let enter = 0;
  let exit = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-9) {
      if (a[axis] < target.min[axis] || a[axis] > target.max[axis]) return null;
      continue;
    }
    const t1 = (target.min[axis] - a[axis]) / delta;
    const t2 = (target.max[axis] - a[axis]) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    if (enter > exit) return null;
  }
  return enter;
}

/** Position (0 à 1) du premier contact du segment a→b avec la sphère, ou null. */
export function segmentSphere(a: Vec3, b: Vec3, center: Vec3, radius: number): number | null {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const m = { x: a.x - center.x, y: a.y - center.y, z: a.z - center.z };
  const c = m.x * m.x + m.y * m.y + m.z * m.z - radius * radius;
  if (c <= 0) return 0;
  const qa = d.x * d.x + d.y * d.y + d.z * d.z;
  const qb = m.x * d.x + m.y * d.y + m.z * d.z;
  const disc = qb * qb - qa * c;
  if (qa === 0 || disc < 0) return null;
  const t = (-qb - Math.sqrt(disc)) / qa;
  return t >= 0 && t <= 1 ? t : null;
}
