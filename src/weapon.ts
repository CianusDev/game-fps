import * as THREE from 'three';
import type { Assets } from './assets';
import { SUN } from './world/sky';

interface State { aim: number; stride: number; amount: number; sprint: boolean; slide: boolean; air: boolean; water: number; sunlit: number }

/** Repère de l'arme : canon vers +z, origine à la poignée. */
const SCALE = 0.92;
const SIGHT = { y: 0.243, z: 0.335 };
const HIP = new THREE.Vector3(0.15, -0.225, -0.33);
const AIMED = new THREE.Vector3(0, -SIGHT.y * SCALE, -0.17);
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Fusil à eau vu à la première personne, dessiné dans sa propre scène pour ne jamais traverser les murs. */
export class Weapon {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  readonly muzzle = new THREE.Object3D();
  private readonly rig = new THREE.Group();
  private readonly level: THREE.Mesh;
  private readonly dot: THREE.Mesh;
  private readonly sun = new THREE.DirectionalLight(0xffdcb0, 4);
  private readonly offset = HIP.clone();
  private readonly tilt = new THREE.Vector3();
  private swayX = 0;
  private swayY = 0;
  private back = 0;
  private backSpeed = 0;
  private time = 0;

  constructor(assets: Assets) {
    this.camera.rotation.order = 'YXZ';
    const gun = new THREE.Group();
    gun.rotation.y = Math.PI;
    gun.scale.setScalar(SCALE);

    const skin = soldierMaterial(assets, 1);
    assets.model('soldier').traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.name.startsWith('arms')) return;
      const arms = o.clone();
      arms.material = skin;
      gun.add(arms);
    });
    const body = rifle(assets);
    gun.add(body);

    // Réservoir transparent sur le flanc : le niveau d'eau se lit directement sur l'arme.
    const glass = new THREE.MeshStandardMaterial({ color: 0xcfeaf2, transparent: true, opacity: 0.28, roughness: 0.06, metalness: 0, envMapIntensity: 2.2, depthWrite: false });
    const water = new THREE.MeshStandardMaterial({ color: 0x1fa3d8, emissive: 0x0b5f8c, emissiveIntensity: 0.9, roughness: 0.15 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2e31, roughness: 0.45, metalness: 0.8 });
    const tank = new THREE.Group();
    tank.position.set(0.058, 0.13, 0.3);
    const tube = (radius: number, length: number, material: THREE.Material, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 20), material);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.z = z;
      tank.add(mesh);
      return mesh;
    };
    this.level = tube(0.017, 0.2, water);
    tube(0.022, 0.215, glass);
    tube(0.025, 0.02, metal, -0.115);
    tube(0.025, 0.02, metal, 0.115);
    tube(0.025, 0.008, metal, 0);
    tube(0.009, 0.09, metal, 0.165);
    gun.add(tank);

    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.0017, 16), new THREE.MeshBasicMaterial({ color: 0x8fe6ff, toneMapped: false, transparent: true, depthTest: false }));
    this.dot.position.set(0, SIGHT.y, SIGHT.z);
    this.dot.rotation.y = Math.PI;
    gun.add(this.dot);
    this.muzzle.position.set(0, 0.07, 0.78);
    gun.add(this.muzzle);

    this.rig.add(gun);
    this.camera.add(this.rig);
    this.scene.add(this.camera, this.sun, this.sun.target);
  }

  setEnvironment(scene: THREE.Scene): void {
    this.scene.environment = scene.environment;
    this.scene.environmentIntensity = scene.environmentIntensity * 0.85;
  }

  sway(x: number, y: number): void {
    this.swayX = THREE.MathUtils.clamp(this.swayX + x * 0.35, -0.09, 0.09);
    this.swayY = THREE.MathUtils.clamp(this.swayY + y * 0.35, -0.07, 0.07);
  }

  recoil(strength: number): void { this.backSpeed += 0.62 * strength; }

  update(dt: number, view: THREE.PerspectiveCamera, s: State): void {
    this.time += dt;
    const hip = 1 - s.aim;
    this.swayX *= Math.exp(-9 * dt);
    this.swayY *= Math.exp(-9 * dt);
    // Ressort amorti : l'arme recule d'un coup sec puis revient.
    this.backSpeed += (-this.back * 420 - this.backSpeed * 26) * dt;
    this.back += this.backSpeed * dt;

    const goal = HIP.clone().lerp(AIMED, s.aim);
    const turn = new THREE.Vector3(0, 0.035 * hip, 0);
    if (s.sprint) { goal.add(new THREE.Vector3(-0.03, -0.045, 0.03)); turn.set(-0.28, 0.62, 0.22); }
    if (s.slide) { goal.add(new THREE.Vector3(-0.02, 0.02, 0)); turn.set(0.02, 0.1, 0.42); }
    if (s.air) goal.y -= 0.018 * hip;
    this.offset.lerp(goal, ease(s.aim > 0.02 && !s.sprint ? 30 : 11, dt));
    this.tilt.lerp(turn, ease(11, dt));

    const breathe = Math.sin(this.time * 1.5) * 0.0022 * (hip + 0.08);
    const bob = s.amount * (s.sprint ? 0.03 : 0.013) * (hip + 0.05);
    this.rig.position.set(
      this.offset.x + Math.cos(s.stride) * bob - this.swayX * 0.12 * hip,
      this.offset.y - Math.abs(Math.sin(s.stride)) * bob + breathe + this.swayY * 0.1 * hip,
      this.offset.z + this.back,
    );
    this.rig.rotation.set(this.tilt.x + this.back * 1.1 * hip + this.swayY * 0.5 * hip, this.tilt.y + this.swayX * 0.7 * hip, this.tilt.z + this.swayX * 0.5 * hip);

    const level = Math.max(0.001, s.water / 100);
    this.level.scale.y = level;
    this.level.position.z = -(1 - level) * 0.1;
    this.level.visible = s.water > 1;
    (this.dot.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.smoothstep(s.aim, 0.6, 0.95);

    this.camera.position.copy(view.position);
    this.camera.rotation.copy(view.rotation);
    this.camera.fov = 58 - 14 * s.aim;
    this.camera.aspect = view.aspect;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.sun.target.position.copy(view.position);
    this.sun.position.copy(view.position).add(SUN);
    this.sun.intensity = 0.25 + 3.9 * s.sunlit;
  }
}

/** Fusil prêt à être tenu, canon vers +z. */
export function rifle(assets: Assets, model: 'rifle' | 'rifle-far' = 'rifle'): THREE.Group {
  const holder = new THREE.Group();
  for (const part of assets.parts(model)) {
    const material = part.material.clone();
    material.color.setRGB(0.36, 0.385, 0.41);
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.castShadow = true;
    holder.add(mesh);
  }
  holder.rotation.y = Math.PI / 2;
  return holder;
}

export function soldierMaterial(assets: Assets, skin: 0 | 1 | 2): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: assets.texture(`soldier-${skin}`), normalMap: assets.texture('soldier-n'), roughness: 0.68, metalness: 0.12 });
}
