import * as THREE from 'three';
import type { Assets } from '../assets';
import { CELL, GRID, LAYER_COUNT, MAP_SIZE, SEA_FLOOR, type Terrain } from '../terrain';

const CHUNKS = 8;
const CHUNK_CELLS = (GRID - 1) / CHUNKS;
const FAR = 110;

/** Sol découpé en morceaux de 64 m : détaillé près du joueur, simplifié au loin. */
export class Ground {
  private readonly chunks: { near: THREE.Mesh; far: THREE.Mesh; x: number; z: number }[] = [];

  constructor(scene: THREE.Scene, terrain: Terrain, assets: Assets) {
    const material = groundMaterial(assets);
    const size = CHUNK_CELLS * CELL;
    for (let cj = 0; cj < CHUNKS; cj++) {
      for (let ci = 0; ci < CHUNKS; ci++) {
        const make = (stride: number) => {
          const geometry = chunkGeometry(terrain, ci * CHUNK_CELLS, cj * CHUNK_CELLS, stride);
          if (!geometry) return null;
          const mesh = new THREE.Mesh(geometry, material);
          mesh.receiveShadow = true;
          mesh.matrixAutoUpdate = false;
          scene.add(mesh);
          return mesh;
        };
        const near = make(1);
        const far = make(4);
        if (near && far) this.chunks.push({ near, far, x: (ci + 0.5) * size - MAP_SIZE / 2, z: (cj + 0.5) * size - MAP_SIZE / 2 });
      }
    }
  }

  update(eye: THREE.Vector3): void {
    for (const c of this.chunks) {
      const close = Math.hypot(c.x - eye.x, c.z - eye.z) < FAR;
      c.near.visible = close;
      c.far.visible = !close;
    }
  }
}

function chunkGeometry(terrain: Terrain, i0: number, j0: number, stride: number): THREE.BufferGeometry | null {
  const n = CHUNK_CELLS / stride;
  const row = n + 3;
  const position = new Float32Array(row * row * 3);
  const normal = new Float32Array(row * row * 3);
  const first = new Float32Array(row * row * 4);
  const second = new Float32Array(row * row * 3);
  const weights: number[] = [];
  let top = SEA_FLOOR;
  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) {
      // La première et la dernière rangée forment une jupe qui cache les jointures.
      const skirt = i === 0 || j === 0 || i === row - 1 || j === row - 1;
      const gi = i0 + Math.min(n, Math.max(0, i - 1)) * stride;
      const gj = j0 + Math.min(n, Math.max(0, j - 1)) * stride;
      const x = gi * CELL - MAP_SIZE / 2;
      const z = gj * CELL - MAP_SIZE / 2;
      const h = terrain.heights[gj * GRID + gi]!;
      top = Math.max(top, h);
      const v = j * row + i;
      position.set([x, h - (skirt ? 1.5 : 0), z], v * 3);
      const nx = terrain.height(x - CELL, z) - terrain.height(x + CELL, z);
      const nz = terrain.height(x, z - CELL) - terrain.height(x, z + CELL);
      const length = Math.hypot(nx, 2 * CELL, nz);
      normal.set([nx / length, (2 * CELL) / length, nz / length], v * 3);
      terrain.layers(x, z, weights);
      first.set(weights.slice(0, 4), v * 4);
      second.set(weights.slice(4, LAYER_COUNT), v * 3);
    }
  }
  if (top < SEA_FLOOR + 1) return null;
  const index: number[] = [];
  for (let j = 0; j < row - 1; j++) {
    for (let i = 0; i < row - 1; i++) {
      const a = j * row + i;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('mixA', new THREE.BufferAttribute(first, 4));
  geometry.setAttribute('mixB', new THREE.BufferAttribute(second, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

function groundMaterial(assets: Assets): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tiles = { value: assets.layers('ground') };
    shader.uniforms.bumps = { value: assets.layers('ground-n') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 mixA; attribute vec3 mixB; varying vec4 vMixA; varying vec3 vMixB; varying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMixA = mixA; vMixB = mixB; vAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray tiles; uniform sampler2DArray bumps;
        varying vec4 vMixA; varying vec3 vMixB; varying vec3 vAt;
        vec3 groundBump; float groundWet;
        void layer(float id, float weight, float scale, vec2 dx, vec2 dy, inout vec3 color, inout vec3 bump, inout float total) {
          if (weight < 0.03) return;
          vec3 at = vec3(vAt.xz * scale, id);
          vec3 c = textureGrad(tiles, at, dx * scale, dy * scale).rgb;
          // Le relief de la matière décide laquelle ressort au bord : pas de fondu flou.
          float w = weight * weight * (0.25 + dot(c, vec3(0.8)));
          color += c * w; total += w;
          bump += (textureGrad(bumps, at, dx * scale, dy * scale).xyz * 2.0 - 1.0) * w;
        }`)
      .replace('#include <map_fragment>', `
        vec2 gx = dFdx(vAt.xz), gy = dFdy(vAt.xz);
        vec3 mixed = vec3(0.0); groundBump = vec3(0.0); float total = 0.0001;
        layer(0.0, vMixA.x, 0.30, gx, gy, mixed, groundBump, total);
        layer(1.0, vMixA.y, 0.30, gx, gy, mixed, groundBump, total);
        layer(2.0, vMixA.z, 0.34, gx, gy, mixed, groundBump, total);
        layer(3.0, vMixA.w, 0.16, gx, gy, mixed, groundBump, total);
        layer(4.0, vMixB.x, 0.30, gx, gy, mixed, groundBump, total);
        layer(5.0, vMixB.y, 0.22, gx, gy, mixed, groundBump, total);
        layer(6.0, vMixB.z, 0.30, gx, gy, mixed, groundBump, total);
        mixed /= total; groundBump /= total;
        // Grandes variations de teinte, pour casser la répétition vue de loin.
        float broad = textureGrad(tiles, vec3(vAt.xz * 0.021, 3.0), gx * 0.021, gy * 0.021).g;
        mixed *= 0.72 + broad * 1.1;
        groundWet = 1.0 - smoothstep(0.15, 0.9, vAt.y);
        mixed *= 1.0 - groundWet * 0.45;
        mixed *= mix(vec3(1.0), vec3(1.9, 1.95, 2.0), vMixB.y);
        diffuseColor.rgb = mixed;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.35, groundWet);')
      .replace('#include <normal_fragment_maps>', `
        vec3 worldBump = normalize(vec3(groundBump.x, max(groundBump.z, 0.2), -groundBump.y));
        vec3 up = inverseTransformDirection(normal, viewMatrix);
        normal = normalize((viewMatrix * vec4(normalize(vec3(up.x + worldBump.x * 0.9, up.y * worldBump.y, up.z + worldBump.z * 0.9)), 0.0)).xyz);`);
  };
  return material;
}
