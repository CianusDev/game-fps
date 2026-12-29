import * as THREE from 'three';
import { CHARACTERS, type Assets } from './assets';
import { segmentSphere, type Vec3 } from './physics';

const RESPAWN_DELAY = 2.5;
const DRY = new THREE.Color(0xffffff);
const WET = new THREE.Color(0x9fd4ff);
const WET_GLOW = new THREE.Color(0x1769c4);

/** `walk` : distance parcourue de chaque côté du point de départ. */
interface Spot { x: number; z: number; walk?: number }

const SPOTS: Spot[] = [
  { x: 0, z: -11 }, { x: 8, z: -14, walk: 4 }, { x: -3, z: -21 }, { x: 9, z: -22 }, { x: 21, z: -3, walk: 3 },
  { x: 24, z: 14 }, { x: -12, z: -4 }, { x: -24, z: 14.5 }, { x: -2, z: 24, walk: 4 }, { x: -25, z: -15, walk: 3 },
];

export class Target {
  readonly group = new THREE.Group();
  /** Sécheresse restante : à zéro, la cible est éliminée. */
  dry = 100;
  private respawnIn = 0;
  private walked = 0;
  private direction = 1;
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly mixer: THREE.AnimationMixer;
  private readonly base: THREE.AnimationAction;
  private readonly hurt: THREE.AnimationAction;
  private readonly fall: THREE.AnimationAction;
  private readonly spawn: THREE.AnimationAction;
  private readonly bar = new THREE.Group();
  private readonly fill: THREE.Mesh;

  constructor(private readonly spot: Spot, index: number, assets: Assets, shadows: boolean) {
    const character = assets.model(`characters/${CHARACTERS[index % CHARACTERS.length]}`, shadows);
    character.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      // Chaque cible a sa propre matière, pour bleuir sans changer les autres.
      o.material = o.material.clone();
      o.frustumCulled = false;
      this.materials.push(o.material);
    });
    this.group.add(character);

    this.mixer = new THREE.AnimationMixer(character);
    const once = (name: string) => {
      const action = this.mixer.clipAction(assets.clip(name));
      action.setLoop(THREE.LoopOnce, 1);
      return action;
    };
    this.base = this.mixer.clipAction(assets.clip(spot.walk ? 'Walking_A' : 'Idle_A'));
    this.hurt = once('Hit_A');
    this.fall = once('Death_A');
    this.fall.clampWhenFinished = true;
    this.fall.timeScale = 1.4;
    this.spawn = once('Spawn_Air');
    this.base.play();
    this.mixer.update(index * 0.37);

    const barMaterial = (color: number) => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.16), barMaterial(0x12344a));
    const fillGeometry = new THREE.PlaneGeometry(1, 0.1);
    fillGeometry.translate(0.5, 0, 0);
    this.fill = new THREE.Mesh(fillGeometry, barMaterial(0x4fd6ea));
    this.fill.position.x = -0.5;
    back.renderOrder = 1;
    this.fill.renderOrder = 2;
    this.bar.add(back, this.fill);
    this.group.add(this.bar);
    this.group.position.set(spot.x, 0, spot.z);
    this.refresh();
  }

  get alive(): boolean { return this.dry > 0; }

  get center(): Vec3 {
    const p = this.group.position;
    return { x: p.x, y: 0.95, z: p.z };
  }

  private refresh(): void {
    const wet = 1 - this.dry / 100;
    for (const material of this.materials) {
      material.color.lerpColors(DRY, WET, wet);
      material.emissive.copy(WET_GLOW).multiplyScalar(wet * 0.7);
    }
    this.fill.scale.x = Math.max(wet, 0.001);
    this.bar.visible = wet > 0 && this.alive;
  }

  /** Retourne true si ce coup vient d'éliminer la cible. */
  soak(amount: number): boolean {
    if (!this.alive) return false;
    this.dry = Math.max(0, this.dry - amount);
    this.refresh();
    if (this.alive) {
      if (!this.hurt.isRunning()) this.hurt.reset().play();
      return false;
    }
    this.base.stop();
    this.hurt.stop();
    this.spawn.stop();
    this.fall.reset().play();
    this.respawnIn = RESPAWN_DELAY;
    return true;
  }

  hit(a: Vec3, b: Vec3): number | null {
    if (!this.alive) return null;
    const { x, z } = this.group.position;
    const contacts = [
      segmentSphere(a, b, { x, y: 0.5, z }, 0.5),
      segmentSphere(a, b, { x, y: 1.2, z }, 0.52),
    ].filter((t) => t !== null);
    return contacts.length ? Math.min(...contacts) : null;
  }

  update(dt: number, camera: THREE.Camera): void {
    this.mixer.update(dt);
    if (!this.alive) {
      this.respawnIn -= dt;
      if (this.respawnIn > 0) return;
      this.dry = 100;
      this.fall.stop();
      this.base.reset().play();
      this.spawn.reset().play();
      this.refresh();
    }
    const eye = camera.position;
    const { position, rotation } = this.group;
    const facing = Math.atan2(eye.x - position.x, eye.z - position.z);
    if (this.spot.walk) {
      this.walked += this.direction * dt * 1.3;
      if (Math.abs(this.walked) > this.spot.walk) {
        this.walked = Math.sign(this.walked) * this.spot.walk;
        this.direction *= -1;
      }
      position.x = this.spot.x + this.walked;
      rotation.y = this.direction * Math.PI / 2;
    } else {
      rotation.y = facing;
    }
    // La jauge reste face au joueur même quand la cible marche.
    this.bar.position.y = 2.15;
    this.bar.rotation.y = facing - rotation.y;
  }
}

export const createTargets = (scene: THREE.Scene, assets: Assets, shadows: boolean): Target[] =>
  SPOTS.map((spot, i) => {
    const target = new Target(spot, i, assets, shadows);
    scene.add(target.group);
    return target;
  });
