import { describe, expect, it } from 'vitest';
import { Mover, SLIDE_START, SPRINT, type Intent } from '../src/movement';
import { BODY_RADIUS, box, Colliders, CROUCH_HEIGHT, segmentBox, segmentSphere, STAND_HEIGHT, type Box } from '../src/physics';

const world = (...boxes: Box[]) => { const c = new Colliders(); c.add(...boxes); return c; };
const flat = () => 0;
const still: Intent = { move: { x: 0, y: 0 }, yaw: 0, sprint: false, aim: false, jump: false, crouch: false };
/** Avancer va vers -z quand yaw vaut 0. */
const forward: Intent = { ...still, move: { x: 0, y: 1 } };
const play = (m: Mover, seconds: number, intent: Intent, colliders = world(), ground: (x: number, z: number) => number = flat) => {
  for (let i = 0; i < seconds * 60; i++) m.step(intent, 1 / 60, colliders, ground);
};
const speed = (m: Mover) => Math.hypot(m.body.vel.x, m.body.vel.z);

describe('déplacement', () => {
  it('bloque contre un mur et laisse glisser le long', () => {
    const m = new Mover(0, 0, 0);
    play(m, 3, { ...forward, move: { x: 0.3, y: 1 } }, world(box(0, 0, -5, 40, 3, 1)));
    expect(m.body.pos.z).toBeCloseTo(-4.5 + BODY_RADIUS);
    expect(m.body.pos.x).toBeGreaterThan(2);
  });
  it('monte un escalier sans sauter mais pas une caisse haute', () => {
    const stairs = Array.from({ length: 12 }, (_, i) => box(0, 0, -2 - i * 0.3, 2, (i + 1) * 0.235, 0.3));
    const m = new Mover(0, 0, 0);
    play(m, 1.05, forward, world(...stairs, box(0, 0, -8, 2, 2.82, 5)));
    expect(m.body.pos.y).toBeGreaterThan(1.5);
    const blocked = new Mover(0, 0, 0);
    play(blocked, 2, forward, world(box(0, 0, -3, 4, 1, 1)));
    expect(blocked.body.pos.y).toBe(0);
  });
  it('se pose sur une caisse et suit la pente du sol', () => {
    const m = new Mover(3, 3, 0);
    play(m, 2, still, world(box(3, 0, 0, 1, 1.2, 1)));
    expect(m.body.pos.y).toBe(1.2);
    const hill = new Mover(0, 0, 0);
    play(hill, 2, forward, world(), (_x, z) => z * 0.3);
    expect(hill.body.pos.y).toBeCloseTo(hill.body.pos.z * 0.3);
    expect(hill.body.onGround).toBe(true);
  });
});

describe('allures', () => {
  it('sprinte, puis glisse et finit accroupi', () => {
    const m = new Mover(0, 0, 0);
    const run = { ...forward, sprint: true };
    play(m, 1, run);
    expect(speed(m)).toBeCloseTo(SPRINT, 1);
    m.step({ ...run, crouch: true }, 1 / 60, world(), flat);
    expect(m.stance).toBe('glissade');
    expect(speed(m)).toBeGreaterThan(SPRINT);
    expect(speed(m)).toBeLessThanOrEqual(SLIDE_START);
    expect(m.body.height).toBe(CROUCH_HEIGHT);
    play(m, 1, still);
    expect(m.stance).toBe('accroupi');
  });
  it('ne se relève pas sous un plafond bas', () => {
    const roof = world(box(0, 1.4, 0, 6, 1, 6));
    const m = new Mover(0, 0, 0);
    m.step({ ...still, crouch: true }, 1 / 60, world(), flat);
    m.step({ ...still, crouch: true }, 1 / 60, roof, flat);
    expect(m.stance).toBe('accroupi');
    m.step({ ...still, crouch: true }, 1 / 60, world(), flat);
    expect(m.body.height).toBe(STAND_HEIGHT);
  });
  it("saute une seule fois par appui", () => {
    const m = new Mover(0, 0, 0);
    let highest = 0;
    let takeoffs = 0;
    for (let i = 0; i < 180; i++) {
      const before = m.body.onGround;
      m.step({ ...still, jump: true }, 1 / 60, world(), flat);
      if (before && !m.body.onGround) takeoffs++;
      highest = Math.max(highest, m.body.pos.y);
    }
    expect(takeoffs).toBe(1);
    expect(highest).toBeGreaterThan(0.9);
  });
});

describe('impacts', () => {
  const a = { x: 0, y: 1, z: 0 };
  it('touche une boîte et une sphère à la bonne distance', () => {
    expect(segmentBox(a, { x: 10, y: 1, z: 0 }, box(5, 0, 0, 2, 2, 2))).toBeCloseTo(0.4);
    expect(segmentSphere(a, { x: 10, y: 1, z: 0 }, { x: 5, y: 1, z: 0 }, 1)).toBeCloseTo(0.4);
  });
  it('rate ce qui est à côté ou trop loin', () => {
    expect(segmentBox(a, { x: 10, y: 1, z: 0 }, box(5, 3, 0, 2, 2, 2))).toBeNull();
    expect(segmentSphere(a, { x: 3, y: 1, z: 0 }, { x: 5, y: 1, z: 0 }, 1)).toBeNull();
  });
  it("trouve l'obstacle le plus proche, même loin de l'origine", () => {
    const near = box(205, 0, -100, 2, 2, 2);
    const hit = world(box(230, 0, -100, 2, 2, 2), near).cast({ x: 190, y: 1, z: -100 }, { x: 240, y: 1, z: -100 });
    expect(hit?.box).toBe(near);
  });
});
