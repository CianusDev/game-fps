import * as THREE from 'three';
import type { Assets } from './assets';
import type { Input } from './input';
import { moveBody, segmentBox, type Body, type Box } from './physics';
import type { Target } from './targets';
import { JET_GRAVITY, JET_SPEED } from './water';
import { ISLAND_RADIUS } from './world';

const EYE = 1.6;
const WALK = 5.2;
const RUN = 8;
const JUMP = 7.2;
const MAX_PITCH = 1.45;
const ASSIST_ANGLE = 0.13;
const ASSIST_RANGE = 26;

export class Player {
  readonly body: Body = { pos: { x: 0, y: 0, z: 4 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
  yaw = 0;
  pitch = 0;
  /** Appelé à chaque pas, pour le bruitage. */
  onStep = () => {};
  private bob = 0;
  private recoil = 0;
  private readonly gun = new THREE.Group();
  private readonly gunWater: THREE.Mesh;
  private readonly muzzle = new THREE.Object3D();

  constructor(private readonly camera: THREE.PerspectiveCamera, assets: Assets) {
    camera.rotation.order = 'YXZ';
    const model = assets.model('starter-kit/blaster', false);
    model.scale.setScalar(0.24);
    model.rotation.y = Math.PI;
    model.position.y = -0.1;
    // Le réservoir est ajouté au modèle : son niveau montre l'eau restante.
    const tube = (radius: number, length: number, color: number, opacity: number) => {
      const material = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), material);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(0, 0.135, 0.02);
      return mesh;
    };
    this.gunWater = tube(0.033, 0.17, 0x27b4dc, 1);
    this.muzzle.position.set(0, 0.03, -0.23);
    this.gun.add(model, this.gunWater, tube(0.041, 0.19, 0xe6fbff, 0.35), this.muzzle);
    camera.add(this.gun);
  }

  turn(input: Input, dt: number): void {
    const look = input.takeLook(dt);
    this.yaw -= look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y, -MAX_PITCH, MAX_PITCH);
  }

  /** Aide légère à la visée au doigt : attire le viseur vers une cible proche du centre et visible. */
  assist(targets: readonly Target[], boxes: readonly Box[], dt: number): void {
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
      if (angle >= best || boxes.some((b) => segmentBox(eye, c, b) !== null)) continue;
      best = angle;
      pull = { yaw, pitch };
    }
    if (!pull) return;
    const strength = 1 - Math.exp(-4 * dt);
    this.yaw += pull.yaw * strength;
    this.pitch += pull.pitch * strength;
  }

  step(input: Input, dt: number, boxes: readonly Box[]): void {
    const { vel } = this.body;
    const move = input.move;
    const speed = input.running && move.y > 0 ? RUN : WALK;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const wantX = (move.x * cos - move.y * sin) * speed;
    const wantZ = (-move.x * sin - move.y * cos) * speed;
    const grip = 1 - Math.exp(-(this.body.onGround ? 14 : 4) * dt);
    vel.x += (wantX - vel.x) * grip;
    vel.z += (wantZ - vel.z) * grip;
    if (input.jumping && this.body.onGround) vel.y = JUMP;
    moveBody(this.body, dt, boxes, ISLAND_RADIUS);
  }

  /** Place la caméra et le pistolet une fois la physique calculée. */
  pose(dt: number, water: number): void {
    const { pos, vel, onGround } = this.body;
    const speed = Math.hypot(vel.x, vel.z);
    const stride = Math.floor(this.bob / Math.PI);
    if (onGround) this.bob += speed * dt * 1.5;
    if (Math.floor(this.bob / Math.PI) !== stride) this.onStep();
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.camera.position.set(pos.x, pos.y + EYE, pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    const sway = Math.min(speed / RUN, 1) * 0.014;
    this.gun.position.set(0.2 + Math.cos(this.bob) * sway, -0.2 - Math.abs(Math.sin(this.bob)) * sway, -0.42 + this.recoil * 0.035);
    this.gun.rotation.set(this.recoil * 0.05, 0.03, 0);
    const level = water / 100;
    this.gunWater.scale.set(1, Math.max(level, 0.001), 1);
    this.gunWater.position.z = 0.02 + (1 - level) * 0.085;
    this.gunWater.visible = level > 0.01;
    this.camera.updateMatrixWorld(true);
  }

  /** Départ et direction du jet : il part du canon et rejoint le centre du viseur à 18 m. */
  aim(origin: THREE.Vector3, direction: THREE.Vector3, boxes: readonly Box[]): void {
    this.recoil = 1;
    this.camera.getWorldDirection(direction);
    this.muzzle.getWorldPosition(origin);
    // Collé à un mur, le canon passe au travers : on tire alors depuis l'œil.
    const eye = this.camera.position;
    if (boxes.some((b) => segmentBox(eye, origin, b) !== null)) origin.copy(eye);
    direction.multiplyScalar(18).add(eye).sub(origin).normalize();
    const spread = 0.008;
    direction.x += (Math.random() - 0.5) * spread;
    direction.y += (Math.random() - 0.5) * spread;
    direction.z += (Math.random() - 0.5) * spread;
    direction.normalize();
  }
}
