import * as THREE from 'three';

/** État à afficher. Les vitesses sont dans le repère du bassin : z vers l'avant, x vers la gauche. */
export interface Pose {
  vx: number;
  vz: number;
  turning: number;
  twist: number;
  pitch: number;
  crouch: number;
  ready: number;
  /** Décalage du sol sous un point autour du soldat, pour poser chaque pied sur la pente. */
  floor: (x: number, z: number) => number;
}

const SIDES = ['L', 'R'] as const;
type Side = (typeof SIDES)[number];
interface Leg {
  thigh: THREE.Bone; shin: THREE.Bone; foot: THREE.Bone;
  hipAt: THREE.Vector3; footAt: THREE.Vector3;
  thighRest: THREE.Quaternion; shinRest: THREE.Quaternion; footRest: THREE.Quaternion;
  upper: number; lower: number; shift: number;
  lift: number;
}

const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const hipsTurn = new THREE.Quaternion();
const basis = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const hip = new THREE.Vector3();
const foot = new THREE.Vector3();
const knee = new THREE.Vector3();
const along = new THREE.Vector3();
const pole = new THREE.Vector3();
const side = new THREE.Vector3();
const front = new THREE.Vector3();
const clamp = THREE.MathUtils.clamp;
const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);

/** Durée d'un cycle de deux pas et part du temps où un pied est au sol, selon l'allure. */
export function gait(speed: number, sideways: number): { period: number; stance: number; lift: number } {
  const run = smooth(2.1, 3.6, speed);
  const period = THREE.MathUtils.lerp(1.16 - 0.14 * Math.min(speed, 2.4), 0.68, run) * (1 - 0.25 * sideways);
  return { period, stance: THREE.MathUtils.lerp(0.62, 0.36, run), lift: THREE.MathUtils.lerp(0.07 + speed * 0.02, 0.24, run) };
}

/** Position d'un pied le long de la marche. Au sol, il recule exactement à la vitesse du corps : il ne glisse pas. */
export function footstep(phase: number, speed: number, g: { period: number; stance: number; lift: number }): { along: number; up: number; roll: number } {
  const reach = speed * g.period * g.stance;
  const u = phase - Math.floor(phase);
  if (u < g.stance) {
    const t = u / g.stance;
    // Le talon se pose, puis la pointe pousse à la fin.
    return { along: reach * (0.5 - t), up: 0, roll: t < 0.2 ? -0.32 * (1 - t / 0.2) : t > 0.7 ? 0.6 * ((t - 0.7) / 0.3) : 0 };
  }
  const t = (u - g.stance) / (1 - g.stance);
  const s = t * t * (3 - 2 * t);
  return { along: reach * (s - 0.5), up: Math.sin(Math.PI * t ** 0.85) * g.lift, roll: THREE.MathUtils.lerp(0.75, -0.32, s) };
}

function facing(direction: THREE.Vector3, ahead: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  // Repère d'un os : y vers le haut de l'os, z vers l'avant du genou.
  along.copy(direction).negate().normalize();
  side.crossVectors(along, ahead).normalize();
  front.crossVectors(side, along);
  return out.setFromRotationMatrix(basis.makeBasis(side, along, front));
}

/** Anime un soldat par le calcul : jambes à cinématique inverse, buste qui vise, réactions physiques. */
export class Rig {
  private readonly bones: Record<string, THREE.Bone> = {};
  private readonly legs: Record<Side, Leg>;
  private readonly hipsRest: THREE.Vector3;
  private readonly torso: { bone: THREE.Bone; rest: THREE.Quaternion }[];
  private phase = Math.random();
  private time = Math.random() * 10;
  private flinch = new THREE.Vector2();
  private flinchSpeed = new THREE.Vector2();
  private lean = new THREE.Vector2();
  private last = new THREE.Vector2();
  private kick = 0;

  constructor(root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    root.traverse((o) => { if (o instanceof THREE.Bone) this.bones[o.name] = o; });
    const at = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
    const turn = (b: THREE.Object3D) => b.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromRotationMatrix(inverse));
    const bone = (name: string) => this.bones[name]!;
    this.hipsRest = at(bone('hips'));
    const leg = (s: Side): Leg => {
      const [thigh, shin, foot] = [bone(`thigh${s}`), bone(`shin${s}`), bone(`foot${s}`)];
      const [a, b, c] = [at(thigh), at(shin), at(foot)];
      const rest = (from: THREE.Vector3, to: THREE.Vector3, o: THREE.Object3D) => facing(to.clone().sub(from), Z, new THREE.Quaternion()).invert().multiply(turn(o));
      return { thigh, shin, foot, hipAt: a.clone().sub(this.hipsRest), footAt: c, thighRest: rest(a, b, thigh), shinRest: rest(b, c, shin), footRest: turn(foot), upper: a.distanceTo(b), lower: b.distanceTo(c), shift: s === 'L' ? 0 : 0.5, lift: 0 };
    };
    this.legs = { L: leg('L'), R: leg('R') };
    this.hipsTurn = turn(bone('hips'));
    this.torso = ['spine', 'chest', 'neck'].map((n) => ({ bone: bone(n), rest: turn(bone(n)) }));
  }
  private readonly hipsTurn: THREE.Quaternion;

  /** Coup reçu, direction dans le repère du bassin. */
  hit(x: number, z: number): void { this.flinchSpeed.x += z * 3.4; this.flinchSpeed.y += x * 3.4; }
  recoil(): void { this.kick = 1; }

  pose(dt: number, p: Pose): void {
    this.time += dt;
    const speed = Math.hypot(p.vx, p.vz);
    const dirX = speed > 0.01 ? p.vx / speed : 0;
    const dirZ = speed > 0.01 ? p.vz / speed : 1;
    const sideways = Math.abs(dirX);
    const g = gait(speed, sideways);
    const moving = smooth(0.08, 0.7, speed);
    // Sur place, il fait de petits pas pour accompagner la rotation du bassin.
    const shuffle = (1 - moving) * smooth(0.5, 2, Math.abs(p.turning));
    if (speed > 0.08 || shuffle > 0) this.phase = (this.phase + dt / (speed > 0.08 ? g.period : 0.7)) % 1;

    // Réactions amorties : inclinaison à l'accélération, sursaut aux impacts, recul du tir.
    const k = 1 - Math.exp(-7 * dt);
    this.lean.x += (clamp((p.vz - this.last.x) / Math.max(dt, 1e-3), -8, 8) * 0.022 - this.lean.x) * k;
    this.lean.y += (clamp((p.vx - this.last.y) / Math.max(dt, 1e-3), -8, 8) * 0.018 - this.lean.y) * k;
    this.last.set(p.vz, p.vx);
    this.flinchSpeed.addScaledVector(this.flinch, -190 * dt).multiplyScalar(Math.exp(-15 * dt));
    this.flinch.addScaledVector(this.flinchSpeed, dt);
    this.kick *= Math.exp(-20 * dt);

    const run = smooth(2.1, 3.8, speed);
    const cycle = this.phase * Math.PI * 2;
    const breath = Math.sin(this.time * 1.7) * 0.012;
    const bounce = (run > 0 ? Math.cos(cycle * 2 + 0.9) * 0.035 * run : 0) + Math.cos(cycle * 2) * 0.016 * moving * (1 - run);
    const sway = Math.sin(cycle) * 0.022 * moving;
    const drop = 0.035 + 0.02 * moving + 0.045 * run + p.crouch * 0.42;
    const hips = this.bones.hips!;
    hips.position.set(this.hipsRest.x + sway, this.hipsRest.y - drop + bounce, this.hipsRest.z - p.crouch * 0.06);
    const pelvis = Math.sin(cycle + Math.PI / 2) * (0.1 + 0.08 * run) * moving * dirZ;
    hipsTurn.setFromEuler(euler.set(0.05 * run + this.lean.x * 0.5, pelvis, -sway * 1.6 - this.lean.y * 0.6, 'YXZ'));
    hips.quaternion.copy(hipsTurn).multiply(this.hipsTurn);

    for (const s of SIDES) this.leg(this.legs[s], s === 'L' ? 1 : -1, dt, p, { speed, dirX, dirZ, moving, shuffle, g });

    // Le buste rattrape la direction visée en trois étages, et contrebalance le bassin.
    const low = 1 - p.ready;
    const forward = 0.04 + 0.13 * run + 0.03 * moving + this.lean.x + p.crouch * 0.12;
    const turn = p.twist - pelvis;
    this.bend(0, turn * 0.45, forward * 0.6 + this.flinch.x * 0.5, this.flinch.y * 0.4 - this.lean.y);
    this.bend(1, turn - low * 0.42, -p.pitch + low * 0.3 + this.flinch.x + breath - this.kick * 0.035, this.flinch.y - low * 0.08);
    this.bend(2, turn - this.flinch.y * 0.5, -p.pitch * 0.85 + this.flinch.x * 0.4 + breath * 0.5, (1 - low) * 0.1);
  }

  /** Oriente un étage du buste dans le repère du soldat. */
  private bend(i: number, yaw: number, pitch: number, roll: number): void {
    const { bone, rest } = this.torso[i]!;
    q.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ')).multiply(rest);
    // Orientation absolue du parent, recomposée depuis le bassin.
    q2.copy(this.bones.hips!.quaternion);
    for (let k = 0; k < i; k++) q2.multiply(this.torso[k]!.bone.quaternion);
    bone.quaternion.copy(q2.invert().multiply(q));
  }

  private leg(leg: Leg, sign: number, dt: number, p: Pose, m: { speed: number; dirX: number; dirZ: number; moving: number; shuffle: number; g: ReturnType<typeof gait> }): void {
    const hips = this.bones.hips!;
    hip.copy(leg.hipAt).applyQuaternion(hipsTurn).add(hips.position);
    const step = footstep(this.phase + leg.shift, m.speed, m.g);
    // Arrêté : appuis décalés, pied gauche devant. Accroupi : un genou vers le sol.
    const still = 1 - m.moving;
    const stand = sign * (0.1 + 0.02 * p.ready);
    const spread = (0.06 * p.ready + 0.02 + 0.2 * p.crouch) * sign;
    const narrow = 1 - 0.35 * smooth(2.4, 4, m.speed);
    foot.set(leg.footAt.x * narrow + sign * 0.03 * still + m.dirX * step.along * m.moving, 0, leg.footAt.z + m.dirZ * step.along * m.moving + (stand * 0.6 + spread) * still);
    const shuffling = Math.max(0, Math.sin((this.phase + leg.shift) * Math.PI * 2)) * 0.07 * m.shuffle;
    const kneel = p.crouch * still * (sign < 0 ? 1 : 0);
    leg.lift += (clamp(p.floor(foot.x, foot.z), -0.38, 0.38) - leg.lift) * (1 - Math.exp(-18 * dt));
    foot.y = leg.footAt.y + step.up * m.moving + shuffling + leg.lift + kneel * 0.09;
    const roll = step.roll * m.moving * m.dirZ + kneel * 0.95;
    // Sur la pointe, la cheville monte.
    if (roll > 0) foot.y += Math.sin(roll) * 0.13;

    along.copy(foot).sub(hip);
    const reach = clamp(along.length(), 0.2, leg.upper + leg.lower - 0.004);
    along.normalize();
    pole.set(sign * (0.1 + 0.16 * p.crouch), 0, 1);
    pole.addScaledVector(along, -pole.dot(along)).normalize();
    const c = (leg.upper ** 2 + reach ** 2 - leg.lower ** 2) / (2 * leg.upper * reach);
    foot.copy(hip).addScaledVector(along, reach);
    knee.copy(hip).addScaledVector(along, leg.upper * c).addScaledVector(pole, leg.upper * Math.sqrt(Math.max(0, 1 - c * c)));

    const ahead = pole.clone();
    const thigh = facing(knee.clone().sub(hip), ahead, new THREE.Quaternion()).multiply(leg.thighRest);
    const shin = facing(foot.sub(knee), ahead, new THREE.Quaternion()).multiply(leg.shinRest);
    leg.thigh.quaternion.copy(q.copy(hips.quaternion).invert().multiply(thigh));
    leg.shin.quaternion.copy(q.copy(thigh).invert().multiply(shin));
    q2.setFromAxisAngle(Y, sign * 0.12).multiply(q.setFromAxisAngle(X, roll)).multiply(leg.footRest);
    leg.foot.quaternion.copy(q.copy(shin).invert().multiply(q2));
  }
}
const euler = new THREE.Euler();
