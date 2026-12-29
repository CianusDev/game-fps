import * as THREE from 'three';
import type { Box, Colliders, Vec3 } from './physics';
import type { Target, Zone } from './targets';

export const JET_SPEED = 62;
export const JET_GRAVITY = 6;
export const JET_DAMAGE = 9;
const HEAD_BONUS = 2;
const JET_LIFE = 2.2;
const MAX_JETS = 48;
const MAX_DROPS = 260;
const MAX_MIST = 90;
const MAX_STAINS = 90;
const STAIN_LIFE = 9;

interface Particle { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }
interface Stain { matrix: THREE.Matrix4; life: number; size: number }
export interface Hit { target: Target; zone: Zone; soaked: boolean; distance: number }

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const direction = new THREE.Vector3();
const next = new THREE.Vector3();
const normal = new THREE.Vector3();

const pool = (size: number): Particle[] => Array.from({ length: size }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, size: 1 }));

/** Jets, gouttes, brume et traces mouillées. Tout est préalloué pour rester fluide sur téléphone. */
export class Water {
  private readonly jets = pool(MAX_JETS);
  private readonly origins = Array.from({ length: MAX_JETS }, () => new THREE.Vector3());
  private readonly drops = pool(MAX_DROPS);
  private readonly mist = pool(MAX_MIST);
  private readonly stains: Stain[] = Array.from({ length: MAX_STAINS }, () => ({ matrix: new THREE.Matrix4(), life: 0, size: 1 }));
  private nextJet = 0;
  private nextDrop = 0;
  private nextMist = 0;
  private nextStain = 0;
  private readonly jetMesh: THREE.InstancedMesh;
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly stainMesh: THREE.InstancedMesh;
  private readonly mistPoints: THREE.Points;

  constructor(scene: THREE.Scene, private readonly ground: (x: number, z: number) => number, private readonly onHit: (hit: Hit) => void, private readonly onImpact: (at: THREE.Vector3) => void) {
    const liquid = new THREE.MeshStandardMaterial({ color: 0xd6f1fb, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.62, envMapIntensity: 1.8, depthWrite: false });
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.jetMesh = instanced(new THREE.SphereGeometry(0.03, 8, 6), liquid, MAX_JETS);
    this.dropMesh = instanced(new THREE.IcosahedronGeometry(0.022, 0), liquid, MAX_DROPS);
    this.stainMesh = instanced(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({
      color: 0x05090b, map: stainTexture(), roughness: 0.18, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3,
    }), MAX_STAINS);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_MIST * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_MIST * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.mistPoints = new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.75, map: puffTexture(), vertexColors: true, transparent: true, depthWrite: false }));
    this.mistPoints.frustumCulled = false;
    scene.add(this.mistPoints);
  }

  fire(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const slot = this.nextJet++ % MAX_JETS;
    const jet = this.jets[slot]!;
    jet.pos.copy(origin);
    this.origins[slot]!.copy(origin);
    jet.vel.copy(dir).multiplyScalar(JET_SPEED);
    jet.life = JET_LIFE;
    for (let i = 0; i < 2; i++) this.drop(origin, normal.copy(dir).multiplyScalar(7 + Math.random() * 6), 1.3, 0.25, 0.8);
  }

  /** Éclaboussure orientée par la surface touchée. */
  splash(at: THREE.Vector3, away: THREE.Vector3, count: number, power: number): void {
    for (let i = 0; i < count; i++) this.drop(at, direction.copy(away).multiplyScalar(power * (0.3 + Math.random() * 0.7)), power * 1.1, 0.3 + Math.random() * 0.4, 0.6 + Math.random() * 1.1);
    for (let i = 0; i < Math.ceil(count / 7); i++) {
      const m = this.mist[this.nextMist++ % MAX_MIST]!;
      m.pos.copy(at);
      m.vel.copy(away).multiplyScalar(0.8).add(direction.randomDirection().multiplyScalar(0.5));
      m.life = 1;
      m.size = 0.2 + Math.random() * 0.16;
    }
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

  private stain(at: THREE.Vector3, facing: THREE.Vector3): void {
    const s = this.stains[this.nextStain++ % MAX_STAINS]!;
    s.life = STAIN_LIFE;
    s.size = 0.28 + Math.random() * 0.3;
    quaternion.setFromUnitVectors(FORWARD, facing);
    s.matrix.compose(next.copy(at).addScaledVector(facing, 0.012), quaternion, scale.set(1, 1, 1));
  }

  update(dt: number, colliders: Colliders, targets: readonly Target[]): void {
    this.jets.forEach((jet, i) => {
      if (jet.life > 0) this.stepJet(jet, this.origins[i]!, dt, colliders, targets);
      if (jet.life > 0) {
        quaternion.setFromUnitVectors(UP, direction.copy(jet.vel).normalize());
        // Le jet s'étire au départ, puis s'épaissit en se dispersant.
        const age = JET_LIFE - jet.life;
        const width = 0.7 + Math.min(age * 2.2, 1.4);
        matrix.compose(jet.pos, quaternion, scale.set(width, Math.min(24, 5 + age * 260), width));
      } else matrix.makeScale(0, 0, 0);
      this.jetMesh.setMatrixAt(i, matrix);
    });
    this.drops.forEach((drop, i) => {
      if (drop.life > 0) {
        drop.life -= dt;
        drop.vel.y -= 13 * dt;
        drop.pos.addScaledVector(drop.vel, dt);
        quaternion.setFromUnitVectors(UP, direction.copy(drop.vel).normalize());
        const size = drop.size * Math.min(1, drop.life * 5);
        matrix.compose(drop.pos, quaternion, scale.set(size, size * (1 + drop.vel.length() * 0.22), size));
      } else matrix.makeScale(0, 0, 0);
      this.dropMesh.setMatrixAt(i, matrix);
    });
    this.stains.forEach((s, i) => {
      s.life = Math.max(0, s.life - dt);
      const size = s.size * Math.min(1, s.life * 0.5) * Math.min(1, (STAIN_LIFE - s.life) * 9 + 0.3);
      this.stainMesh.setMatrixAt(i, matrix.copy(s.matrix).scale(scale.set(size, size, 1)));
    });
    const { position, color } = this.mistPoints.geometry.attributes as Record<'position' | 'color', THREE.BufferAttribute>;
    this.mist.forEach((m, i) => {
      if (m.life > 0) {
        m.life = Math.max(0, m.life - dt * 2.4);
        m.vel.multiplyScalar(Math.exp(-3 * dt));
        m.pos.addScaledVector(m.vel, dt);
      }
      position.setXYZ(i, m.pos.x, m.life > 0 ? m.pos.y : -50, m.pos.z);
      color.setXYZW(i, 0.86, 0.93, 0.96, m.life * m.size);
    });
    position.needsUpdate = color.needsUpdate = true;
    this.jetMesh.instanceMatrix.needsUpdate = this.dropMesh.instanceMatrix.needsUpdate = this.stainMesh.instanceMatrix.needsUpdate = true;
  }

  private stepJet(jet: Particle, origin: THREE.Vector3, dt: number, colliders: Colliders, targets: readonly Target[]): void {
    jet.life -= dt;
    jet.vel.y -= JET_GRAVITY * dt;
    next.copy(jet.pos).addScaledVector(jet.vel, dt);

    let first = Infinity;
    let struck: { target: Target; zone: Zone } | null = null;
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
    for (const target of targets) {
      const hit = target.hit(jet.pos, next);
      if (hit && hit.t < first) { first = hit.t; struck = { target, zone: hit.zone }; }
    }
    if (first === Infinity) {
      jet.pos.copy(next);
      return;
    }
    jet.pos.lerp(next, first);
    jet.life = 0;
    if (struck) {
      this.splash(jet.pos, normal.copy(jet.vel).normalize().multiplyScalar(-0.6), 9, 2.4);
      const soaked = struck.target.soak(JET_DAMAGE * (struck.zone === 'tête' ? HEAD_BONUS : 1), jet.vel);
      if (soaked) this.splash(jet.pos, UP, 60, 4.6);
      this.onHit({ ...struck, soaked, distance: jet.pos.distanceTo(origin) });
      return;
    }
    const wet = jet.pos.clone();
    if (floor > 0 || facing !== UP || solid) this.stain(wet, facing);
    this.splash(wet, facing, 6, 2);
    this.onImpact(wet);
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

function paint(size: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!);
  return new THREE.CanvasTexture(canvas);
}
const blob = (c: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) => {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(0.7, `rgba(255,255,255,${alpha * 0.8})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
};
const puffTexture = () => paint(64, (c) => blob(c, 32, 32, 32, 1));
const stainTexture = () => paint(128, (c) => {
  blob(c, 64, 64, 40, 1);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + Math.sin(i * 7) * 0.3;
    const d = 28 + ((i * 37) % 24);
    blob(c, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 5 + ((i * 13) % 9), 0.95);
  }
});
