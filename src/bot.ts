// Décisions et déplacements d'un soldat, sans rendu : testables seuls et réutilisables côté serveur.
import type { Navigation } from './navigation';
import { CROUCH_HEIGHT, moveBody, STAND_HEIGHT, type Body, type Colliders, type Vec3 } from './physics';

export type Mood = 'patrouille' | 'alerte' | 'combat' | 'couvert' | 'recherche';

export const PATROL_SPEED = 1.45;
const ALERT_SPEED = 2.4;
const FIGHT_SPEED = 2.7;
const RUN_SPEED = 4.7;
const SIGHT = 52;
const FIELD = Math.cos(1.1);
const EYE = 1.62;
const RELOAD_TIME = 2.4;
const SHOTS = 26;
const SHOT_EVERY = 0.1;
/** Au plus deux soldats tirent en même temps : les autres se replacent, comme dans les jeux du genre. */
const MAX_SHOOTERS = 2;

/** Ce que le soldat sait du joueur. */
export interface Prey { pos: Vec3; vel: Vec3; height: number; alive: boolean; crouched: boolean }
export interface BotWorld {
  nav: Navigation;
  colliders: Colliders;
  ground: (x: number, z: number) => number;
  terrain: (x: number, z: number) => number;
  prey: Prey;
  bots: readonly Bot[];
  /** Nombre de recherches de chemin encore permises pendant cette image. */
  budget: { paths: number };
  random: () => number;
}
export interface Post { x: number; z: number; radius: number }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const flat = (a: Vec3, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const approach = (from: number, to: number, step: number) => from + Math.max(-step, Math.min(step, to - from));

/** Rien de solide ni de colline entre deux points. */
export function visible(a: Vec3, b: Vec3, colliders: Colliders, terrain: (x: number, z: number) => number): boolean {
  if (colliders.cast(a, b)) return false;
  const steps = Math.floor(Math.hypot(b.x - a.x, b.z - a.z) / 3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (terrain(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > a.y + (b.y - a.y) * t) return false;
  }
  return true;
}

export class Bot {
  readonly body: Body = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true, height: STAND_HEIGHT };
  mood: Mood = 'patrouille';
  /** Direction du buste et du regard. */
  aim = 0;
  pitch = 0;
  /** Direction du bassin : elle suit la marche et reste à portée du buste. */
  hips = 0;
  crouching = false;
  /** 0 arme basse, 1 arme épaulée. */
  ready = 0;
  /** Vrai pendant l'image où une pression sur la détente est décidée. */
  shooting = false;
  sees = false;
  shots = SHOTS;
  private path: Vec3[] = [];
  private leg = 0;
  private wanted: { goal: Vec3; speed: number } | null = null;
  private speed = 0;
  private wait = 0;
  private glance = 0;
  private glanceIn = 0;
  private lookIn = 0;
  private noticed = 0;
  private lost = 0;
  private reload = 0;
  private burst = 0;
  private rest = 0;
  private cadence = 0;
  private plan = 0;
  private stun = 0;
  private stuck = 0;
  private error = { yaw: 0, pitch: 0 };
  private readonly known: Vec3 = { x: 0, y: 0, z: 0 };
  private turnRate = 0;

  constructor(readonly post: Post, private readonly nerve: number) {}

  get pos(): Vec3 { return this.body.pos; }
  get moving(): number { return Math.hypot(this.body.vel.x, this.body.vel.z); }
  get eye(): Vec3 { return { x: this.pos.x, y: this.pos.y + (this.crouching ? EYE - 0.5 : EYE), z: this.pos.z }; }
  get fighting(): boolean { return this.mood === 'combat' || this.mood === 'couvert'; }

  spawn(at: Vec3, heading: number): void {
    Object.assign(this.body.pos, at);
    this.body.vel.x = this.body.vel.y = this.body.vel.z = 0;
    this.aim = this.hips = heading;
    this.pitch = this.turnRate = this.stuck = this.stun = this.noticed = this.reload = this.burst = 0;
    this.shots = SHOTS;
    this.calm();
  }

  /** Retour à la ronde, par exemple quand le joueur vient d'être éliminé. */
  calm(): void {
    this.mood = 'patrouille';
    this.warned = false;
    this.sees = this.crouching = this.shooting = false;
    this.halt();
    this.wait = 0.5 + this.nerve * 2;
  }

  /** Un bruit ou un allié signale une position. */
  hear(at: Vec3, delay: number): void {
    if (this.mood === 'combat' || this.mood === 'couvert') return;
    const fresh = this.mood === 'patrouille';
    Object.assign(this.known, at);
    if (this.mood === 'alerte' && this.wait > 0) return;
    this.mood = 'alerte';
    if (fresh) { this.halt(); this.wait = delay; }
  }

  /** Touché : le soldat sait d'où vient le jet et réagit tout de suite. */
  struck(from: Vec3, dry: number): void {
    Object.assign(this.known, from);
    this.stun = 0.22;
    this.noticed = Math.max(this.noticed, 0.8);
    if (dry < 45 && this.mood !== 'couvert') this.enter('couvert');
    else if (!this.fighting) this.enter('combat');
  }

  private enter(mood: Mood): void {
    this.mood = mood;
    this.plan = this.lost = this.burst = 0;
    this.crouching = false;
    this.halt();
    this.wait = 0;
  }

  private halt(): void { this.path = []; this.leg = 0; this.wanted = null; }
  private go(goal: Vec3, speed: number): void { this.wanted = { goal, speed }; }
  private get travelling(): boolean { return this.wanted !== null || this.leg < this.path.length; }

  update(dt: number, world: BotWorld, dry: number): void {
    this.shooting = false;
    this.stun = Math.max(0, this.stun - dt);
    this.look(dt, world);
    if (this.mood === 'patrouille') this.patrol(dt, world);
    else if (this.mood === 'alerte') this.investigate(dt, world);
    else if (this.mood === 'combat') this.fight(dt, world, dry);
    else if (this.mood === 'couvert') this.hide(dt, world, dry);
    else this.searchArea(dt, world);
    if (this.reload > 0) {
      this.reload -= dt;
      if (this.reload <= 0) this.shots = SHOTS;
    }
    const armed = this.mood !== 'patrouille' && !(this.mood === 'couvert' && this.moving > 3);
    this.ready = approach(this.ready, armed ? 1 : 0, dt * 3.2);
    this.route(world);
    this.walk(dt, world);
    this.turn(dt);
  }

  // --- Perception

  private look(dt: number, world: BotWorld): void {
    const { prey } = world;
    this.lookIn -= dt;
    if (this.lookIn <= 0) {
      this.lookIn = 0.14 + this.nerve * 0.08;
      const target = { x: prey.pos.x, y: prey.pos.y + prey.height * 0.8, z: prey.pos.z };
      const distance = flat(this.pos, target);
      const facing = ((target.x - this.pos.x) * Math.sin(this.aim) + (target.z - this.pos.z) * Math.cos(this.aim)) / (distance || 1);
      const loud = Math.hypot(prey.vel.x, prey.vel.z) > 5.5 && !prey.crouched;
      const aware = facing > FIELD || this.fighting || distance < (loud ? 13 : prey.crouched ? 2.5 : 5);
      this.sees = prey.alive && distance < SIGHT && aware && visible(this.eye, target, world.colliders, world.terrain);
    }
    if (!this.sees) {
      this.noticed = Math.max(0, this.noticed - dt * 0.35);
      return;
    }
    // Plus la cible est loin ou discrète, plus il faut de temps pour la remarquer.
    const distance = flat(this.pos, prey.pos);
    this.noticed += dt / ((0.35 + distance / 55) * (prey.crouched ? 1.7 : 1) * (0.8 + this.nerve * 0.5));
    Object.assign(this.known, prey.pos);
    if (this.noticed < 1 || this.fighting) return;
    this.enter('combat');
    for (const bot of world.bots) if (bot !== this && flat(bot.pos, this.pos) < 24) bot.hear(this.known, 0.4 + bot.nerve * 0.8);
  }

  // --- Comportements

  private patrol(dt: number, world: BotWorld): void {
    this.glanceAround(dt, world, 0.55);
    if (this.travelling) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1.6 + world.random() * 4;
    const { post } = this;
    for (let k = 0; k < 8; k++) {
      const a = world.random() * Math.PI * 2;
      const d = Math.sqrt(world.random()) * post.radius * 0.8;
      const goal = { x: post.x + Math.cos(a) * d, y: 0, z: post.z + Math.sin(a) * d };
      if (!world.nav.walkable(goal.x, goal.z) || flat(this.pos, goal) < 7) continue;
      this.go(goal, PATROL_SPEED * (0.9 + this.nerve * 0.25));
      return;
    }
  }

  private investigate(dt: number, world: BotWorld): void {
    if (this.wait > 0) {
      this.wait -= dt;
      this.face(this.known);
      if (this.wait <= 0) this.go({ ...this.known }, ALERT_SPEED);
      return;
    }
    this.glanceAround(dt, world, 0.35);
    if (!this.travelling || flat(this.pos, this.known) < 5) { this.enter('recherche'); this.wait = 5 + world.random() * 3; }
  }

  private searchArea(dt: number, world: BotWorld): void {
    this.glanceAround(dt, world, 1);
    this.wait -= dt;
    if (this.wait <= 0) return this.calm();
    if (this.travelling || this.wait < 2) return;
    const a = world.random() * Math.PI * 2;
    const goal = { x: this.pos.x + Math.cos(a) * 7, y: 0, z: this.pos.z + Math.sin(a) * 7 };
    if (world.nav.walkable(goal.x, goal.z)) this.go(goal, ALERT_SPEED);
  }

  private fight(dt: number, world: BotWorld, dry: number): void {
    const { prey } = world;
    if (!prey.alive) return this.calm();
    if (this.sees) this.lost = 0; else this.lost += dt;
    if (this.lost > 1.6) {
      this.enter('alerte');
      this.wait = 0.2 + this.nerve * 0.7;
      return;
    }
    if (dry < 38 || this.shots <= 0) return this.enter('couvert');
    const distance = flat(this.pos, this.known);
    this.takeAim(world, distance);
    this.pull(dt, world, distance);

    this.plan -= dt;
    if (this.plan > 0) return;
    this.plan = 1.5 + world.random() * 1.9;
    // Une fois sur quatre, il s'arrête et s'accroupit pour mieux viser.
    if (this.sees && !this.travelling && distance > 9 && world.random() < 0.28) { this.crouching = true; return; }
    this.crouching = false;
    const spot = this.choose(world, 12, 9, (p, seen) => {
      if (!seen) return -Infinity;
      const range = flat(p, this.known);
      const crowd = world.bots.some((b) => b !== this && flat(b.pos, p) < 3) ? 6 : 0;
      return -Math.abs(range - (13 + this.nerve * 7)) - crowd - Math.abs(flat(p, this.pos) - 5) * 0.6;
    });
    if (spot) this.go(spot, distance > 32 ? RUN_SPEED * 0.8 : FIGHT_SPEED);
    else if (!this.sees) this.go({ ...this.known }, ALERT_SPEED);
  }

  private hide(dt: number, world: BotWorld, dry: number): void {
    if (!world.prey.alive) return this.calm();
    if (this.plan === 0) {
      this.plan = 1;
      this.wait = 3.2 + this.nerve * 1.5;
      const spot = this.choose(world, 22, 16, (p, seen) => (seen ? -30 : 0) - flat(p, this.pos) + Math.min(flat(p, this.known), 14) * 0.7);
      if (spot) this.go(spot, RUN_SPEED);
    }
    if (this.shots < SHOTS && this.reload <= 0) this.reload = RELOAD_TIME;
    if (this.travelling) { this.crouching = false; return; }
    this.crouching = true;
    this.face(this.known);
    this.wait -= dt;
    // Débusqué pendant qu'il se cache : il riposte si son réservoir le permet.
    if ((this.sees && this.reload <= 0 && this.shots > 0 && this.wait < 2.4) || (this.wait <= 0 && this.reload <= 0 && dry > 30)) this.enter('combat');
  }

  /** Meilleure position atteignable autour de lui, d'après une note. */
  private choose(world: BotWorld, tries: number, reach: number, score: (p: Vec3, seen: boolean) => number): Vec3 | null {
    let best: Vec3 | null = null;
    let top = -Infinity;
    const threat = { x: this.known.x, y: this.known.y + 1.4, z: this.known.z };
    for (let k = 0; k < tries; k++) {
      const a = world.random() * Math.PI * 2;
      const d = 2.5 + world.random() * (reach - 2.5);
      const x = this.pos.x + Math.cos(a) * d;
      const z = this.pos.z + Math.sin(a) * d;
      if (!world.nav.walkable(x, z)) continue;
      const p = { x, y: world.nav.floor(x, z), z };
      const note = score(p, visible({ x, y: p.y + 1.1, z }, threat, world.colliders, world.terrain));
      if (note > top) { top = note; best = p; }
    }
    return best;
  }

  // --- Visée et tir

  private face(at: Vec3): void { this.glance = Math.atan2(at.x - this.pos.x, at.z - this.pos.z); this.pitchGoal = 0; }
  private pitchGoal = 0;

  private takeAim(world: BotWorld, distance: number): void {
    const { prey } = world;
    // Il anticipe un peu la course du joueur, sans jamais être parfait.
    const lead = this.sees ? (distance / 62) * 0.7 : 0;
    const x = this.known.x + prey.vel.x * lead;
    const z = this.known.z + prey.vel.z * lead;
    const y = this.known.y + prey.height * 0.62 + 3 * (distance / 62) ** 2;
    this.glance = Math.atan2(x - this.pos.x, z - this.pos.z) + this.error.yaw;
    this.pitchGoal = Math.atan2(y - (this.eye.y - 0.25), distance) + this.error.pitch;
  }

  private pull(dt: number, world: BotWorld, distance: number): void {
    this.cadence -= dt;
    this.rest -= dt;
    if (!this.sees || this.reload > 0) { this.burst = 0; return; }
    if (this.burst <= 0) {
      if (this.rest > 0) return;
      if (world.bots.filter((b) => b !== this && b.burst > 0).length >= MAX_SHOOTERS) { this.rest = 0.3; return; }
      this.burst = 4 + Math.floor(world.random() * 6);
      // L'erreur diminue quand le joueur est proche ou immobile.
      const moving = Math.min(1, Math.hypot(world.prey.vel.x, world.prey.vel.z) / 5);
      const wide = (0.03 + 0.036 * moving + 0.016 * this.nerve + (this.warned ? 0 : 0.03)) * (this.crouching ? 0.7 : 1);
      this.error = { yaw: (world.random() - 0.5) * 2 * wide, pitch: (world.random() - 0.5) * wide };
      // La première rafale prévient le joueur plus qu'elle ne le touche.
      this.warned = true;
      this.cadence = 0.18;
      return;
    }
    if (this.cadence > 0 || Math.abs(wrap(this.glance - this.aim)) > 0.09 || distance > 48) return;
    this.cadence = SHOT_EVERY;
    this.shooting = true;
    this.shots--;
    if (--this.burst <= 0 || this.shots <= 0) { this.burst = 0; this.rest = 0.7 + world.random() * 1.1; }
  }

  // --- Déplacement

  private glanceAround(dt: number, world: BotWorld, width: number): void {
    this.glanceIn -= dt;
    this.pitchGoal = 0;
    const heading = this.moving > 0.4 ? Math.atan2(this.body.vel.x, this.body.vel.z) : null;
    if (this.glanceIn <= 0) {
      this.glanceIn = 1.1 + world.random() * 2.2;
      this.offset = world.random() < 0.4 ? 0 : (world.random() - 0.5) * 2 * width;
      if (heading === null) this.glance = this.hips + this.offset * 1.8;
    }
    if (heading !== null) this.glance = heading + this.offset;
  }
  private offset = 0;
  private warned = false;

  /** Calcule le trajet demandé, dès que le budget de l'image le permet. */
  private route(world: BotWorld): void {
    if (!this.wanted || world.budget.paths <= 0) return;
    world.budget.paths--;
    this.path = world.nav.path(this.pos, this.wanted.goal) ?? [];
    this.leg = 0;
    this.speed = this.wanted.speed;
    this.wanted = null;
    this.stuck = 0;
  }

  private walk(dt: number, world: BotWorld): void {
    const { body, pos } = this;
    let wx = 0;
    let wz = 0;
    if (this.leg < this.path.length && !this.crouching) {
      let goal = this.path[this.leg]!;
      const last = this.leg === this.path.length - 1;
      let gap = flat(pos, goal);
      if (gap < (last ? 0.25 : 0.55)) {
        this.leg++;
        if (this.leg < this.path.length) { goal = this.path[this.leg]!; gap = flat(pos, goal); }
      }
      if (this.leg < this.path.length && gap > 1e-3) {
        // Il ralentit avant de s'arrêter, et un peu dans les virages serrés.
        const slow = last ? Math.min(1, Math.sqrt(gap / (this.speed * 0.32))) : 1;
        const vx = (goal.x - pos.x) / gap;
        const vz = (goal.z - pos.z) / gap;
        const along = this.moving > 0.5 ? (body.vel.x * vx + body.vel.z * vz) / this.moving : 1;
        const speed = this.speed * slow * (0.62 + 0.38 * Math.max(0, along)) * (this.stun > 0 ? 0.5 : 1);
        wx = vx * speed;
        wz = vz * speed;
      }
    }
    // Les soldats s'écartent les uns des autres au lieu de se traverser.
    for (const other of world.bots) {
      if (other === this) continue;
      const dx = pos.x - other.pos.x;
      const dz = pos.z - other.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.2 || d < 1e-3) continue;
      const push = (1.2 - d) * 2.2;
      wx += (dx / d) * push;
      wz += (dz / d) * push;
    }
    const pace = Math.hypot(wx, wz) > this.moving ? 7.5 : 11;
    const dx = wx - body.vel.x;
    const dz = wz - body.vel.z;
    const change = Math.hypot(dx, dz);
    const share = change > 0 ? Math.min(1, (pace * dt) / change) : 0;
    body.vel.x += dx * share;
    body.vel.z += dz * share;
    const before = { x: pos.x, z: pos.z };
    moveBody(body, dt, world.colliders, world.ground);
    body.height = this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT;

    const asked = Math.hypot(wx, wz);
    if (asked > 0.5 && flat(pos, before) < asked * dt * 0.25) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt);
    if (this.stuck > 0.7) {
      // Coincé : il repart du même but par un autre trajet, ou abandonne ce point.
      const goal = this.path.at(-1);
      this.halt();
      if (goal && world.random() < 0.5) this.go(goal, this.speed);
      this.stuck = 0;
    }
  }

  private turn(dt: number): void {
    const quick = this.fighting ? 7.5 : this.mood === 'patrouille' ? 2.6 : 5;
    // Rotation amortie : elle démarre et s'arrête en douceur.
    const gap = wrap(this.glance - this.aim);
    const goal = Math.max(-quick, Math.min(quick, gap * 9));
    this.turnRate = approach(this.turnRate, goal, dt * quick * 9);
    this.aim = wrap(this.aim + this.turnRate * dt);
    this.pitch += (this.pitchGoal - this.pitch) * (1 - Math.exp(-9 * dt));

    let wish = this.aim;
    if (this.moving > 0.35) {
      wish = Math.atan2(this.body.vel.x, this.body.vel.z);
      const side = wrap(wish - this.aim);
      // En reculant, le bassin reste face à la cible et les jambes marchent en arrière.
      if (Math.abs(side) > 1.9) wish = wrap(wish + Math.PI);
      wish = this.aim + Math.max(-0.95, Math.min(0.95, wrap(wish - this.aim)));
    } else if (Math.abs(wrap(this.hips - this.aim)) < 0.7) wish = this.hips;
    this.hips = wrap(this.hips + wrap(wish - this.hips) * (1 - Math.exp(-(this.moving > 0.35 ? 9 : 5) * dt)));
    const twist = wrap(this.hips - this.aim);
    if (Math.abs(twist) > 1.25) this.hips = wrap(this.aim + Math.sign(twist) * 1.25);
  }
}
