import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const MODELS = [
  'barrel', 'barrier', 'block', 'buoy', 'bush', 'car', 'cliff', 'container', 'crate', 'drum', 'fir', 'generator', 'hydrant',
  'lifebuoy', 'lighthouse', 'milcrate', 'oak', 'rifle', 'rifle-far', 'rock1', 'rock3', 'shack', 'soldier', 'tyre', 'utility',
] as const;
const COLORS = ['sky', 'grass', 'plaster', 'plaster-blue', 'concrete', 'ruin', 'iron', 'soldier-0', 'soldier-1', 'soldier-2'] as const;
const NORMALS = ['water-n', 'plaster-n', 'plaster-blue-n', 'concrete-n', 'ruin-n', 'iron-n', 'soldier-n'] as const;
const STRIPS = ['ground', 'ground-n'] as const;
export type ModelName = (typeof MODELS)[number];
type TextureName = (typeof COLORS)[number] | (typeof NORMALS)[number];

const url = (path: string) => `${import.meta.env.BASE_URL}assets/${path}`;

export class Assets {
  private readonly models = new Map<ModelName, THREE.Group>();
  private readonly textures = new Map<TextureName, THREE.Texture>();
  private readonly strips = new Map<(typeof STRIPS)[number], THREE.DataArrayTexture>();
  clips: THREE.AnimationClip[] = [];

  static async load(anisotropy: number, onProgress: (ratio: number) => void): Promise<Assets> {
    const assets = new Assets();
    const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const images = new THREE.TextureLoader();
    const total = MODELS.length + COLORS.length + NORMALS.length + STRIPS.length;
    let done = 0;
    const step = <T>(value: T): T => { onProgress(++done / total); return value; };

    const model = async (name: ModelName) => {
      const file = step(await gltf.loadAsync(url(`models/${name}.glb`)));
      assets.models.set(name, file.scene);
      if (name === 'soldier') assets.clips = file.animations;
    };
    const texture = async (name: TextureName, color: boolean) => {
      const map = step(await images.loadAsync(url(`textures/${name}.webp`)));
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = anisotropy;
      if (color) map.colorSpace = THREE.SRGBColorSpace;
      if (name.startsWith('soldier')) map.flipY = false;
      assets.textures.set(name, map);
    };
    const strip = async (name: (typeof STRIPS)[number]) => {
      assets.strips.set(name, toLayers(step(await images.loadAsync(url(`textures/${name}.webp`))).image as HTMLImageElement, name === 'ground', anisotropy));
    };
    await Promise.all([
      ...MODELS.map(model), ...COLORS.map((n) => texture(n, true)), ...NORMALS.map((n) => texture(n, false)), ...STRIPS.map(strip),
    ]);
    return assets;
  }

  model(name: ModelName): THREE.Group { return this.models.get(name)!; }
  texture(name: TextureName): THREE.Texture { return this.textures.get(name)!; }
  layers(name: (typeof STRIPS)[number]): THREE.DataArrayTexture { return this.strips.get(name)!; }

  /** Maillages d'un modèle, positions ramenées à l'origine du modèle. */
  parts(name: ModelName): { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; name: string }[] {
    const root = this.model(name);
    root.updateMatrixWorld(true);
    const out: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; name: string }[] = [];
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      out.push({ geometry: plain(o.geometry).applyMatrix4(o.matrixWorld), material: o.material as THREE.MeshStandardMaterial, name: o.name });
    });
    return out;
  }
}

/** Les modèles sont livrés en entiers compacts : on repasse en décimaux pour pouvoir les déplacer. */
function plain(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const from = source.getAttribute(name);
    if (!from) continue;
    const data = new Float32Array(from.count * from.itemSize);
    for (let i = 0; i < from.count; i++) for (let k = 0; k < from.itemSize; k++) data[i * from.itemSize + k] = from.getComponent(i, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, from.itemSize));
  }
  if (source.index) geometry.setIndex(source.index.clone());
  return geometry;
}

/** Découpe une bande de tuiles carrées en couches, pour mélanger tous les sols avec une seule texture. */
function toLayers(image: HTMLImageElement, color: boolean, anisotropy: number): THREE.DataArrayTexture {
  const size = image.width;
  const count = image.height / size;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const texture = new THREE.DataArrayTexture(new Uint8Array(context.getImageData(0, 0, size, image.height).data.buffer), size, size, count);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export async function loadSound(context: BaseAudioContext, name: string): Promise<AudioBuffer> {
  const response = await fetch(url(`sounds/${name}.mp3`));
  if (!response.ok) throw new Error(`Son introuvable : ${name}`);
  return context.decodeAudioData(await response.arrayBuffer());
}
