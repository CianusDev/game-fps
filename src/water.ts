import * as THREE from 'three';
import { segmentBox, type Box, type Colliders, type Vec3 } from './physics';
import type { Soldier, Zone } from './soldiers';
import { Splashes } from './splashes';

export const JET_SPEED = 62;
export const JET_GRAVITY = 6;
export const JET_DAMAGE = 9;
/** Dégâts d'un jet de soldat sur le joueur. */
export const BOT_DAMAGE = 5;
const HEAD_BONUS = 2;
const JET_LIFE = 2.2;
const MAX_JETS = 110;
const MAX_DROPS = 320;
/** Deux jets tirés à moins de cet intervalle forment un même filet d'eau continu. */
const LINKED = 0.16;

/** Qui tire : le joueur, ou un soldat. */
export type Shooter = 'joueur' | Soldier;
interface Jet { pos: THREE.Vector3; vel: THREE.Vector3; origin: THREE.Vector3; life: number; shooter: Shooter; before: Jet | null; id: number; beforeId: number; ended: number; seed: number }
interface Drop { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }
export interface Hit { target: Soldier; zone: Zone; soaked: boolean; distance: number }
export interface Listener {
  onHit(hit: Hit): void;
  /** Un jet de soldat touche le joueur. */
  onPlayer(from: Vec3, amount: number): void;
  onImpact(at: THREE.Vector3, shooter: Shooter): void;
}
/** Volume du joueur pour les jets ennemis. */
export interface Victim { alive: boolean; pos: Vec3; height: number }

const UP = new THREE.Vector3(0, 1, 0);
const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const direction = new THREE.Vector3();
const next = new THREE.Vector3();
const normal = new THREE.Vector3();
const tail = new THREE.Vector3();
const middle = new THREE.Vector3();

/** Filets d'eau, gouttes et impacts. Tout est préalloué pour rester fluide sur téléphone. */
export class Water {
  private readonly jets: Jet[] = Array.from({ length: MAX_JETS }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), origin: new THREE.Vector3(), life: 0, shooter: 'joueur' as Shooter, before: null, id: 0, beforeId: 0, ended: 9, seed: Math.random() }));
  private readonly drops: Drop[] = Array.from({ length: MAX_DROPS }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, size: 1 }));
  private readonly last = new Map<Shooter, { jet: Jet; id: number; at: number; muzzle: THREE.Vector3 }>();
  private readonly splashes: Splashes;
  private nextJet = 0;
  private nextDrop = 0;
  private time = 0;
  private readonly jetMesh: THREE.InstancedMesh;
  private readonly dropMesh: THREE.InstancedMesh;

  constructor(scene: THREE.Scene, private readonly ground: (x: number, z: number) => number, private readonly listener: Listener) {
    this.splashes = new Splashes(scene);
    const liquid = (opacity: number) => new THREE.MeshStandardMaterial({ color: 0xd9eef6, roughness: 0.04, metalness: 0, transparent: true, opacity, envMapIntensity: 1.9, depthWrite: false });
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.jetMesh = instanced(new THREE.CylinderGeometry(0.016, 0.02, 1, 7, 1, true), liquid(0.5), MAX_JETS);
    this.dropMesh = instanced(new THREE.IcosahedronGeometry(0.02, 1), liquid(0.7), MAX_DROPS);
  }

  /** Bouche du canon à cet instant : le filet y reste attaché tant que le tir continue. */
  hold(shooter: Shooter, muzzle: THREE.Vector3): void { this.last.get(shooter)?.muzzle.copy(muzzle); }

  fire(origin: THREE.Vector3, dir: THREE.Vector3, shooter: Shooter = 'joueur'): void {
    const jet = this.jets[this.nextJet % MAX_JETS]!;
    const previous = this.last.get(shooter);
    const linked = previous && this.time - previous.at < LINKED && previous.jet !== jet;
    jet.id = ++this.nextJet;
    jet.before = linked ? previous.jet : null;
    jet.beforeId = linked ? previous.id : 0;
    jet.pos.copy(origin);
    jet.origin.copy(origin);
    jet.vel.copy(dir).multiplyScalar(JET_SPEED);
    jet.life = JET_LIFE;
    jet.ended = 0;
    jet.shooter = shooter;
    if (previous) { previous.jet = jet; previous.id = jet.id; previous.at = this.time; previous.muzzle.copy(origin); }
    else this.last.set(shooter, { jet, id: jet.id, at: this.time, muzzle: origin.clone() });
    for (let i = 0; i < 2; i++) this.drop(origin, normal.copy(dir).multiplyScalar(9 + Math.random() * 8), 1.1, 0.25, 0.7);
  }

  /** Gerbe et gouttes renvoyées par la surface touchée. */
  private splash(at: THREE.Vector3, away: THREE.Vector3, count: number, power: number, size: number): void {
    this.splashes.burst(at, away, size);
    for (let i = 0; i < count; i++) this.drop(at, direction.copy(away).multiplyScalar(power * (0.25 + Math.random() * 0.75)), power * 1.2, 0.35 + Math.random() * 0.4, 0.5 + Math.random() * 1.1);
  }

  private drop(at: THREE.Vector3, push: THREE.Vector3, chaos: number, life: number, size: number): void {
    const drop = this.drops[this.nextDrop++ % MAX_DROPS]!;
    drop.pos.copy(at);
    drop.vel.copy(push);
    drop.vel.x += (Math.random() - 0.5) * chaos * 1.6;
    drop.vel.y += (Math.random() - 0.2) * chaos * 1.2;
    drop.vel.z += (Math.random() - 0.5) * chaos * 1.6;
    drop.life = life;
    drop.size = size;
  }

  update(dt: number, colliders: Colliders, soldiers: readonly Soldier[], victim: Victim): void {
    this.time += dt;
    for (const jet of this.jets) {
      if (jet.life > 0) this.stepJet(jet, dt, colliders, soldiers, victim);
      else jet.ended += dt;
    }
    this.jets.forEach((jet, i) => this.jetMesh.setMatrixAt(i, this.shape(jet)));
    this.drops.forEach((drop, i) => {
      if (drop.life > 0) {
        drop.life -= dt;
        drop.vel.y -= 13 * dt;
        drop.pos.addScaledVector(drop.vel, dt);
        const speed = drop.vel.length();
        quaternion.setFromUnitVectors(UP, direction.copy(drop.vel).divideScalar(speed || 1));
        const size = drop.size * Math.min(1, drop.life * 5);
        matrix.compose(drop.pos, quaternion, scale.set(size, size * (1 + speed * 0.18), size));
      } else matrix.makeScale(0, 0, 0);
      this.dropMesh.setMatrixAt(i, matrix);
    });
    this.splashes.update(dt);
    this.jetMesh.instanceMatrix.needsUpdate = this.dropMesh.instanceMatrix.needsUpdate = true;
  }

  /** Tronçon d'eau entre ce jet et celui tiré juste après lui, ou le canon. */
  private shape(jet: Jet): THREE.Matrix4 {
    const { before } = jet;
    const newest = this.last.get(jet.shooter);
    // Le tronçon va de ce jet vers celui de devant. Un jet qui vient de toucher garde son point d'impact.
    const front = before && before.id === jet.beforeId && (before.life > 0 || before.ended < 0.1) ? before.pos : null;
    if (jet.life <= 0) return matrix.makeScale(0, 0, 0);
    if (front) tail.copy(jet.pos);
    const age = JET_LIFE - jet.life;
    if (newest?.jet === jet && this.time - newest.at < LINKED) tail.copy(newest.muzzle);
    else if (!front) tail.copy(jet.pos).addScaledVector(jet.vel, -Math.min(0.03, age));
    const head = front ?? jet.pos;
    direction.copy(head).sub(tail);
    const length = direction.length();
    if (length < 0.02 || length > 14) return matrix.makeScale(0, 0, 0);
    quaternion.setFromUnitVectors(UP, direction.divideScalar(length));
    // Le filet s'élargit et se disperse avec la distance.
    const width = 0.75 + Math.min(age * 2.6, 1.5) + Math.sin(jet.seed * 40 + this.time * 30) * 0.16;
    return matrix.compose(middle.copy(tail).add(head).multiplyScalar(0.5), quaternion, scale.set(width, length, width));
  }

  private stepJet(jet: Jet, dt: number, colliders: Colliders, soldiers: readonly Soldier[], victim: Victim): void {
    jet.life -= dt;
    jet.vel.y -= JET_GRAVITY * dt;
    next.copy(jet.pos).addScaledVector(jet.vel, dt);

    let first = Infinity;
    let struck: { target: Soldier; zone: Zone } | null = null;
    let facing = UP;
    const solid = colliders.cast(jet.pos, next);
    if (solid) {
      first = solid.t;
      facing = faceNormal(solid.box, direction.copy(jet.pos).lerp(next, solid.t));
    }
    const floor = Math.max(0, this.ground(next.x, next.z));
    if (next.y <= floor) {
      const from = Math.max(0, this.ground(jet.pos.x, jet.pos.z));
      const above = Math.max(0, jet.pos.y - from);
      const t = above / (above + floor - next.y + 1e-6);
      if (t < first) { first = t; facing = UP; }
    }
    let soaksPlayer = false;
    if (jet.shooter === 'joueur') {
      for (const target of soldiers) {
        const hit = target.hit(jet.pos, next);
        if (hit && hit.t < first) { first = hit.t; struck = { target, zone: hit.zone }; }
      }
    } else if (victim.alive) {
      const { x, y, z } = victim.pos;
      const t = segmentBox(jet.pos, next, { min: { x: x - 0.32, y, z: z - 0.32 }, max: { x: x + 0.32, y: y + victim.height, z: z + 0.32 } });
      if (t !== null && t < first) { first = t; soaksPlayer = true; }
    }
    if (first === Infinity) {
      if (Math.random() < dt * 14) this.drop(jet.pos, normal.copy(jet.vel).multiplyScalar(0.25), 1.4, 0.4, 0.7);
      jet.pos.copy(next);
      return;
    }
    jet.pos.lerp(next, first);
    jet.life = 0;
    if (soaksPlayer) {
      this.listener.onPlayer(jet.origin, BOT_DAMAGE);
      return;
    }
    if (struck) {
      this.splash(jet.pos, normal.copy(jet.vel).normalize().multiplyScalar(-1), 10, 2.4, struck.zone === 'tête' ? 1.25 : 1.05);
      const soaked = struck.target.soak(JET_DAMAGE * (struck.zone === 'tête' ? HEAD_BONUS : 1), jet.vel, jet.origin);
      if (soaked) this.splash(jet.pos, UP, 50, 4.6, 2.2);
      this.listener.onHit({ ...struck, soaked, distance: jet.pos.distanceTo(jet.origin) });
      return;
    }
    if (floor > 0 || solid) this.splashes.wet(jet.pos, facing);
    this.splash(jet.pos, facing, 8, 2.4, floor > 0 || solid ? 1.15 : 1.6);
    this.listener.onImpact(jet.pos, jet.shooter);
  }
}

/** Face de la boîte sur laquelle se trouve le point. */
function faceNormal(b: Box, p: Vec3): THREE.Vector3 {
  const gaps: [number, number, number, number][] = [
    [Math.abs(p.x - b.min.x), -1, 0, 0], [Math.abs(p.x - b.max.x), 1, 0, 0],
    [Math.abs(p.y - b.min.y), 0, -1, 0], [Math.abs(p.y - b.max.y), 0, 1, 0],
    [Math.abs(p.z - b.min.z), 0, 0, -1], [Math.abs(p.z - b.max.z), 0, 0, 1],
  ];
  const [, x, y, z] = gaps.reduce((best, g) => (g[0] < best[0] ? g : best));
  return normal.set(x, y, z);
}
