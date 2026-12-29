import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Assets } from './assets';
import { Bot, type BotWorld, type Prey } from './bot';
import type { Navigation } from './navigation';
import { segmentSphere, type Colliders, type Vec3 } from './physics';
import { Rig } from './rig';
import { ZONES, type Terrain, type Zone as Place } from './terrain';
import { rifle, soldierMaterial } from './weapon';

const RESPAWN_DELAY = 7;
const DRY_DELAY = 5;
const DRY_PER_SECOND = 12;
const SHADOW_WITHIN = 40;
/** Un tir s'entend jusqu'à cette distance. */
const EARSHOT = 58;
/** Nombre de soldats par lieu, dans l'ordre de `ZONES`. */
const PER_ZONE = [8, 7, 2, 5, 2];
const frustum = new THREE.Frustum();
const sphere = new THREE.Sphere(new THREE.Vector3(), 1.4);

export type Zone = 'tête' | 'corps';

export class Soldier {
  readonly group = new THREE.Group();
  readonly bot: Bot;
  /** Sécheresse restante : à zéro, le soldat est éliminé. */
  dry = 100;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly rig: Rig;
  private readonly bones: THREE.Bone[] = [];
  private readonly fallFrom: THREE.Quaternion[] = [];
  private readonly mixer: THREE.AnimationMixer;
  private readonly death: THREE.AnimationAction;
  private readonly muzzle = new THREE.Object3D();
  private readonly bar = new THREE.Group();
  private readonly fill: THREE.Mesh;
  private readonly meshes: THREE.Object3D[] = [];
  private respawnIn = 0;
  private sinceHit = 99;
  private fallen = 0;
  private crouch = 0;
  private height = 0;
  private oldHips = 0;
  private shadow = true;

  constructor(readonly place: Place, index: number, assets: Assets, private readonly terrain: Terrain, private readonly nav: Navigation, private readonly range: number) {
    const source = assets.model('soldier');
    const body = cloneSkinned(source.getObjectByName('metarig') ?? source) as THREE.Object3D;
    this.material = soldierMaterial(assets, (index % 3) as 0 | 1 | 2);
    const head = `Head${1 + ((index * 2 + 1) % 3)}`;
    const unused: THREE.Object3D[] = [];
    body.traverse((o) => {
      if (/^Head\d/.test(o.name) && o.name !== head) unused.push(o);
      if (o.name.startsWith('arms')) unused.push(o);
      if (o instanceof THREE.Bone) this.bones.push(o);
      if (!(o instanceof THREE.Mesh)) return;
      o.material = this.material;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
    });
    unused.forEach((o) => o.removeFromParent());
    this.rig = new Rig(body);
    const grip = new THREE.Group();
    this.muzzle.position.set(0, 0.07, 0.78);
    grip.add(rifle(assets, 'rifle-far'), this.muzzle);
    grip.position.set(-0.115, 0.0177, 0.3012);
    grip.quaternion.set(0.01738, 0, 0, 0.99985);
    grip.scale.setScalar(0.92);
    body.getObjectByName('chest')!.add(grip);
    this.group.add(body);
    body.traverse((o) => { if (o instanceof THREE.Mesh) this.meshes.push(o); });

    this.mixer = new THREE.AnimationMixer(body);
    this.death = this.mixer.clipAction(assets.clips.find((c) => c.name === 'death')!);
    this.death.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true;
    this.death.timeScale = 0.85;

    const flat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false, toneMapped: false, fog: false });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.05), flat(0x0b1012, 0.6));
    const fillGeometry = new THREE.PlaneGeometry(0.6, 0.03);
    fillGeometry.translate(0.3, 0, 0);
    this.fill = new THREE.Mesh(fillGeometry, flat(0xf2f6f7, 1));
    this.fill.position.x = -0.3;
    back.renderOrder = 4;
    this.fill.renderOrder = 5;
    this.bar.add(back, this.fill);
    this.group.add(this.bar);
    this.bot = new Bot(place, (index * 0.618) % 1);
    this.spawn(null);
  }

  get alive(): boolean { return this.dry > 0; }
  private get squat(): number { return this.crouch * 0.42; }
  get center(): Vec3 { const { x, y, z } = this.bot.pos; return { x, y: y + 1.25 - this.squat, z }; }

  /** Réapparaît dans sa zone, loin du joueur. */
  private spawn(prey: Prey | null): void {
    const { place, nav } = this;
    let at: Vec3 | null = null;
    let far = -1;
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * place.radius * 0.8;
      const x = place.x + Math.cos(a) * d;
      const z = place.z + Math.sin(a) * d;
      if (!nav.walkable(x, z)) continue;
      const away = prey ? Math.min(45, Math.hypot(x - prey.pos.x, z - prey.pos.z)) : 1;
      if (away > far) { far = away; at = { x, y: nav.floor(x, z), z }; }
    }
    at ??= { x: place.x, y: this.terrain.height(place.x, place.z), z: place.z };
    this.death.stop();
    this.bot.spawn(at, Math.random() * Math.PI * 2);
    this.height = at.y;
    this.dry = 100;
    this.sinceHit = 99;
    this.crouch = this.fallen = 0;
    this.refresh();
  }

  /** Une tenue mouillée devient plus sombre et brillante. */
  private refresh(): void {
    const wet = 1 - this.dry / 100;
    this.material.color.setScalar(1.35 - wet * 0.75);
    this.material.roughness = 0.72 - wet * 0.52;
    this.material.envMapIntensity = 1.3 + wet * 0.6;
    this.fill.scale.x = Math.max(this.dry / 100, 0.001);
  }

  /** Retourne true si ce coup vient d'éliminer le soldat. `push` est la vitesse du jet. */
  soak(amount: number, push: Vec3, from: Vec3): boolean {
    if (!this.alive) return false;
    this.dry = Math.max(0, this.dry - amount);
    this.sinceHit = 0;
    this.refresh();
    const speed = Math.hypot(push.x, push.z) || 1;
    const sin = Math.sin(this.bot.hips);
    const cos = Math.cos(this.bot.hips);
    this.rig.hit((push.x * cos - push.z * sin) / speed, (push.x * sin + push.z * cos) / speed);
    if (this.alive) {
      this.bot.struck(from, this.dry);
      return false;
    }
    this.bones.forEach((b, i) => { (this.fallFrom[i] ??= new THREE.Quaternion()).copy(b.quaternion); });
    this.death.reset().play();
    this.fallen = 0;
    this.respawnIn = RESPAWN_DELAY;
    return true;
  }

  hit(a: Vec3, b: Vec3): { t: number; zone: Zone } | null {
    if (!this.alive) return null;
    const { x, y, z } = this.bot.pos;
    if (Math.abs(x - a.x) > 6 || Math.abs(z - a.z) > 6) return null;
    const down = this.squat;
    const head = segmentSphere(a, b, { x, y: y + 1.72 - down, z }, 0.18);
    const body = [0.35, 0.8, 1.2].map((h, i) => segmentSphere(a, b, { x, y: y + h - (i ? down * 0.8 : 0), z }, h === 0.35 ? 0.24 : 0.33)).filter((t) => t !== null);
    const t = Math.min(...body);
    if (head !== null && head <= t) return { t: head, zone: 'tête' };
    return body.length ? { t, zone: 'corps' } : null;
  }

  /** Bouche du canon et direction visée. */
  aimFrom(origin: THREE.Vector3, direction: THREE.Vector3, colliders: Colliders): void {
    const { aim, pitch, eye } = this.bot;
    direction.set(Math.sin(aim) * Math.cos(pitch), Math.sin(pitch), Math.cos(aim) * Math.cos(pitch));
    if (this.group.visible) this.muzzle.getWorldPosition(origin);
    else origin.set(eye.x, eye.y - 0.25, eye.z).addScaledVector(direction, 0.9);
    if (colliders.cast(eye, origin)) origin.set(eye.x, eye.y, eye.z);
  }

  update(dt: number, camera: THREE.Camera, world: BotWorld): void {
    const { bot, group } = this;
    this.sinceHit += dt;
    if (!this.alive) {
      this.respawnIn -= dt;
      this.fallen += dt;
      if (this.respawnIn <= 0) this.spawn(world.prey);
    } else {
      if (this.sinceHit > DRY_DELAY && this.dry < 100) {
        this.dry = Math.min(100, this.dry + DRY_PER_SECOND * dt);
        this.refresh();
      }
      bot.update(dt, world, this.dry);
      if (bot.shooting) this.rig.recoil();
    }

    const { pos } = bot;
    const eye = camera.position;
    const distance = Math.hypot(eye.x - pos.x, eye.z - pos.z);
    sphere.center.set(pos.x, pos.y + 0.9, pos.z);
    // Hors champ, un soldat proche reste dessiné pour garder son ombre.
    group.visible = distance < 12 || (distance < this.range && frustum.intersectsSphere(sphere));
    const turning = Math.atan2(Math.sin(bot.hips - this.oldHips), Math.cos(bot.hips - this.oldHips)) / Math.max(dt, 1e-3);
    this.oldHips = bot.hips;
    // Marches et bosses sont lissées pour l'œil, pas pour la physique.
    this.height += (pos.y - this.height) * (1 - Math.exp(-16 * dt));
    if (Math.abs(this.height - pos.y) > 0.7) this.height = pos.y;
    this.crouch += ((bot.crouching ? 1 : 0) - this.crouch) * (1 - Math.exp(-9 * dt));
    group.position.set(pos.x, this.height, pos.z);
    group.rotation.y = bot.hips;
    if (!group.visible) return;

    const shadow = distance < SHADOW_WITHIN;
    if (shadow !== this.shadow) {
      this.shadow = shadow;
      for (const mesh of this.meshes) mesh.castShadow = shadow;
    }
    if (this.alive) this.animate(dt, turning);
    else {
      this.mixer.update(dt);
      // Raccord court entre la pose en cours et la chute.
      const blend = Math.min(1, this.fallen / 0.16);
      if (blend < 1) this.bones.forEach((b, i) => b.quaternion.slerp(this.fallFrom[i]!, 1 - blend));
    }
    this.bar.visible = this.alive && this.dry < 100;
    if (this.bar.visible) {
      this.bar.position.y = 2.08 - this.squat;
      this.bar.rotation.y = Math.atan2(eye.x - pos.x, eye.z - pos.z) - bot.hips;
      this.bar.scale.setScalar(Math.max(1, distance / 14));
    }
  }

  private animate(dt: number, turning: number): void {
    const { bot, height } = this;
    const { x, z } = bot.pos;
    const sin = Math.sin(bot.hips);
    const cos = Math.cos(bot.hips);
    const { vel } = bot.body;
    this.rig.pose(dt, {
      vx: vel.x * cos - vel.z * sin,
      vz: vel.x * sin + vel.z * cos,
      turning,
      twist: Math.atan2(Math.sin(bot.aim - bot.hips), Math.cos(bot.aim - bot.hips)),
      pitch: bot.pitch,
      crouch: this.crouch,
      ready: bot.ready,
      floor: (lx, lz) => this.nav.surface(x + lx * cos + lz * sin, z - lx * sin + lz * cos, this.terrain) - height,
    });
  }
}

/** Tous les soldats de l'île, et ce qu'ils partagent. */
export class Squad {
  readonly soldiers: Soldier[] = [];
  private readonly world: BotWorld;
  private readonly origin = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();

  constructor(scene: THREE.Scene, assets: Assets, terrain: Terrain, colliders: Colliders, ground: (x: number, z: number) => number, nav: Navigation, prey: Prey, range: number, private readonly onShot: (soldier: Soldier, origin: THREE.Vector3, direction: THREE.Vector3) => void) {
    ZONES.forEach((zone, z) => {
      for (let i = 0; i < PER_ZONE[z]!; i++) this.soldiers.push(new Soldier(zone, this.soldiers.length, assets, terrain, nav, range));
    });
    for (const s of this.soldiers) scene.add(s.group);
    this.world = { nav, colliders, ground, terrain: (x, z) => terrain.height(x, z), prey, bots: [], budget: { paths: 0 }, random: Math.random };
  }

  /** Les tirs du joueur attirent les soldats proches. */
  noise(at: Vec3): void {
    for (const s of this.soldiers) if (s.alive && Math.hypot(s.bot.pos.x - at.x, s.bot.pos.z - at.z) < EARSHOT) s.bot.hear(at, 0.35 + Math.random() * 0.6);
  }

  calm(): void { for (const s of this.soldiers) if (s.alive) s.bot.calm(); }

  update(dt: number, camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.world.bots = this.soldiers.filter((s) => s.alive).map((s) => s.bot);
    this.world.budget.paths = 2;
    for (const s of this.soldiers) {
      s.update(dt, camera, this.world);
      if (!s.alive || !s.bot.shooting) continue;
      s.aimFrom(this.origin, this.direction, this.world.colliders);
      this.onShot(s, this.origin, this.direction);
    }
  }
}
const matrix = new THREE.Matrix4();
