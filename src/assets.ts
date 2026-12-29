import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const CHARACTERS = ['engineer', 'knight', 'mage', 'ranger', 'rogue'] as const;

const MODELS = [
  ...CHARACTERS.map((name) => `characters/${name}`),
  'characters/clips-general', 'characters/clips-movement',
  'nature/tree-palm', 'nature/tree-palm-tall', 'nature/tree-palm-bend', 'nature/tree-palm-detailed-tall', 'nature/canoe',
  'nature/rock-large-a', 'nature/rock-large-c', 'nature/rock-small-c', 'nature/plant-bush-large', 'nature/flower-yellow-a',
  'nature/flower-red-a', 'nature/grass-large',
  'town/building-type-a', 'town/building-type-c', 'town/tent', 'town/tent-closed',
  'props/box-large', 'props/barrel-large', 'props/building-well',
  'starter-kit/blaster',
];

const url = (path: string) => `${import.meta.env.BASE_URL}assets/${path}`;

export class Assets {
  private readonly scenes = new Map<string, THREE.Group>();
  private readonly clips = new Map<string, THREE.AnimationClip>();

  static async load(onProgress: (ratio: number) => void): Promise<Assets> {
    const assets = new Assets();
    const loader = new GLTFLoader();
    let done = 0;
    await Promise.all(MODELS.map(async (name) => {
      const gltf = await loader.loadAsync(url(`${name}.glb`));
      assets.scenes.set(name, gltf.scene);
      for (const clip of gltf.animations) assets.clips.set(clip.name, clip);
      onProgress(++done / MODELS.length);
    }));
    return assets;
  }

  /** Copie d'un modèle, prête à être placée dans la scène. */
  model(name: string, shadows: boolean): THREE.Group {
    const source = this.scenes.get(name);
    if (!source) throw new Error(`Modèle inconnu : ${name}`);
    const copy = cloneSkinned(source) as THREE.Group;
    copy.traverse((o) => { o.castShadow = shadows; o.receiveShadow = shadows; });
    return copy;
  }

  clip(name: string): THREE.AnimationClip {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`Animation inconnue : ${name}`);
    return clip;
  }
}

export async function loadSound(context: BaseAudioContext, name: string): Promise<AudioBuffer> {
  const response = await fetch(url(`sounds/${name}.mp3`));
  if (!response.ok) throw new Error(`Son introuvable : ${name}`);
  return context.decodeAudioData(await response.arrayBuffer());
}
