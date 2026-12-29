import { describe, expect, it } from 'vitest';
import { Bot, type BotWorld, type Prey } from '../src/bot';
import { Navigation } from '../src/navigation';
import { box, Colliders, STAND_HEIGHT } from '../src/physics';
import { footstep, gait } from '../src/rig';

const FLAT = 2;
function arena(...walls: ReturnType<typeof box>[]) {
  const colliders = new Colliders();
  colliders.add(...walls);
  const ground = () => FLAT;
  const nav = new Navigation(40, ground, colliders);
  const prey: Prey = { pos: { x: 0, y: FLAT, z: 0 }, vel: { x: 0, y: 0, z: 0 }, height: STAND_HEIGHT, alive: false, crouched: false };
  let seed = 1;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const world: BotWorld = { nav, colliders, ground, terrain: ground, prey, bots: [], budget: { paths: 1 }, random };
  return { nav, colliders, world, prey };
}
const run = (bot: Bot, world: BotWorld, seconds: number, each: () => void = () => {}) => {
  world.bots = [bot];
  for (let i = 0; i < seconds * 60; i++) { world.budget.paths = 1; bot.update(1 / 60, world, 100); each(); }
};

describe('trajets', () => {
  it('contourne un mur au lieu de le traverser', () => {
    const { nav } = arena(box(0, FLAT, 0, 20, 3, 0.4));
    const path = nav.path({ x: 0, y: FLAT, z: -5 }, { x: 0, y: FLAT, z: 5 })!;
    expect(path.length).toBeGreaterThan(1);
    expect(Math.max(...path.map((p) => Math.abs(p.x)))).toBeGreaterThan(10);
    let here = { x: 0, z: -5 };
    for (const p of path) { expect(nav.straight(here.x, here.z, p.x, p.z)).toBe(true); here = p; }
  });
  it('monte une marche basse et ferme les endroits sans accès', () => {
    const walls = [box(10, FLAT, 6, 8, 3, 0.4), box(10, FLAT, 14, 8, 3, 0.4), box(6, FLAT, 10, 0.4, 3, 8), box(14, FLAT, 10, 0.4, 3, 8)];
    const { nav } = arena(box(-10, FLAT, 0, 4, 0.2, 4), ...walls);
    expect(nav.floor(-10, 0)).toBeCloseTo(FLAT + 0.2);
    expect(nav.walkable(-10, 0)).toBe(true);
    expect(nav.walkable(10, 10)).toBe(false);
  });
});

describe('soldat', () => {
  it('patrouille sans jamais entrer dans un mur ni rester bloqué', () => {
    const { colliders, world } = arena(box(0, FLAT, 0, 8, 3, 0.4), box(6, FLAT, 6, 3, 3, 3), box(-6, FLAT, -6, 3, 3, 3));
    const bot = new Bot({ x: 0, z: 0, radius: 18 }, 0.5);
    bot.spawn({ x: 0, y: FLAT, z: 8 }, 0);
    let travelled = 0;
    let last = { ...bot.pos };
    run(bot, world, 60, () => {
      travelled += Math.hypot(bot.pos.x - last.x, bot.pos.z - last.z);
      last = { ...bot.pos };
      expect(colliders.all.some((b) => bot.pos.x > b.min.x && bot.pos.x < b.max.x && bot.pos.z > b.min.z && bot.pos.z < b.max.z)).toBe(false);
    });
    expect(travelled).toBeGreaterThan(25);
  });
  it('remarque le joueur, se tourne vers lui et tire', () => {
    const { world, prey } = arena();
    const bot = new Bot({ x: 0, z: 0, radius: 18 }, 0.2);
    bot.spawn({ x: 0, y: FLAT, z: -12 }, 0);
    prey.alive = true;
    let shots = 0;
    run(bot, world, 6, () => { shots += Number(bot.shooting); });
    expect(bot.fighting).toBe(true);
    expect(shots).toBeGreaterThan(3);
  });
  it('ne voit pas à travers un mur', () => {
    const { world, prey } = arena(box(0, FLAT, -6, 60, 4, 0.4));
    const bot = new Bot({ x: 0, z: -14, radius: 5 }, 0.2);
    bot.spawn({ x: 0, y: FLAT, z: -12 }, 0);
    prey.alive = true;
    let shots = 0;
    run(bot, world, 5, () => { shots += Number(bot.shooting); });
    expect(shots).toBe(0);
  });
  it('court se mettre à couvert quand il est presque trempé', () => {
    const { prey } = arena(box(6, FLAT, -12, 0.4, 3, 6));
    const bot = new Bot({ x: 0, z: -12, radius: 10 }, 0.2);
    bot.spawn({ x: 0, y: FLAT, z: -12 }, 0);
    prey.alive = true;
    bot.struck(prey.pos, 30);
    expect(bot.mood).toBe('couvert');
  });
});

describe('marche', () => {
  it('le pied posé recule exactement à la vitesse du corps', () => {
    for (const speed of [1.4, 2.7, 4.7]) {
      const g = gait(speed, 0);
      const a = footstep(0.05, speed, g).along;
      const b = footstep(0.25, speed, g).along;
      expect((a - b) / (0.2 * g.period)).toBeCloseTo(speed);
    }
  });
});
