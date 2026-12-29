import * as THREE from 'three';
import type { Assets, ModelName } from '../assets';
import { box, type Colliders } from '../physics';
import type { Quality } from '../quality';
import { cellRandom, forestDensity, noise, ZONES, type Terrain } from '../terrain';

const MAX_NEAR = 160;
interface Plant { x: number; z: number; matrix: THREE.Matrix4 }
interface Species { plants: Plant[]; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh; range: number }

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3();
const size = new THREE.Vector3();

/** Arbres, buissons et herbe. Modèle détaillé près du joueur, simple image croisée au loin. */
export class Vegetation {
  private readonly species: Species[] = [];
  private readonly grass: THREE.InstancedMesh;
  private readonly time = { value: 0 };
  private readonly eye = { value: new THREE.Vector3() };
  private readonly lastTrees = new THREE.Vector3(1e6, 0, 0);
  private readonly lastGrass = new THREE.Vector3(1e6, 0, 0);
  private readonly spacing: number;

  constructor(scene: THREE.Scene, private readonly terrain: Terrain, assets: Assets, colliders: Colliders, private readonly quality: Quality) {
    const kinds: { model: ModelName; range: number; trunk: number }[] = [
      { model: 'fir', range: quality.treeRange, trunk: 0.5 },
      { model: 'oak', range: quality.treeRange, trunk: 0.9 },
      { model: 'bush', range: quality.treeRange * 0.7, trunk: 0 },
    ];
    const plants = this.sow(colliders, kinds.map((k) => k.trunk));
    kinds.forEach((kind, i) => {
      const list = plants[i]!;
      const make = (part: ReturnType<Assets['parts']>[number], count: number) => {
        const leafy = !part.name.endsWith('trunk');
        const mesh = new THREE.InstancedMesh(part.geometry, leafy ? this.foliage(part.material, kind.model !== 'bush') : part.material, count);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
        return mesh;
      };
      const parts = assets.parts(kind.model);
      const near = parts.filter((p) => !p.name.endsWith('far')).map((p) => make(p, MAX_NEAR));
      near.forEach((m) => { m.castShadow = true; });
      const far = make(parts.find((p) => p.name.endsWith('far'))!, list.length);
      far.receiveShadow = false;
      this.species.push({ plants: list, near, far, range: kind.range });
    });

    this.spacing = (quality.grassRange * 2) / Math.sqrt(quality.grass);
    this.grass = new THREE.InstancedMesh(tuftGeometry(), this.grassMaterial(assets.texture('grass')), Math.ceil(Math.sqrt(quality.grass) + 1) ** 2);
    this.grass.receiveShadow = true;
    this.grass.frustumCulled = false;
    scene.add(this.grass);
  }

  /** Sème toute l'île à partir de la carte : même résultat à chaque partie. */
  private sow(colliders: Colliders, trunks: number[]): Plant[][] {
    const out: Plant[][] = [[], [], []];
    const step = 6;
    for (let j = -40; j < 40; j++) {
      for (let i = -40; i < 40; i++) {
        const x = (i + cellRandom(i, j)) * step;
        const z = (j + cellRandom(i, j, 1)) * step;
        const h = this.terrain.height(x, z);
        if (h < 3.2 || this.terrain.road(x, z) < 5.5 || this.terrain.padDistance(x, z) < 4 || this.terrain.slope(x, z) > 0.75) continue;
        const wood = forestDensity(x, z);
        const roll = cellRandom(i, j, 2);
        const chance = wood > 0.5 ? 0.72 : wood > 0.42 ? 0.3 : 0.09;
        const kind = roll < chance ? (noise(x / 40 + 5, z / 40) + (h - 12) * 0.02 > 0.52 ? 0 : 1) : roll > 0.86 ? 2 : -1;
        if (kind < 0 || (kind === 1 && cellRandom(i, j, 5) < 0.35)) continue;
        // Le belvédère garde la vue dégagée.
        const lookout = ZONES[4]!;
        if (kind < 2 && Math.hypot(x - lookout.x, z - lookout.z) < 17) continue;
        const scale = (0.75 + cellRandom(i, j, 3) * 0.6) * (kind === 2 ? 0.95 : 1);
        quaternion.setFromAxisAngle(up, cellRandom(i, j, 4) * Math.PI * 2);
        const plant = { x, z, matrix: new THREE.Matrix4().compose(at.set(x, h - 0.12, z), quaternion, size.setScalar(scale)) };
        out[kind]!.push(plant);
        const trunk = trunks[kind]! * scale;
        if (trunk) colliders.add(box(x, h - 0.5, z, trunk, 3.5, trunk));
      }
    }
    return out;
  }

  update(time: number, eye: THREE.Vector3): void {
    this.time.value = time;
    this.eye.value.copy(eye);
    if (Math.hypot(eye.x - this.lastTrees.x, eye.z - this.lastTrees.z) > 3) {
      this.lastTrees.copy(eye);
      this.placeTrees(eye);
    }
    if (Math.hypot(eye.x - this.lastGrass.x, eye.z - this.lastGrass.z) > this.spacing * 3) {
      this.lastGrass.copy(eye);
      this.placeGrass(eye);
    }
  }

  private placeTrees(eye: THREE.Vector3): void {
    for (const s of this.species) {
      let near = 0;
      let far = 0;
      for (const p of s.plants) {
        if (near < MAX_NEAR && Math.hypot(p.x - eye.x, p.z - eye.z) < s.range) {
          for (const mesh of s.near) mesh.setMatrixAt(near, p.matrix);
          near++;
        } else s.far.setMatrixAt(far++, p.matrix);
      }
      for (const mesh of s.near) { mesh.count = near; mesh.instanceMatrix.needsUpdate = true; }
      s.far.count = far;
      s.far.instanceMatrix.needsUpdate = true;
    }
  }

  private placeGrass(eye: THREE.Vector3): void {
    const { spacing, terrain } = this;
    const range = this.quality.grassRange;
    const ci = Math.round(eye.x / spacing);
    const cj = Math.round(eye.z / spacing);
    const n = Math.floor(range / spacing);
    const max = this.grass.instanceMatrix.count;
    let count = 0;
    for (let j = cj - n; j <= cj + n && count < max; j++) {
      for (let i = ci - n; i <= ci + n && count < max; i++) {
        const x = (i + cellRandom(i, j, 6)) * spacing;
        const z = (j + cellRandom(i, j, 7)) * spacing;
        if (Math.hypot(x - eye.x, z - eye.z) > range) continue;
        const h = terrain.height(x, z);
        const lush = noise(x / 9, z / 9);
        if (h < 3 || lush < 0.22 || terrain.road(x, z) < 3.6 + lush * 1.5 || terrain.padDistance(x, z) < 1 + lush * 5 || terrain.slope(x, z) > 0.7) continue;
        const scale = 0.32 + lush * 0.45 + cellRandom(i, j, 8) * 0.25;
        quaternion.setFromAxisAngle(up, cellRandom(i, j, 9) * Math.PI);
        matrix.compose(at.set(x, h - 0.03, z), quaternion, size.set(scale * 1.3, scale, scale * 1.3));
        this.grass.setMatrixAt(count++, matrix);
      }
    }
    this.grass.count = count;
    this.grass.instanceMatrix.needsUpdate = true;
  }

  private foliage(source: THREE.MeshStandardMaterial, sway: boolean): THREE.MeshStandardMaterial {
    const material = source.clone();
    material.color.setRGB(0.82, 0.95, 0.66);
    material.envMapIntensity = 0.8;
    this.wind(material, sway ? 'smoothstep(1.5, 8.0, position.y) * 0.16' : 'position.y * 0.05');
    return material;
  }

  private grassMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.9, color: 0xffffff, envMapIntensity: 1.2 });
    this.wind(material, 'position.y * 0.22', this.quality.grassRange);
    return material;
  }

  /** Balancement au vent, et normales tournées vers le ciel des deux côtés de chaque feuille. */
  private wind(material: THREE.MeshStandardMaterial, amount: string, fade = 0): void {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.uniforms.eye = this.eye;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float time; uniform vec3 eye;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 root = instanceMatrix[3].xyz;
          float gust = sin(time * 1.4 + root.x * 0.21 + root.z * 0.17) + 0.5 * sin(time * 3.1 + root.x * 0.7 + position.y);
          transformed.xz += vec2(0.8, 0.6) * gust * (${amount});
          ${fade ? `transformed *= smoothstep(${fade.toFixed(1)}, ${(fade * 0.62).toFixed(1)}, distance(root.xz, eye.xz));` : ''}`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
    };
    material.customProgramCacheKey = () => `vent:${amount}:${fade}`;
  }
}

/** Trois plans croisés, avec deux variantes de touffe dans la texture. */
function tuftGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < 3; k++) {
    const angle = (k * Math.PI) / 3;
    const c = Math.cos(angle) * 0.5;
    const s = Math.sin(angle) * 0.5;
    const tile = k % 2;
    const b = position.length / 3;
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
      position.push(x * c, y, x * s);
      normal.push(0, 1, 0);
      uv.push((tile + (x + 1) / 2) / 2, y);
    }
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}
