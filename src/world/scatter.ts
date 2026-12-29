import * as THREE from 'three';
import type { Assets, ModelName } from '../assets';
import { box, type Colliders } from '../physics';

interface Placed { matrix: THREE.Matrix4; color: THREE.Color | null }
interface PlaceOptions { turn?: number; scale?: number; color?: number; solid?: boolean; shrink?: number }
const AREA = 64;
/** Rochers et bouées sont clairsemés : des lots plus larges suffisent. */
const WIDE = 170;
const SPARSE: ModelName[] = ['rock1', 'rock3', 'buoy'];
const SMALL = 4;
const up = new THREE.Vector3(0, 1, 0);

/** Pose des objets et les dessine par lots : cent conteneurs coûtent quelques appels de rendu. */
export class Scatter {
  private readonly lots = new Map<string, { model: ModelName; items: Placed[] }>();
  private readonly bounds = new Map<ModelName, THREE.Box3>();
  private readonly small: { mesh: THREE.InstancedMesh; x: number; z: number }[] = [];
  private readonly parts = new Map<ModelName, ReturnType<Assets['parts']>>();

  constructor(private readonly assets: Assets, private readonly colliders: Colliders, private readonly range: number) {}

  size(model: ModelName): THREE.Box3 {
    let bounds = this.bounds.get(model);
    if (!bounds) {
      bounds = new THREE.Box3();
      for (const part of this.of(model)) {
        part.geometry.computeBoundingBox();
        bounds.union(part.geometry.boundingBox!);
      }
      this.bounds.set(model, bounds);
    }
    return bounds;
  }

  /** `y` est la hauteur du bas de l'objet. */
  place(model: ModelName, x: number, y: number, z: number, options: PlaceOptions = {}): void {
    const { turn = 0, scale = 1, color, solid = true, shrink = 1 } = options;
    const b = this.size(model);
    const center = b.getCenter(new THREE.Vector3());
    const offset = new THREE.Vector3(-center.x, -b.min.y, -center.z).multiplyScalar(scale).applyAxisAngle(up, turn);
    const matrix = new THREE.Matrix4().compose(offset.add(new THREE.Vector3(x, y, z)), new THREE.Quaternion().setFromAxisAngle(up, turn), new THREE.Vector3(scale, scale, scale));
    const area = SPARSE.includes(model) ? WIDE : AREA;
    const key = `${model}:${Math.floor(x / area)}:${Math.floor(z / area)}`;
    const lot = this.lots.get(key) ?? { model, items: [] };
    lot.items.push({ matrix, color: color === undefined ? null : new THREE.Color(color) });
    this.lots.set(key, lot);
    if (!solid) return;
    const s = b.getSize(new THREE.Vector3()).multiplyScalar(scale * shrink);
    const cos = Math.abs(Math.cos(turn));
    const sin = Math.abs(Math.sin(turn));
    this.colliders.add(box(x, y, z, s.x * cos + s.z * sin, s.y / shrink, s.x * sin + s.z * cos));
  }

  build(scene: THREE.Scene): void {
    for (const { model, items } of this.lots.values()) {
      for (const part of this.of(model)) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, items.length);
        items.forEach((item, i) => {
          mesh.setMatrixAt(i, item.matrix);
          if (item.color) mesh.setColorAt(i, item.color);
        });
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        scene.add(mesh);
        const size = this.size(model).getSize(new THREE.Vector3());
        if (Math.max(size.x, size.y, size.z) < SMALL && !SPARSE.includes(model)) this.small.push({ mesh, x: mesh.boundingSphere!.center.x, z: mesh.boundingSphere!.center.z });
      }
    }
  }

  /** Les petits objets lointains ne font que quelques pixels : on ne les dessine pas. */
  update(eye: THREE.Vector3): void {
    for (const s of this.small) s.mesh.visible = Math.hypot(s.x - eye.x, s.z - eye.z) < this.range + s.mesh.boundingSphere!.radius;
  }

  private of(model: ModelName) {
    let parts = this.parts.get(model);
    if (!parts) this.parts.set(model, (parts = this.assets.parts(model)));
    return parts;
  }
}
