import * as THREE from 'three';
import type { Assets } from '../assets';
import type { Quality } from '../quality';

/** Direction du soleil : celle de la photo du ciel, un peu relevée pour raccourcir les ombres. */
export const SUN = new THREE.Vector3(0.824, 0.62, 0.566).normalize();
export const HAZE = new THREE.Color(0x93a3ad);

export class Sky {
  readonly sun = new THREE.DirectionalLight(0xffdcb0, 4.4);
  private readonly step: number;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, assets: Assets, quality: Quality) {
    const sky = assets.texture('sky');
    sky.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = sky;
    const generator = new THREE.PMREMGenerator(renderer);
    scene.environment = generator.fromEquirectangular(sky).texture;
    generator.dispose();
    scene.environmentIntensity = 1.25;
    scene.fog = new THREE.FogExp2(HAZE, 0.0021);

    const { sun } = this;
    sun.castShadow = quality.shadowSize > 0;
    if (sun.castShadow) {
      const r = quality.shadowRange;
      sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 190 });
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.05;
    }
    this.step = quality.shadowSize ? (quality.shadowRange * 2) / quality.shadowSize : 1;
    scene.add(sun, sun.target);
  }

  /** L'ombre suit le joueur, par pas d'un pixel pour ne pas scintiller. */
  update(eye: THREE.Vector3): void {
    const snap = (v: number) => Math.round(v / this.step / 8) * this.step * 8;
    this.sun.target.position.set(snap(eye.x), snap(eye.y), snap(eye.z));
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 100);
  }
}
