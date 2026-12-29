// Règles de déplacement du joueur, sans rendu ni clavier : testables et réutilisables côté serveur.
import { CROUCH_HEIGHT, fits, moveBody, STAND_HEIGHT, type Body, type Colliders } from './physics';

export const WALK = 4.6;
export const SPRINT = 7.4;
export const AIM_WALK = 2.6;
export const CROUCH_WALK = 2.5;
export const SLIDE_START = 10.2;
export const SLIDE_TIME = 0.85;
const JUMP = 6.6;

export interface Intent {
  move: { x: number; y: number };
  yaw: number;
  sprint: boolean;
  aim: boolean;
  jump: boolean;
  crouch: boolean;
}
export type Stance = 'debout' | 'accroupi' | 'glissade';

export class Mover {
  readonly body: Body;
  stance: Stance = 'debout';
  sprinting = false;
  /** Vitesse de chute au dernier contact avec le sol, pour l'effet de réception. */
  landed = 0;
  private slideLeft = 0;
  private slide = { x: 0, z: 0 };
  private jumpHeld = false;

  constructor(x: number, y: number, z: number) {
    this.body = { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, onGround: true, height: STAND_HEIGHT };
  }

  step(intent: Intent, dt: number, colliders: Colliders, ground: (x: number, z: number) => number): void {
    const { body } = this;
    const { vel, pos } = body;
    const { move } = intent;
    const sin = Math.sin(intent.yaw);
    const cos = Math.cos(intent.yaw);
    const forward = { x: -sin, z: -cos };

    if (intent.crouch) {
      if (this.stance === 'debout') {
        if (this.sprinting && body.onGround) {
          this.stance = 'glissade';
          this.slideLeft = SLIDE_TIME;
          const speed = Math.hypot(vel.x, vel.z) || 1;
          this.slide = { x: vel.x / speed, z: vel.z / speed };
        } else this.stance = 'accroupi';
      } else this.stand(colliders);
    }

    const wantsJump = intent.jump && !this.jumpHeld;
    this.jumpHeld = intent.jump;
    if (wantsJump && body.onGround) {
      if (this.stance === 'debout' || this.stand(colliders)) vel.y = JUMP;
    }
    // Se remettre à courir relève le joueur accroupi.
    if (this.stance === 'accroupi' && intent.sprint && move.y > 0.5 && !intent.aim) this.stand(colliders);
    body.height = this.stance === 'debout' ? STAND_HEIGHT : CROUCH_HEIGHT;

    this.sprinting = this.stance === 'debout' && intent.sprint && !intent.aim && move.y > 0.5;
    let speed = this.stance === 'accroupi' ? CROUCH_WALK : intent.aim ? AIM_WALK : this.sprinting ? SPRINT : WALK;
    if (pos.y < -0.35) speed *= 0.55;

    if (this.stance === 'glissade') {
      this.slideLeft -= dt;
      const left = Math.max(0, this.slideLeft / SLIDE_TIME);
      const pace = CROUCH_WALK + (SLIDE_START - CROUCH_WALK) * left;
      vel.x = this.slide.x * pace;
      vel.z = this.slide.z * pace;
      if (this.slideLeft <= 0) this.stance = 'accroupi';
    } else {
      const wantX = (move.x * cos + move.y * forward.x) * speed;
      const wantZ = (-move.x * sin + move.y * forward.z) * speed;
      const grip = 1 - Math.exp(-(body.onGround ? 13 : 3) * dt);
      vel.x += (wantX - vel.x) * grip;
      vel.z += (wantZ - vel.z) * grip;
    }

    const wasInAir = !body.onGround;
    const falling = -vel.y;
    moveBody(body, dt, colliders, ground);
    this.landed = wasInAir && body.onGround ? falling : 0;
  }

  /** Se relève si le plafond le permet. */
  private stand(colliders: Colliders): boolean {
    if (!fits(this.body.pos, STAND_HEIGHT, colliders)) return false;
    this.stance = 'debout';
    this.body.height = STAND_HEIGHT;
    return true;
  }
}
