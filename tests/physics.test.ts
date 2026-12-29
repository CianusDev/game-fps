import { describe, expect, it } from 'vitest';
import { BODY_RADIUS, box, moveBody, segmentBox, segmentSphere, type Body } from '../src/physics';
import { SHOT_COST, SHOT_INTERVAL, Tank } from '../src/tank';

const body = (x = 0, y = 0, z = 0): Body => ({ pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, onGround: true });
const run = (b: Body, seconds: number, boxes = [box(3, 0, 0, 1, 1.2, 1)]) => {
  for (let i = 0; i < seconds * 60; i++) moveBody(b, 1 / 60, boxes, 38);
};

describe('déplacement', () => {
  it('bloque contre un mur et laisse glisser', () => {
    const b = body();
    for (let i = 0; i < 120; i++) { b.vel.x = 5; b.vel.z = 0.1; moveBody(b, 1 / 60, [box(3, 0, 0, 1, 3, 9)], 38); }
    expect(b.pos.x).toBeCloseTo(2.5 - BODY_RADIUS);
    expect(b.pos.z).toBeCloseTo(0.2);
  });
  it('se pose sur une caisse', () => {
    const b = body(3, 3);
    run(b, 2);
    expect(b.pos.y).toBe(1.2);
    expect(b.onGround).toBe(true);
  });
  it("ne quitte pas l'île", () => {
    const b = body();
    for (let i = 0; i < 1200; i++) { b.vel.z = 8; moveBody(b, 1 / 60, [], 38); }
    expect(Math.hypot(b.pos.x, b.pos.z)).toBeCloseTo(38);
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
});

describe('réservoir', () => {
  it.each([30, 60, 144])('garde la même cadence à %i images par seconde', (fps) => {
    const tank = new Tank();
    let shots = 0;
    for (let i = 0; i < fps * 2; i++) { tank.update(1 / fps, true); if (tank.shoot()) shots++; }
    expect(Math.abs(shots - 2 / SHOT_INTERVAL)).toBeLessThan(2);
  });
  it('se vide puis se recharge', () => {
    const tank = new Tank();
    let shots = 0;
    for (let i = 0; i < 6000; i++) { tank.update(1 / 60, false); if (tank.shoot()) shots++; }
    expect(shots).toBe(100 / SHOT_COST);
    tank.update(2, true);
    expect(tank.water).toBe(100);
  });
});
