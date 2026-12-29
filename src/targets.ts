import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Assets } from './assets';
import { fits, segmentSphere, STAND_HEIGHT, type Colliders, type Vec3 } from './physics';
import { cellRandom, ZONES, type Terrain, type Zone as Place } from './terrain';
import { rifle, soldierMaterial } from './weapon';

const RESPAWN_DELAY = 6;
const DRY_DELAY = 4;
const DRY_PER_SECOND = 14;
const RUN_SPEED = 3.6;
const SHADOW_WITHIN = 40;
const frustum = new THREE.Frustum();
const sphere = new THREE.Sphere(new THREE.Vector3(), 1.4);
/** Nombre de soldats par lieu, dans l'ordre de `ZONES`. */
const PER_ZONE = [8, 7, 2, 5, 2];

export type Zone = 'tête' | 'corps';
type ClipName = 'idle' | 'run' | 'hit' | 'death';

export class Target {
  readonly group = new THREE.Group();
  /** Sécheresse restante : à zéro, le soldat est éliminé. */
  dry = 100;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<ClipName, THREE.AnimationAction>;
  private readonly bar = new THREE.Group();
  private readonly fill: THREE.Mesh;
  private respawnIn = 0;
  private sinceHit = 99;
  private path: Vec3[] = [];
  private leg = 0;
  private pause = 0;
  private life = 0;
  private readonly meshes: THREE.Object3D[] = [];
  private shadow = true;

  constructor(readonly place: Place, private readonly index: number, assets: Assets, private readonly terrain: Terrain, private readonly colliders: Colliders, private readonly range: number) {
    const source = assets.model('soldier');
    const body = cloneSkinned(source.getObjectByName('metarig') ?? source) as THREE.Object3D;
    this.material = soldierMaterial(assets, (index % 3) as 0 | 1 | 2);
    const head = `Head${1 + ((index * 2 + 1) % 3)}`;
    const unused: THREE.Object3D[] = [];
    body.traverse((o) => {
      if (/^Head\d/.test(o.name) && o.name !== head) unused.push(o);
      if (o.name.startsWith('arms')) unused.push(o);
      if (!(o instanceof THREE.Mesh)) return;
      o.material = this.material;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
    });
    unused.forEach((o) => o.removeFromParent());
    const gun = rifle(assets, 'rifle-far');
    const grip = new THREE.Group();
    grip.add(gun);
    grip.position.set(-0.115, 0.0177, 0.3012);
    grip.quaternion.set(0.01738, 0, 0, 0.99985);
    grip.scale.setScalar(0.92);
    body.getObjectByName('chest')!.add(grip);
    this.group.add(body);
    body.traverse((o) => { if (o instanceof THREE.Mesh) this.meshes.push(o); });

    this.mixer = new THREE.AnimationMixer(body);
    const action = (name: ClipName) => this.mixer.clipAction(assets.clips.find((c) => c.name === name)!);
    this.actions = { idle: action('idle'), run: action('run'), hit: action('hit'), death: action('death') };
    this.actions.hit.setLoop(THREE.LoopOnce, 1);
    this.actions.death.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true;
    this.actions.idle.timeScale = 0.35;
    this.actions.death.timeScale = 0.85;

    const flat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false, toneMapped: false, fog: false });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.05), flat(0x0b1012, 0.6));
    const fillGeometry = new THREE.PlaneGeometry(0.6, 0.03);
    fillGeometry.translate(0.3, 0, 0);
    this.fill = new THREE.Mesh(fillGeometry, flat(0xf2f6f7, 1));
    this.fill.position.x = -0.3;
    back.renderOrder = 1;
    this.fill.renderOrder = 2;
    this.bar.add(back, this.fill);
    this.bar.position.y = 2.06;
    this.group.add(this.bar);
    this.spawn();
    this.mixer.update(index * 0.37);
  }

  get alive(): boolean { return this.dry > 0; }
  get center(): Vec3 { const p = this.group.position; return { x: p.x, y: p.y + 1.25, z: p.z }; }

  /** Trouve une place libre dans la zone et une ronde sans obstacle. */
  private spawn(): void {
    const { place, terrain, colliders, group } = this;
    this.life++;
    const random = (salt: number) => cellRandom(this.index * 31 + this.life, salt, 90);
    const free = (x: number, z: number): Vec3 | null => {
      const p = { x, y: terrain.height(x, z) + 0.05, z };
      return p.y > 1.2 && terrain.slope(x, z) < 0.6 && fits(p, STAND_HEIGHT, colliders) ? p : null;
    };
    let start: Vec3 | null = null;
    for (let k = 0; k < 40 && !start; k++) {
      const a = random(k) * Math.PI * 2;
      const d = Math.sqrt(random(k + 100)) * place.radius * 0.72;
      start = free(place.x + Math.cos(a) * d, place.z + Math.sin(a) * d);
    }
    start ??= { x: place.x, y: terrain.height(place.x, place.z), z: place.z };
    this.path = [start];
    for (let k = 0; k < 16 && this.path.length < 3 && this.index % 3 !== 0; k++) {
      const from = this.path.at(-1)!;
      const a = random(k + 200) * Math.PI * 2;
      const d = 5 + random(k + 300) * 9;
      const to = free(from.x + Math.cos(a) * d, from.z + Math.sin(a) * d);
      if (to && this.clear(from, to)) this.path.push(to);
    }
    group.position.set(start.x, start.y - 0.05, start.z);
    group.rotation.y = random(400) * Math.PI * 2;
    this.leg = 0;
    this.pause = 1 + random(401) * 3;
    this.dry = 100;
    this.sinceHit = 99;
    this.actions.death.stop();
    this.play('idle');
    this.refresh();
  }

  private clear(a: Vec3, b: Vec3): boolean {
    const side = { x: (b.z - a.z) * 0.05, z: -(b.x - a.x) * 0.05 };
    return [-1, 0, 1].every((k) => [0.6, 1.3].every((h) => !this.colliders.cast(
      { x: a.x + side.x * k, y: a.y + h, z: a.z + side.z * k }, { x: b.x + side.x * k, y: b.y + h, z: b.z + side.z * k })));
  }

  private play(name: 'idle' | 'run'): void {
    const other = this.actions[name === 'idle' ? 'run' : 'idle'];
    const action = this.actions[name];
    if (action.isRunning() && !other.isRunning()) return;
    action.reset().fadeIn(0.2).play();
    other.fadeOut(0.2);
  }

  /** Une tenue mouillée devient plus sombre et brillante. */
  private refresh(): void {
    const wet = 1 - this.dry / 100;
    this.material.color.setScalar(1 - wet * 0.55);
    this.material.roughness = 0.68 - wet * 0.5;
    this.material.envMapIntensity = 1 + wet * 0.8;
    this.fill.scale.x = Math.max(this.dry / 100, 0.001);
  }

  /** Retourne true si ce coup vient d'éliminer la cible. */
  soak(amount: number, from: Vec3): boolean {
    if (!this.alive) return false;
    this.dry = Math.max(0, this.dry - amount);
    this.sinceHit = 0;
    this.refresh();
    if (this.alive) {
      if (!this.actions.hit.isRunning()) this.actions.hit.reset().setEffectiveWeight(1.5).play();
      this.group.rotation.y = Math.atan2(-from.x, -from.z);
      this.pause = Math.max(this.pause, 0.7);
      this.play('idle');
      return false;
    }
    this.actions.idle.stop();
    this.actions.run.stop();
    this.actions.hit.stop();
    this.actions.death.reset().play();
    this.respawnIn = RESPAWN_DELAY;
    return true;
  }

  hit(a: Vec3, b: Vec3): { t: number; zone: Zone } | null {
    if (!this.alive) return null;
    const { x, y, z } = this.group.position;
    if (Math.abs(x - a.x) > 6 || Math.abs(z - a.z) > 6) return null;
    const head = segmentSphere(a, b, { x, y: y + 1.68, z }, 0.17);
    const body = [0.35, 0.8, 1.2].map((h) => segmentSphere(a, b, { x, y: y + h, z }, h === 0.35 ? 0.24 : 0.33)).filter((t) => t !== null);
    const t = Math.min(...body);
    if (head !== null && head <= t) return { t: head, zone: 'tête' };
    return body.length ? { t, zone: 'corps' } : null;
  }

  update(dt: number, camera: THREE.Camera): void {
    const eye = camera.position;
    const { position, rotation } = this.group;
    const distance = Math.hypot(eye.x - position.x, eye.z - position.z);
    sphere.center.set(position.x, position.y + 0.9, position.z);
    // Hors champ, un soldat proche reste dessiné pour garder son ombre.
    this.group.visible = distance < 12 || (distance < this.range && frustum.intersectsSphere(sphere));
    const shadow = distance < SHADOW_WITHIN;
    if (shadow !== this.shadow) {
      this.shadow = shadow;
      for (const mesh of this.meshes) mesh.castShadow = shadow;
    }
    this.sinceHit += dt;
    if (!this.alive) {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) this.spawn();
    } else {
      if (this.sinceHit > DRY_DELAY && this.dry < 100) {
        this.dry = Math.min(100, this.dry + DRY_PER_SECOND * dt);
        this.refresh();
      }
      this.patrol(dt);
    }
    if (!this.group.visible) return;
    this.mixer.update(dt);
    this.bar.visible = this.alive && this.dry < 100;
    if (this.bar.visible) {
      this.bar.rotation.y = Math.atan2(eye.x - position.x, eye.z - position.z) - rotation.y;
      this.bar.scale.setScalar(Math.max(1, distance / 14));
    }
  }

  private patrol(dt: number): void {
    if (this.path.length < 2) return;
    if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) this.play('run');
      return;
    }
    const { position, rotation } = this.group;
    // Aller et retour le long de la ronde.
    const last = this.path.length - 1;
    const step = this.leg % (last * 2);
    const goal = this.path[step < last ? step + 1 : last * 2 - step - 1]!;
    const dx = goal.x - position.x;
    const dz = goal.z - position.z;
    const left = Math.hypot(dx, dz);
    if (left < 0.15) {
      this.leg++;
      this.pause = 1.2 + cellRandom(this.index, this.leg, 91) * 3;
      this.play('idle');
      return;
    }
    const turn = Math.atan2(dx, dz) - rotation.y;
    rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-9 * dt));
    const go = Math.min(left, RUN_SPEED * dt);
    position.x += (dx / left) * go;
    position.z += (dz / left) * go;
    position.y = this.terrain.height(position.x, position.z);
  }
}

export function createTargets(scene: THREE.Scene, assets: Assets, terrain: Terrain, colliders: Colliders, range: number): Target[] {
  const targets: Target[] = [];
  ZONES.forEach((zone, z) => {
    for (let i = 0; i < PER_ZONE[z]!; i++) targets.push(new Target(zone, targets.length, assets, terrain, colliders, range));
  });
  for (const target of targets) scene.add(target.group);
  return targets;
}

/** À appeler avant de mettre à jour les soldats : retient ce que voit la caméra. */
export function lookFrom(camera: THREE.Camera): void {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
