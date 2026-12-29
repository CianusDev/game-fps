import * as THREE from 'three';
import { box, type Colliders } from '../physics';
import { cellRandom, QUAY, type Terrain } from '../terrain';
import type { Builder } from './builder';
import type { Scatter } from './scatter';

export interface Refill { x: number; y: number; z: number; radius: number }
const PAINT = [0x9a3b2c, 0x2f5573, 0xb9b4a6, 0x4b6a4c, 0xc08a35, 0x5a6268];
const QUARTER = Math.PI / 2;

/** Aménage les lieux de l'île. Renvoie les points d'eau. */
export function buildPlaces(terrain: Terrain, scatter: Scatter, builder: Builder, colliders: Colliders, scene: THREE.Scene): Refill[] {
  const refills: Refill[] = [];
  const ground = (x: number, z: number) => terrain.height(x, z);
  const hydrant = (x: number, z: number, turn = 0) => {
    const y = ground(x, z);
    scatter.place('hydrant', x, y - 0.03, z, { turn, scale: 1.15 });
    refills.push({ x, y, z, radius: 2.4 });
  };
  const container = (x: number, z: number, level: number, turn: number, paint: number) =>
    scatter.place('container', x, ground(x, z) + level * 2.62, z, { turn, scale: 1.14, color: PAINT[paint % PAINT.length]! });

  // --- Port : allées de conteneurs autour d'une cour centrale.
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 10; col++) {
      const x = -53 + col * 8.8 + (row % 2) * 2;
      const z = 141 + row * 9.4;
      if (Math.hypot(x + 8, z - 156) < 10 || x > 36) continue;
      const roll = cellRandom(row, col, 21);
      const levels = roll < 0.2 ? 0 : roll < 0.6 ? 1 : roll < 0.87 ? 2 : 3;
      const across = cellRandom(row, col, 22) < 0.24;
      for (let level = 0; level < levels; level++) {
        container(x + (cellRandom(row, col, 30 + level) - 0.5) * 0.5, z, level, across ? QUARTER : 0, Math.floor(cellRandom(row, col, 40 + level) * 6));
      }
    }
  }
  builder.hangar({ x: 19, y: QUAY.y, z: 126 }, 32, 15, 6.6);
  scatter.place('crate', 12, QUAY.y, 122, { turn: 0.2 });
  scatter.place('crate', 13.6, QUAY.y, 121.6, { turn: -0.1 });
  scatter.place('milcrate', 24, QUAY.y, 130, { turn: 0.1, scale: 1.2 });
  scatter.place('generator', 28, QUAY.y, 121, { scale: 1.5 });
  scatter.place('drum', 18, QUAY.y, 131);
  scatter.place('barrel', 18.8, QUAY.y, 131.3);
  scatter.place('barrel', 18.3, QUAY.y, 130.3);
  builder.crane({ x: -34, y: QUAY.y, z: 172 });
  builder.crane({ x: 14, y: QUAY.y, z: 172 });
  const quay = { x: (QUAY.minX + QUAY.maxX) / 2, y: 0, z: 0 };
  builder.block('concrete', quay, 0, -8, QUAY.z - 2, QUAY.maxX - QUAY.minX, 8 + QUAY.y + 0.06, 6);
  for (let x = QUAY.minX + 4; x < QUAY.maxX; x += 12) builder.block('dark', { x, y: QUAY.y, z: QUAY.z + 0.3 }, 0, 0.05, 0, 0.5, 0.45, 0.5);
  for (const [x, z, turn] of [[-20, 160, 0.1], [2, 150, QUARTER], [-12, 149, 0], [-26, 146, QUARTER], [8, 164, 0.2]] as const) scatter.place('barrier', x, QUAY.y - 0.03, z, { turn, scale: 1.1 });
  for (const [x, z] of [[-6, 153], [-5.2, 153.4], [-5.6, 154.2], [-46, 146], [-45.2, 146.5], [30, 166]] as const) scatter.place(cellRandom(x * 10, z) > 0.5 ? 'barrel' : 'drum', x, QUAY.y, z, { turn: x });
  scatter.place('tyre', -13, QUAY.y, 163, { solid: false });
  scatter.place('lifebuoy', -40.6, QUAY.y + 1.4, 165.4, { solid: false });
  scatter.place('utility', 1.5, QUAY.y, 135.2);
  hydrant(-8, 157);
  hydrant(-3, 128, 1);
  hydrant(33, 158, 2);

  // Hangar sur pilotis au bout du quai.
  scatter.place('shack', 51, -2.65 + 2.3, 160, { solid: false });
  colliders.add(box(51, -6, 162, 18.2, 8.3, 13.4), box(51, 2.3, 161.5, 12, 11, 9.5));
  for (const [x, z] of [[70, 214], [-86, 208], [24, 226], [-205, 60], [214, -20]] as const) scatter.place('buoy', x, -0.6, z, { solid: false });

  // --- Village : maisons ouvertes autour d'une place.
  const house = (x: number, z: number, quarter: number, finish: 'plaster' | 'blue' | 'ruin' | 'concrete', w: number, d: number, floors: number) =>
    builder.house({ x, y: ground(x, z) + 0.1, z, quarter }, finish, w, d, floors);
  house(80, -62, 0, 'plaster', 11, 9, 2);
  house(98, -66, 0, 'blue', 10, 8, 1);
  house(117, -63, 0, 'ruin', 11, 9, 2);
  house(74, -42, 1, 'ruin', 10, 8, 1);
  house(122, -42, 3, 'plaster', 12, 9, 2);
  house(78, -20, 2, 'blue', 11, 9, 2);
  house(112, -20, 2, 'concrete', 11, 8, 1);
  scatter.place('car', 92, 9, -50, { turn: 0.5 });
  scatter.place('car', 104, 9, -30, { turn: 2.1 });
  for (const [x, z, turn] of [[88, -36, 0.3], [106, -52, 1.2], [96, -26, 0]] as const) scatter.place('block', x, 8.95, z, { turn, scale: 1.1 });
  for (const [x, z] of [[86, -56], [87.4, -56.3], [110, -58], [117, -27], [70, -30]] as const) scatter.place('crate', x, 9, z, { turn: x, scale: 0.95 });
  scatter.place('generator', 90, 9, -63, { scale: 1.4 });
  scatter.place('utility', 105.4, 9, -61.4);
  hydrant(98, -41);
  hydrant(84, -50, 1);
  hydrant(114, -34, 2);
  waterTower(builder, 134, ground(134, -66), -66);
  refills.push({ x: 134, y: ground(134, -66), z: -66, radius: 5 });

  // --- Phare sur sa pointe rocheuse.
  const cape = { x: -166, y: 17, z: -72 };
  scatter.place('lighthouse', cape.x, cape.y - 0.1, cape.z, { solid: false });
  colliders.add(box(cape.x - 4.7, cape.y, cape.z, 7.4, 24, 7.4), box(cape.x + 4.7, cape.y, cape.z, 8.6, 7.6, 7.4));
  scatter.place('block', -156, 17, -64, { turn: 0.4 });
  scatter.place('crate', -158, 17, -79, { turn: 0.2 });
  scatter.place('barrel', -157, 17, -78);
  hydrant(-160, -63, 1);

  // --- Dépôt militaire au carrefour.
  for (const [x, z, level, turn, paint] of [[-110, 36, 0, 0, 3], [-110, 36, 1, 0, 3], [-110, 53, 0, QUARTER, 5], [-84, 33, 0, QUARTER, 3], [-81, 54, 0, 0, 1], [-81, 54, 1, 0, 5]] as const) container(x, z, level, turn, paint);
  for (const [x, z, turn] of [[-102, 58, 0], [-88, 27, 0.2], [-78, 44, QUARTER], [-116, 45, QUARTER]] as const) scatter.place('barrier', x, ground(x, z) - 0.05, z, { turn, scale: 1.1 });
  for (const [x, z] of [[-90, 50], [-91.6, 50.4], [-104, 40], [-86, 41]] as const) scatter.place('milcrate', x, ground(x, z), z, { turn: x, scale: 1.3 });
  scatter.place('generator', -100, ground(-100, 32), 32, { scale: 1.5, turn: 0.4 });
  scatter.place('car', -92, ground(-92, 60), 60, { turn: 1.4 });
  hydrant(-98, 50);

  // --- Belvédère au sommet.
  const summit = ground(-14, -88);
  builder.house({ x: -14, y: summit + 0.4, z: -88, quarter: 0 }, 'concrete', 10, 8, 1);
  for (const [x, z, turn] of [[-24, -76, 0.6], [-4, -75, -0.5], [-14, -100, 0]] as const) scatter.place('block', x, ground(x, z) - 0.15, z, { turn, scale: 1.2 });
  hydrant(-22, -84);

  // --- Points d'eau et repères le long des routes.
  hydrant(41, 57, 0.5);
  hydrant(-60, 10, 0.5);
  scatter.place('car', 63, ground(63, 18) - 0.05, 18, { turn: -0.5 });
  scatter.place('barrier', -36, ground(-36, 96) - 0.05, 96, { turn: 0.8 });

  // --- Rochers sur les pentes et le rivage.
  for (let j = -20; j < 20; j++) {
    for (let i = -20; i < 20; i++) {
      const x = (i + cellRandom(i, j, 50)) * 12;
      const z = (j + cellRandom(i, j, 51)) * 12;
      const h = ground(x, z);
      const shore = h > -0.8 && h < 1.6;
      if (h < -0.8 || terrain.road(x, z) < 7 || terrain.padDistance(x, z) < 5) continue;
      const slope = terrain.slope(x, z);
      if (cellRandom(i, j, 52) > (shore ? 0.3 : 0.1 + slope * 0.6)) continue;
      const scale = 0.5 + cellRandom(i, j, 53) ** 2 * 1.5;
      scatter.place(cellRandom(i, j, 54) > 0.5 ? 'rock1' : 'rock3', x, h - 0.35 * scale, z, { turn: cellRandom(i, j, 55) * 6, scale, shrink: 0.72 });
    }
  }
  for (const [x, z, turn, scale] of [[-188, -66, 1.6, 1], [-183, -88, 0.6, 1.1], [-184, -48, 2.4, 0.9]] as const) scatter.place('cliff', x, ground(x, z) - 3, z, { turn, scale, solid: false });

  markers(scene, refills);
  return refills;
}

function waterTower(builder: Builder, x: number, y: number, z: number): void {
  const frame = { x, y, z };
  for (const lx of [-2.6, 2.6]) for (const lz of [-2.6, 2.6]) builder.block('dark', frame, lx, -1, lz, 0.45, 12, 0.45);
  for (const h of [3.5, 7]) {
    for (const s of [-2.6, 2.6]) { builder.block('dark', frame, 0, h, s, 5.2, 0.25, 0.25, false); builder.block('dark', frame, s, h, 0, 0.25, 0.25, 5.2, false); }
  }
  builder.block('dark', frame, 0, 11, 0, 7.4, 0.3, 7.4);
  builder.block('iron', frame, 0, 11.3, 0, 5.8, 4.6, 5.8);
  builder.block('dark', frame, 0, 15.9, 0, 6.2, 0.3, 6.2, false);
  builder.block('iron', frame, 0, -0.5, 0, 0.5, 11.5, 0.5);
}

/** Lueur au sol qui signale un point d'eau, discrète mais lisible de loin. */
function markers(scene: THREE.Scene, refills: Refill[]): void {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const glow = c.createRadialGradient(64, 64, 20, 64, 64, 62);
  glow.addColorStop(0, 'rgba(90,205,255,0.03)');
  glow.addColorStop(0.8, 'rgba(90,205,255,0.10)');
  glow.addColorStop(0.93, 'rgba(170,235,255,0.55)');
  glow.addColorStop(1, 'rgba(90,205,255,0)');
  c.fillStyle = glow;
  c.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const r of refills) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.radius * 2, r.radius * 2), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(r.x, r.y + 0.07, r.z);
    scene.add(mesh);
  }
}
