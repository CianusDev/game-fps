// Physique sans dépendance au rendu, pour être testée seule et réutilisée plus tard côté serveur.

export interface Vec3 { x: number; y: number; z: number }
export interface Box { min: Vec3; max: Vec3 }
export interface Body { pos: Vec3; vel: Vec3; onGround: boolean }

/** Rayon et hauteur du joueur, en mètres. `pos` est au niveau des pieds. */
export const BODY_RADIUS = 0.35;
export const BODY_HEIGHT = 1.75;
export const GRAVITY = 18;

export function box(x: number, y: number, z: number, w: number, h: number, d: number): Box {
  return { min: { x: x - w / 2, y, z: z - d / 2 }, max: { x: x + w / 2, y: y + h, z: z + d / 2 } };
}

function overlaps(p: Vec3, b: Box): boolean {
  return (
    p.x + BODY_RADIUS > b.min.x && p.x - BODY_RADIUS < b.max.x &&
    p.z + BODY_RADIUS > b.min.z && p.z - BODY_RADIUS < b.max.z &&
    p.y + BODY_HEIGHT > b.min.y && p.y < b.max.y
  );
}

/** Avance le corps d'un pas, un axe à la fois, pour glisser le long des murs. */
export function moveBody(body: Body, dt: number, boxes: readonly Box[], islandRadius: number): void {
  const { pos, vel } = body;
  for (const axis of ['x', 'z'] as const) {
    pos[axis] += vel[axis] * dt;
    for (const b of boxes) {
      if (!overlaps(pos, b)) continue;
      pos[axis] = vel[axis] > 0 ? b.min[axis] - BODY_RADIUS : b.max[axis] + BODY_RADIUS;
      vel[axis] = 0;
    }
  }

  const distance = Math.hypot(pos.x, pos.z);
  if (distance > islandRadius) {
    pos.x *= islandRadius / distance;
    pos.z *= islandRadius / distance;
  }

  vel.y -= GRAVITY * dt;
  pos.y += vel.y * dt;
  body.onGround = false;
  for (const b of boxes) {
    if (!overlaps(pos, b)) continue;
    if (vel.y > 0) {
      pos.y = b.min.y - BODY_HEIGHT;
    } else {
      pos.y = b.max.y;
      body.onGround = true;
    }
    vel.y = 0;
  }
  if (pos.y <= 0) {
    pos.y = 0;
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
