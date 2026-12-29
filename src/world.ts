import * as THREE from 'three';
import type { Assets } from './assets';
import { box, type Box } from './physics';

export const ISLAND_RADIUS = 38;

export interface RefillSpot { x: number; z: number; radius: number }

export interface World {
  boxes: Box[];
  refills: RefillSpot[];
  update(time: number): void;
}

const SAND = 0xf6dda6, WET_SAND = 0xe0bf82, SEA = 0x18a9b8, WATER = 0x4fd6ea, RIM = 0xfff7ea;
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });

export function buildWorld(scene: THREE.Scene, assets: Assets, shadows: boolean): World {
  const boxes: Box[] = [];

  scene.background = new THREE.Color(0x9fe3f2);
  scene.fog = new THREE.Fog(0x9fe3f2, 55, 190);
  scene.add(new THREE.HemisphereLight(0xe8faff, 0xe0b878, 2.1));
  const sun = new THREE.DirectionalLight(0xfff1cf, 2.4);
  sun.position.set(28, 42, 16);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 110 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
  }
  scene.add(sun);

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, cast = shadows) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = shadows;
    scene.add(mesh);
    return mesh;
  };

  /** Pose un modèle au sol, à la hauteur voulue en mètres, et rend son encombrement. */
  const place = (name: string, x: number, z: number, height: number, turn = 0, y = 0): THREE.Box3 => {
    const model = assets.model(name, shadows);
    model.scale.multiplyScalar(height / new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y);
    model.rotation.y = turn;
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.add(new THREE.Vector3(x - center.x, y - bounds.min.y, z - center.z));
    scene.add(model);
    return new THREE.Box3().setFromObject(model);
  };
  /** Comme `place`, mais le modèle bloque les joueurs et l'eau. À tourner par quarts de tour. */
  const solid = (...args: Parameters<typeof place>) => {
    const { min, max } = place(...args);
    boxes.push({ min: { ...min }, max: { ...max } });
  };

  // Mer et île
  const sea = add(new THREE.CircleGeometry(260, 48), lambert(SEA), 0, -0.9, 0, false);
  sea.rotation.x = -Math.PI / 2;
  add(new THREE.CylinderGeometry(41, 45, 1.1, 64), lambert(WET_SAND), 0, -0.6, 0, false);
  add(new THREE.CylinderGeometry(39.5, 41, 1, 64), lambert(SAND), 0, -0.5, 0, false);

  // Piscine : aucun modèle libre ne convenait, elle est donc construite ici. On peut entrer dans l'eau.
  const pool = { x: -12, z: -4, w: 11, d: 8 };
  for (const [x, z, w, d] of [
    [pool.x, pool.z - pool.d / 2, pool.w + 1, 0.6], [pool.x, pool.z + pool.d / 2, pool.w + 1, 0.6],
    [pool.x - pool.w / 2, pool.z, 0.6, pool.d - 0.6], [pool.x + pool.w / 2, pool.z, 0.6, pool.d - 0.6],
  ] as const) {
    add(new THREE.BoxGeometry(w, 0.55, d), lambert(RIM), x, 0.275, z);
    boxes.push(box(x, 0, z, w, 0.55, d));
  }
  const water = new THREE.MeshLambertMaterial({ color: WATER, transparent: true, opacity: 0.85 });
  const poolWater = add(new THREE.PlaneGeometry(pool.w, pool.d), water, pool.x, 0.38, pool.z, false);
  poolWater.rotation.x = -Math.PI / 2;

  const well = { x: 13, z: 5 };
  solid('props/building-well', well.x, well.z, 3, Math.PI / 2);

  // Maisons : gros obstacles pour se cacher
  solid('town/building-type-a', -12, -26, 6.5, 0);
  solid('town/building-type-c', 9, 28, 6.5, Math.PI);

  // Tentes : on peut entrer dessous
  const tent = (name: string, x: number, z: number, walls: readonly (readonly [number, number, number, number])[]) => {
    const { min, max } = place(name, x, z, 3);
    const w = max.x - min.x, d = max.z - min.z;
    boxes.push(box(x, 2.45, z, w, 0.5, d));
    for (const [px, pz, sx, sz] of walls) boxes.push(box(x + px * w, 0, z + pz * d, sx * w, 2.45, sz * d));
  };
  const posts = [[-0.48, -0.48, 0.03, 0.03], [0.48, -0.48, 0.03, 0.03], [-0.48, 0.48, 0.03, 0.03], [0.48, 0.48, 0.03, 0.03]] as const;
  tent('town/tent', 9, -22, posts);
  tent('town/tent', -13, 6, posts);
  tent('town/tent-closed', 24, 14, [[-0.48, 0, 0.04, 1], [0.48, 0, 0.04, 1], [0, -0.48, 1, 0.04]]);

  const crates: [number, number, number, number][] = [
    [3, 0, -7, 1.2], [4.3, 0, -7, 1.2], [4.3, 1.2, -7, 1.2], [-3, 0, 7, 1.2], [16, 0, -8, 1.2], [17.3, 0, -8, 1.2],
    [17.3, 0, -9.3, 1.2], [17.3, 1.2, -9.3, 1.2], [-21, 0, 12, 1.2], [6, 0, 15, 1.2], [26, 0, 4, 1.2], [-26, 0, -9, 1.2],
  ];
  for (const [x, y, z, h] of crates) solid('props/box-large', x, z, h, 0, y);
  for (const [x, z] of [[1.6, -7.2], [-19.4, 12.2], [7.6, 15.2], [27, 5.6], [-4.4, 7.3]] as const) solid('props/barrel-large', x, z, 1.25);

  // Palmiers : seul le tronc bloque
  const palms = ['tree-palm', 'tree-palm-tall', 'tree-palm-bend', 'tree-palm-detailed-tall'];
  const palmSpots = [[-24, -20], [20, -22], [31, 10], [-31, 4], [20, 26], [-17, 27], [-33, -11], [0, -33], [33, -6], [-4, 32], [12, -30], [-26, 18]] as const;
  palmSpots.forEach(([x, z], i) => {
    place(`nature/${palms[i % palms.length]}`, x, z, 6 + (i % 3) * 0.8, i * 1.3);
    boxes.push(box(x, 0, z, 0.7, 5, 0.7));
  });

  for (const [name, x, z, h] of [['rock-large-a', 24, -13, 1.5], ['rock-large-c', -28, -2, 1.1], ['rock-large-c', 2, 20, 1], ['rock-small-c', 29, -1, 1.1]] as const) {
    solid(`nature/${name}`, x, z, h);
  }
  place('nature/canoe', 34, 14, 0.7, 0.8);
  place('nature/canoe', -34, -4, 0.7, 2.6);

  // Plantes décoratives, réparties de façon fixe par la spirale du tournesol
  const plants = [['grass-large', 0.7], ['plant-bush-large', 0.9], ['flower-yellow-a', 0.6], ['flower-red-a', 0.7]] as const;
  for (let i = 0; i < 46; i++) {
    const radius = 11 + 25 * Math.sqrt(i / 46);
    const x = Math.cos(i * 2.4) * radius;
    const z = Math.sin(i * 2.4) * radius;
    if (boxes.some((b) => x > b.min.x - 1 && x < b.max.x + 1 && z > b.min.z - 1 && z < b.max.z + 1)) continue;
    if (Math.abs(x - pool.x) < pool.w / 2 + 1 && Math.abs(z - pool.z) < pool.d / 2 + 1) continue;
    const [name, height] = plants[i % plants.length]!;
    place(`nature/${name}`, x, z, height, i);
  }

  return {
    boxes,
    refills: [{ x: pool.x, z: pool.z, radius: 6.5 }, { ...well, radius: 3.6 }],
    update(time) {
      poolWater.position.y = 0.38 + Math.sin(time * 1.7) * 0.025;
      sea.position.y = -0.9 + Math.sin(time * 0.8) * 0.06;
    },
  };
}
