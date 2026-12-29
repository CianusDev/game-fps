import { describe, expect, it } from 'vitest';
import { CELL, GRID, LAYER_COUNT, MAP_SIZE, QUAY, ROADS, Terrain, ZONES } from '../src/terrain';

const terrain = new Terrain();

describe('île', () => {
  it('est entièrement entourée par la mer', () => {
    for (let i = 0; i < GRID; i++) {
      const p = i * CELL - MAP_SIZE / 2;
      const edge = MAP_SIZE / 2 - 1;
      for (const h of [terrain.height(p, -edge), terrain.height(p, edge), terrain.height(-edge, p), terrain.height(edge, p)]) expect(h).toBeLessThan(-1);
    }
  });
  it('garde les lieux et les routes au sec, avec des routes praticables', () => {
    for (const z of ZONES) expect(terrain.height(z.x, z.z)).toBeGreaterThan(1.5);
    for (const [x, z] of ROADS.flat()) {
      expect(terrain.height(x, z)).toBeGreaterThan(1.5);
      expect(terrain.slope(x, z)).toBeLessThan(0.8);
    }
  });
  it('a un quai plat au bord de l\'eau', () => {
    expect(terrain.height(0, QUAY.z - 6)).toBeCloseTo(QUAY.y);
    expect(terrain.height(0, QUAY.z + 4)).toBeLessThan(-5);
  });
  it('répartit toujours 100 % de matière au sol', () => {
    for (let k = 0; k < 400; k++) {
      const layers = terrain.layers((k % 20) * 24 - 230, Math.floor(k / 20) * 24 - 230);
      expect(layers).toHaveLength(LAYER_COUNT);
      expect(layers.reduce((a, b) => a + b)).toBeCloseTo(1);
    }
  });
});
