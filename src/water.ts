import * as THREE from 'three';
import { segmentBox, type Box } from './physics';
import type { Target } from './targets';

export const JET_SPEED = 34;
export const JET_GRAVITY = 5;
export const JET_DAMAGE = 8;
const JET_LIFE = 1.6;
const MAX_JETS = 64;
const MAX_DROPS = 320;

interface Particle { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }

const UP = new THREE.Vector3(0, 1, 0);
const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const direction = new THREE.Vector3();
const next = new THREE.Vector3();

function pool(size: number): Particle[] {
  return Array.from({ length: size }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, size: 1 }));
}

/** Jets d'eau et éclaboussures. Tout est préalloué pour rester fluide sur téléphone. */
export class Water {
  private readonly jets = pool(MAX_JETS);
  private readonly drops = pool(MAX_DROPS);
  private nextJet = 0;
  private nextDrop = 0;
  private readonly jetMesh: THREE.InstancedMesh;
  private readonly dropMesh: THREE.InstancedMesh;

  constructor(scene: THREE.Scene, private readonly onHit: (target: Target, soaked: boolean) => void) {
    const material = new THREE.MeshLambertMaterial({ color: 0x5fdcf2, emissive: 0x1f86a8, emissiveIntensity: 0.6 });
    this.jetMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 7, 5), material, MAX_JETS);
    this.dropMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 0), material, MAX_DROPS);
    for (const mesh of [this.jetMesh, this.dropMesh]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
    }
  }

  fire(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const jet = this.jets[this.nextJet++ % MAX_JETS]!;
    jet.pos.copy(origin);
    jet.vel.copy(dir).multiplyScalar(JET_SPEED);
    jet.life = JET_LIFE;
  }

  splash(at: THREE.Vector3, count: number, power: number): void {
    for (let i = 0; i < count; i++) {
      const drop = this.drops[this.nextDrop++ % MAX_DROPS]!;
      drop.pos.copy(at);
      drop.vel.set((Math.random() - 0.5) * 2, Math.random() * 1.3, (Math.random() - 0.5) * 2).multiplyScalar(power);
      drop.life = 0.35 + Math.random() * 0.35;
      drop.size = 0.6 + Math.random() * power * 0.3;
    }
  }

  update(dt: number, boxes: readonly Box[], targets: readonly Target[]): void {
    this.jets.forEach((jet, i) => {
      if (jet.life > 0) this.stepJet(jet, dt, boxes, targets);
      if (jet.life > 0) {
        quaternion.setFromUnitVectors(UP, direction.copy(jet.vel).normalize());
        matrix.compose(jet.pos, quaternion, scale.set(1, 4.5, 1));
      } else {
        matrix.makeScale(0, 0, 0);
      }
      this.jetMesh.setMatrixAt(i, matrix);
    });
    this.drops.forEach((drop, i) => {
      if (drop.life > 0) {
        drop.life -= dt;
        drop.vel.y -= 12 * dt;
        drop.pos.addScaledVector(drop.vel, dt);
      }
      const size = drop.life > 0 && drop.pos.y > -0.8 ? drop.size * Math.min(1, drop.life * 4) : 0;
      matrix.makeScale(size, size, size).setPosition(drop.pos);
      this.dropMesh.setMatrixAt(i, matrix);
    });
    this.jetMesh.instanceMatrix.needsUpdate = true;
    this.dropMesh.instanceMatrix.needsUpdate = true;
  }

  private stepJet(jet: Particle, dt: number, boxes: readonly Box[], targets: readonly Target[]): void {
    jet.life -= dt;
    jet.vel.y -= JET_GRAVITY * dt;
    next.copy(jet.pos).addScaledVector(jet.vel, dt);

    let first = Infinity;
    let struck: Target | null = null;
    // Le sable s'arrête au bord de l'île ; plus loin, le jet tombe dans la mer.
    const floor = Math.hypot(next.x, next.z) < 39.5 ? 0 : -0.8;
    if (next.y <= floor) first = Math.max(0, (jet.pos.y - floor) / (jet.pos.y - next.y));
    for (const b of boxes) {
      const t = segmentBox(jet.pos, next, b);
      if (t !== null && t < first) first = t;
    }
    for (const target of targets) {
      const t = target.hit(jet.pos, next);
      if (t !== null && t < first) { first = t; struck = target; }
    }

    if (first === Infinity) {
      jet.pos.copy(next);
      return;
    }
    jet.pos.lerp(next, first);
    jet.life = 0;
    this.splash(jet.pos, struck ? 6 : 3, struck ? 2.2 : 1.5);
    if (struck) {
      const soaked = struck.soak(JET_DAMAGE);
      if (soaked) this.splash(jet.pos, 60, 5);
      this.onHit(struck, soaked);
    }
  }
}
