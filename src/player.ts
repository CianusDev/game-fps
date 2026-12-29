import * as THREE from 'three';
import type { Assets } from './assets';
import type { Input } from './input';
import { Mover, SPRINT } from './movement';
import { CROUCH_HEIGHT, STAND_HEIGHT, type Colliders } from './physics';
import type { Soldier } from './soldiers';
import { JET_GRAVITY, JET_SPEED } from './water';
import { Weapon } from './weapon';

const EYE_BELOW_TOP = 0.13;
const MAX_PITCH = 1.48;
const FOV = 74;
const FOV_AIM = 50;
const ASSIST_ANGLE = 0.1;
const ASSIST_RANGE = 60;
const DRY_DELAY = 4;
const DRY_PER_SECOND = 16;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class Player {
  readonly mover: Mover;
  readonly weapon: Weapon;
  yaw = 0;
  pitch = 0;
  /** 0 à la hanche, 1 l'œil dans le viseur. */
  aim = 0;
  /** Tenue sèche restante : à zéro, le joueur est éliminé. */
  dry = 100;
  private sinceHit = 99;
  /** Appelé à chaque pas, pour le bruitage. */
  onStep: (sprinting: boolean) => void = () => {};
  onLand: () => void = () => {};
  private eye = STAND_HEIGHT - EYE_BELOW_TOP;
  private stride = 0;
  private dip = 0;
  private roll = 0;
  private kick = 0;
  private smoothY: number;
  private spread = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera, assets: Assets, start: { x: number; y: number; z: number; yaw: number }) {
    camera.rotation.order = 'YXZ';
    this.mover = new Mover(start.x, start.y, start.z);
    this.smoothY = start.y;
    this.yaw = start.yaw;
    this.weapon = new Weapon(assets);
  }

  get position() { return this.mover.body.pos; }

  /** Écart du viseur, en fraction : s'ouvre en courant, en sautant et en tirant. */
  get bloom(): number { return (this.spread + Math.min(1, this.speed / SPRINT) * 0.7 + (this.mover.body.onGround ? 0 : 0.8)) * (1 - this.aim * 0.9); }
  get speed(): number { return Math.hypot(this.mover.body.vel.x, this.mover.body.vel.z); }

  get alive(): boolean { return this.dry > 0; }

  /** Un jet ennemi le touche. Renvoie true s'il est éliminé. */
  soak(amount: number): boolean {
    if (!this.alive) return false;
    this.dry = Math.max(0, this.dry - amount);
    this.sinceHit = 0;
    this.roll += (Math.random() - 0.5) * 0.03;
    return !this.alive;
  }

  respawn(at: { x: number; y: number; z: number; yaw: number }): void {
    const { body } = this.mover;
    Object.assign(body.pos, { x: at.x, y: at.y, z: at.z });
    body.vel.x = body.vel.y = body.vel.z = 0;
    this.smoothY = at.y;
    this.yaw = at.yaw;
    this.pitch = 0;
    this.dry = 100;
  }

  /** La tenue sèche toute seule quand on n'est plus touché. */
  private recover(dt: number): void {
    this.sinceHit += dt;
    if (this.alive && this.sinceHit > DRY_DELAY) this.dry = Math.min(100, this.dry + DRY_PER_SECOND * dt);
  }

  turn(input: Input, dt: number): void {
    input.zoom = 1 - this.aim * 0.45;
    const look = input.takeLook(dt);
    this.yaw -= look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y, -MAX_PITCH, MAX_PITCH);
    this.weapon.sway(look.x, look.y);
  }

  /** Aide légère à la visée au doigt : attire le viseur vers une cible proche du centre et visible. */
  assist(targets: readonly Soldier[], colliders: Colliders, dt: number): void {
    const eye = this.camera.position;
    let best = ASSIST_ANGLE;
    let pull: { yaw: number; pitch: number } | null = null;
    for (const target of targets) {
      if (!target.alive) continue;
      const c = target.center;
      const flat = Math.hypot(c.x - eye.x, c.z - eye.z);
      if (flat > ASSIST_RANGE || flat < 0.5) continue;
      const drop = 0.5 * JET_GRAVITY * (flat / JET_SPEED) ** 2;
      const yawTo = Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
      const yaw = Math.atan2(Math.sin(yawTo - this.yaw), Math.cos(yawTo - this.yaw));
      const pitch = Math.atan2(c.y + drop - eye.y, flat) - this.pitch;
      const angle = Math.hypot(yaw, pitch);
      if (angle >= best || colliders.cast(eye, c)) continue;
      best = angle;
      pull = { yaw, pitch };
    }
    if (!pull) return;
    const strength = ease(3.5, dt);
    this.yaw += pull.yaw * strength;
    this.pitch += pull.pitch * strength;
  }

  step(input: Input, dt: number, colliders: Colliders, ground: (x: number, z: number) => number): void {
    const { mover } = this;
    this.recover(dt);
    mover.step({ move: input.move, yaw: this.yaw, sprint: input.running && !input.firing, aim: input.aiming, jump: input.jumping, crouch: input.takeCrouch() }, dt, colliders, ground);
    if (mover.landed > 4) {
      this.dip = Math.min(0.22, mover.landed * 0.018);
      this.onLand();
    }
    const steady = mover.stance !== 'glissade';
    this.aim += ((input.aiming && steady ? 1 : 0) - this.aim) * ease(16, dt);
    this.spread = Math.max(0, this.spread - dt * 3.2);
    this.kick = Math.max(0, this.kick - dt * 9);
  }

  /** Place la caméra et l'arme une fois la physique calculée. */
  pose(dt: number, water: number, sunlit: number): void {
    const { body, stance, sprinting } = this.mover;
    const { pos, onGround } = body;
    const speed = this.speed;
    const before = Math.floor(this.stride / Math.PI);
    if (onGround && stance !== 'glissade') this.stride += speed * dt * 1.35;
    if (Math.floor(this.stride / Math.PI) !== before && speed > 1) this.onStep(sprinting);

    // Les marches et l'accroupissement sont lissés, le saut ne l'est pas.
    this.smoothY = onGround ? this.smoothY + (pos.y - this.smoothY) * ease(20, dt) : pos.y;
    if (Math.abs(this.smoothY - pos.y) > 0.6) this.smoothY = pos.y;
    const top = stance === 'debout' ? STAND_HEIGHT : stance === 'glissade' ? CROUCH_HEIGHT - 0.2 : CROUCH_HEIGHT;
    this.eye += (top - EYE_BELOW_TOP - this.eye) * ease(13, dt);
    this.dip *= Math.exp(-9 * dt);

    const steady = 1 - this.aim * 0.85;
    const amount = Math.min(speed / SPRINT, 1) * steady * (onGround ? 1 : 0);
    const bobY = Math.abs(Math.sin(this.stride)) * 0.045 * amount;
    const bobX = Math.cos(this.stride) * 0.028 * amount;
    const side = body.vel.x * Math.cos(this.yaw) - body.vel.z * Math.sin(this.yaw);
    const lean = stance === 'glissade' ? 0.09 : -side * 0.0045;
    this.roll += (lean - this.roll) * ease(8, dt);

    const { camera } = this;
    camera.position.set(pos.x + bobX * Math.cos(this.yaw), this.smoothY + this.eye + bobY - this.dip, pos.z - bobX * Math.sin(this.yaw));
    camera.rotation.set(this.pitch + this.kick * 0.006, this.yaw, this.roll + Math.cos(this.stride) * 0.004 * amount);
    const wide = sprinting ? 6 : stance === 'glissade' ? 9 : 0;
    const fov = FOV + (FOV_AIM - FOV) * this.aim + wide * (1 - this.aim);
    if (Math.abs(fov - camera.fov) > 0.02) {
      camera.fov += (fov - camera.fov) * ease(14, dt);
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    this.weapon.update(dt, camera, { aim: this.aim, stride: this.stride, amount, sprint: sprinting, slide: stance === 'glissade', air: !onGround, water, sunlit });
  }

  /** Départ et direction du jet : il part du canon et rejoint le centre du viseur. */
  fire(origin: THREE.Vector3, direction: THREE.Vector3, colliders: Colliders): void {
    const { camera } = this;
    this.weapon.muzzle.getWorldPosition(origin);
    camera.getWorldDirection(direction);
    const eye = camera.position;
    // Collé à un mur, le canon passe au travers : on tire alors depuis l'œil.
    if (colliders.cast(eye, origin)) origin.copy(eye);
    // Le jet rejoint le viseur à la distance de ce qui est visé, même tout près.
    const wall = colliders.cast(eye, { x: eye.x + direction.x * 40, y: eye.y + direction.y * 40, z: eye.z + direction.z * 40 });
    direction.multiplyScalar(Math.max(2, (wall?.t ?? 1) * 40)).add(eye).sub(origin).normalize();
    const spread = 0.004 + 0.016 * this.bloom;
    direction.x += (Math.random() - 0.5) * spread;
    direction.y += (Math.random() - 0.5) * spread;
    direction.z += (Math.random() - 0.5) * spread;
    direction.normalize();

    const control = this.mover.stance === 'accroupi' ? 0.6 : 1;
    this.pitch = Math.min(MAX_PITCH, this.pitch + 0.0034 * control * (1 - this.aim * 0.3));
    this.yaw += (Math.random() - 0.5) * 0.0042 * control;
    this.spread = Math.min(1, this.spread + 0.16);
    this.kick = 1;
    this.weapon.recoil(1 - this.aim * 0.55);
  }
}
