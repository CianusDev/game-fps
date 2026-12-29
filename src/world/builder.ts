import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Assets } from '../assets';
import type { Box, Colliders } from '../physics';

export type Finish = 'plaster' | 'blue' | 'ruin' | 'concrete' | 'iron' | 'trim' | 'crane' | 'dark';
/** Ouverture dans un mur : début, fin, bas, haut, en mètres le long du mur. */
type Opening = [from: number, to: number, bottom: number, top: number];
/** Repère d'un bâtiment : position et quarts de tour. */
export interface Frame { x: number; y: number; z: number; quarter?: number }

/** Bâtit des bâtiments ouverts avec des pavés texturés : ce que l'on voit est exactement ce qui arrête le joueur et l'eau. */
export class Builder {
  private readonly pieces = new Map<string, THREE.BufferGeometry[]>();
  private readonly materials: Record<Finish, THREE.MeshStandardMaterial>;

  constructor(private readonly assets: Assets, private readonly colliders: Colliders) {
    const textured = (name: 'plaster' | 'plaster-blue' | 'ruin' | 'concrete' | 'iron', extra: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ map: this.assets.texture(name), normalMap: this.assets.texture(`${name}-n`), roughness: 0.92, metalness: 0, ...extra });
    this.materials = {
      plaster: textured('plaster', { color: 0xf3ead9 }),
      blue: textured('plaster-blue', { color: 0xd9dcd2 }),
      ruin: textured('ruin', { color: 0xf6efe4, normalScale: new THREE.Vector2(0.6, 0.6) }),
      concrete: textured('concrete', { color: 0xd6d6d0 }),
      iron: textured('iron', { color: 0x8c9a9e, roughness: 0.55, metalness: 0.35 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x3a2f27, roughness: 0.8 }),
      crane: textured('iron', { color: 0xc9762e, roughness: 0.6, metalness: 0.2 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x23282b, roughness: 0.6, metalness: 0.5 }),
    };
  }

  /** Pavé posé en `y`, centré en x et z dans le repère du bâtiment. */
  block(finish: Finish, frame: Frame, x: number, y: number, z: number, w: number, h: number, d: number, solid = true): void {
    const q = ((frame.quarter ?? 0) % 4 + 4) % 4;
    const [px, pz] = q === 0 ? [x, z] : q === 1 ? [z, -x] : q === 2 ? [-x, -z] : [-z, x];
    const [sx, sz] = q % 2 ? [d, w] : [w, d];
    const b: Box = {
      min: { x: frame.x + px - sx / 2, y: frame.y + y, z: frame.z + pz - sz / 2 },
      max: { x: frame.x + px + sx / 2, y: frame.y + y + h, z: frame.z + pz + sz / 2 },
    };
    const key = `${finish}:${Math.floor(frame.x / 128)}:${Math.floor(frame.z / 128)}`;
    const list = this.pieces.get(key) ?? [];
    list.push(blockGeometry(b));
    this.pieces.set(key, list);
    if (solid) this.colliders.add(b);
  }

  /** Mur percé d'ouvertures. `axis` est sa direction, `at` sa position sur l'autre axe. */
  wall(finish: Finish, frame: Frame, axis: 'x' | 'z', at: number, from: number, to: number, y: number, h: number, openings: Opening[] = [], thick = 0.24): void {
    const piece = (a: number, b: number, bottom: number, top: number, use: Finish = finish, deep = thick, solid = true) => {
      if (b - a < 0.01 || top - bottom < 0.01) return;
      const mid = (a + b) / 2;
      if (axis === 'x') this.block(use, frame, mid, y + bottom, at, b - a, top - bottom, deep, solid);
      else this.block(use, frame, at, y + bottom, mid, deep, top - bottom, b - a, solid);
    };
    let cursor = from;
    for (const [a, b, bottom, top] of openings) {
      piece(cursor, a, 0, h);
      piece(a, b, 0, bottom);
      piece(a, b, top, h);
      // Encadrement en bois, un peu en saillie.
      piece(a - 0.07, a, bottom, top, 'trim', thick + 0.08, false);
      piece(b, b + 0.07, bottom, top, 'trim', thick + 0.08, false);
      piece(a - 0.07, b + 0.07, top, top + 0.09, 'trim', thick + 0.1, false);
      if (bottom > 0.1) piece(a - 0.1, b + 0.1, bottom - 0.07, bottom, 'concrete', thick + 0.18, false);
      cursor = b;
    }
    piece(cursor, to, 0, h);
  }

  /** Maison méditerranéenne à toit-terrasse, avec escalier jusqu'en haut. */
  house(frame: Frame, finish: Finish, w: number, d: number, floors: number): void {
    const H = 3.05;
    const X = w / 2;
    const Z = d / 2;
    const steps = 13;
    const run = 0.3;
    const well = steps * run + 0.5;
    this.block('concrete', frame, 0, -2.2, 0, w + 0.5, 2.32, d + 0.5);
    const win = (c: number): Opening => [c - 0.6, c + 0.6, 0.95, 2.2];
    for (let f = 0; f < floors; f++) {
      const y = 0.12 + f * H;
      const front: Opening[] = f === 0 ? [win(-X + 1.8), [-0.65, 0.65, 0, 2.25], win(X - 1.8)] : [win(-X + 1.8), win(0), win(X - 1.8)];
      this.wall(finish, frame, 'x', Z - 0.12, -X, X, y, H, front);
      this.wall(finish, frame, 'x', -Z + 0.12, -X, X, y, H, [win(X - 1.8)]);
      this.wall(finish, frame, 'z', -X + 0.12, -Z + 0.24, Z - 0.24, y, H, [win(1)]);
      this.wall(finish, frame, 'z', X - 0.12, -Z + 0.24, Z - 0.24, y, H, f === 0 ? [[-0.6, 0.6, 0, 2.25]] : [win(0)]);
      this.wall(finish, frame, 'z', 0.9, -Z + 0.24, Z - 0.24, y, H - 0.2, [[-Z + 0.5, -Z + 1.9, 0, 2.25]], 0.16);
      // Escalier plaqué contre le mur du fond, trémie au-dessus.
      for (let s = 0; s < steps; s++) this.block('concrete', frame, -X + 0.4 + (s + 0.5) * run, y, -Z + 0.24 + 0.6, run, ((s + 1) * H) / steps, 1.2);
      const top = y + H - 0.2;
      this.block('concrete', frame, 0, top, 0.72, w + 0.3, 0.2, d - 1.14);
      this.block('concrete', frame, (-X + well + X) / 2 + 0.07, top, -Z + 0.72, w - well + 0.15, 0.2, 1.74);
    }
    const roof = 0.12 + floors * H;
    this.wall(finish, frame, 'x', Z + 0.02, -X - 0.1, X + 0.1, roof, 0.95, [], 0.2);
    this.wall(finish, frame, 'x', -Z - 0.02, -X - 0.1, X + 0.1, roof, 0.95, [], 0.2);
    this.wall(finish, frame, 'z', -X - 0.02, -Z, Z, roof, 0.95, [], 0.2);
    this.wall(finish, frame, 'z', X + 0.02, -Z, Z, roof, 0.95, [], 0.2);
    // Auvent d'entrée et marche.
    this.block('trim', frame, 0, 2.55, Z + 0.55, 2, 0.08, 1.1, false);
    this.block('concrete', frame, 0, -0.3, Z + 0.6, 1.8, 0.3, 0.9);
    this.block('dark', frame, X - 1.6, roof, -Z + 2.4, 1.3, 0.9, 0.8);
  }

  /** Grand hangar traversant, ouvert aux deux bouts et éclairé par le toit. */
  hangar(frame: Frame, w: number, d: number, h: number): void {
    const X = w / 2;
    const Z = d / 2;
    this.wall('iron', frame, 'z', -X, -Z, Z, 0, h, [[-2.8, 2.8, 0, 4.6]], 0.2);
    this.wall('iron', frame, 'z', X, -Z, Z, 0, h, [[-2.8, 2.8, 0, 4.6]], 0.2);
    for (const z of [-Z, Z]) {
      const bays: Opening[] = [];
      for (let x = -X + 2.2; x < X - 3; x += 5) bays.push([x, x + 2.8, 3.3, 4.7]);
      if (z > 0) bays[2] = [bays[2]![0], bays[2]![0] + 1.4, 0, 2.3];
      this.wall('iron', frame, 'x', z, -X, X, 0, h, bays, 0.2);
      this.wall('concrete', frame, 'x', z + Math.sign(z) * 0.14, -X, X, 0, 0.9, z > 0 ? [[bays[2]![0], bays[2]![1], 0, 0.9]] : [], 0.16);
    }
    for (let x = -X; x <= X + 0.1; x += w / 5) {
      for (const z of [-Z + 0.35, Z - 0.35]) this.block('dark', frame, x + (x < 0 ? 0.35 : -0.35), 0, z, 0.3, h, 0.3);
      this.block('dark', frame, x, h - 0.5, 0, 0.25, 0.4, d, false);
    }
    // Toit en bandes : la lumière entre par les fentes.
    const band = (d + 1) / 3;
    for (let i = 0; i < 3; i++) this.block('iron', frame, 0, h, -Z - 0.5 + band * (i + 0.5), w + 1, 0.16, band - 0.9);
    this.block('iron', frame, 0, h - 0.02, 0, 3, 0.16, d + 1);
  }

  /** Portique de quai : la silhouette qui indique le port de loin. */
  crane(frame: Frame): void {
    for (const x of [-7, 7]) {
      for (const z of [-6, 6]) {
        this.block('crane', frame, x, 0, z, 1.1, 22, 1.1);
        this.block('dark', frame, x, 0, z, 1.8, 0.9, 2.6);
      }
      this.block('crane', frame, x, 7, 0, 0.8, 1, 11);
      this.block('crane', frame, x, 21, 6, 1.3, 1.6, 52, false);
    }
    for (const z of [-19, -6, 6, 18, 31]) this.block('crane', frame, 0, 21.4, z, 13, 0.8, 0.8, false);
    for (const x of [-7, 7]) for (let i = 0; i < 9; i++) this.block('crane', frame, x, 22.6 + i * 1.1, -1 + i * 0.35, 0.6, 1.2, 0.6, false);
    this.block('crane', frame, 0, 32, 2, 15, 0.9, 0.9, false);
    this.block('dark', frame, 0, 22.2, -9, 9, 3.4, 5, false);
    this.block('blue', frame, 4, 18, 16, 2.4, 2.6, 3, false);
    this.block('dark', frame, 0, 9, 22, 0.12, 12.4, 0.12, false);
    this.block('dark', frame, 0, 8.4, 22, 6, 0.5, 2.2, false);
  }

  build(scene: THREE.Scene): void {
    for (const [key, list] of this.pieces) {
      const mesh = new THREE.Mesh(mergeGeometries(list), this.materials[key.split(':')[0] as Finish]);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
    this.pieces.clear();
  }
}

/** Pavé dont la texture garde la même échelle partout (2,6 m par répétition). */
function blockGeometry(b: Box): THREE.BufferGeometry {
  const { min, max } = b;
  const geometry = new THREE.BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z);
  geometry.translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const { position, normal, uv } = geometry.attributes as Record<'position' | 'normal' | 'uv', THREE.BufferAttribute>;
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const u = nx > 0.5 ? position.getZ(i) : position.getX(i);
    const v = ny > 0.5 ? position.getZ(i) : position.getY(i);
    uv.setXY(i, u / 2.6, v / 2.6);
  }
  return geometry;
}
