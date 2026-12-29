import type * as THREE from 'three';
import type { Assets } from '../assets';
import { Colliders } from '../physics';
import type { Quality } from '../quality';
import { Terrain } from '../terrain';
import { Builder } from './builder';
import { Ground } from './ground';
import { buildPlaces, type Refill } from './places';
import { Scatter } from './scatter';
import { Sea } from './sea';
import { Sky } from './sky';
import { Vegetation } from './vegetation';

export class World {
  readonly terrain = new Terrain();
  readonly colliders = new Colliders();
  readonly refills: Refill[];
  readonly sky: Sky;
  private readonly ground: Ground;
  private readonly sea: Sea;
  private readonly scatter: Scatter;
  private readonly vegetation: Vegetation;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, assets: Assets, quality: Quality) {
    this.sky = new Sky(scene, renderer, assets, quality);
    this.ground = new Ground(scene, this.terrain, assets);
    this.sea = new Sea(scene, this.terrain, assets);
    this.scatter = new Scatter(assets, this.colliders, quality.detailRange);
    const builder = new Builder(assets, this.colliders);
    this.refills = buildPlaces(this.terrain, this.scatter, builder, this.colliders, scene);
    this.scatter.build(scene);
    builder.build(scene);
    this.vegetation = new Vegetation(scene, this.terrain, assets, this.colliders, quality);
  }

  /** Hauteur du sol ou du fond marin : le joueur a pied jusqu'à un mètre d'eau. */
  readonly floor = (x: number, z: number): number => Math.max(-1.1, this.terrain.height(x, z));

  update(time: number, eye: THREE.Vector3): void {
    this.sky.update(eye);
    this.ground.update(eye);
    this.sea.update(time);
    this.scatter.update(eye);
    this.vegetation.update(time, eye);
  }
}
