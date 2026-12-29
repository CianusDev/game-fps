import { describe, expect, it } from 'vitest';
import { SHOT_COST, SHOT_INTERVAL, Tank } from '../src/tank';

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
