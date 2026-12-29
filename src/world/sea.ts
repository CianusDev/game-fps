import * as THREE from 'three';
import type { Assets } from '../assets';
import { GRID, MAP_SIZE, type Terrain } from '../terrain';

/** Mer : la profondeur lue sur le relief donne le turquoise du bord, l'écume et la transparence. */
export class Sea {
  private readonly time = { value: 0 };

  constructor(scene: THREE.Scene, terrain: Terrain, assets: Assets) {
    const depth = new Uint8Array(GRID * GRID);
    terrain.heights.forEach((h, i) => { depth[i] = Math.min(255, Math.max(0, (-h / 7) * 200 + 40)); });
    const depthMap = new THREE.DataTexture(depth, GRID, GRID, THREE.RedFormat);
    depthMap.magFilter = depthMap.minFilter = THREE.LinearFilter;
    depthMap.unpackAlignment = 1;
    depthMap.needsUpdate = true;

    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0, transparent: true, envMapIntensity: 1.15 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.uniforms.depthMap = { value: depthMap };
      shader.uniforms.waves = { value: assets.texture('water-n') };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vAt; uniform float time; uniform sampler2D depthMap; uniform sampler2D waves; vec3 swell;`)
        .replace('#include <map_fragment>', `
          vec2 spot = vAt.xz / ${MAP_SIZE.toFixed(1)} + 0.5;
          float inside = step(0.0, min(min(spot.x, spot.y), min(1.0 - spot.x, 1.0 - spot.y)));
          float depth = mix(7.0, (texture2D(depthMap, spot).r * 255.0 - 40.0) / 200.0 * 7.0, inside);
          vec3 a = texture2D(waves, vAt.xz * 0.055 + time * vec2(0.012, 0.008)).xyz * 2.0 - 1.0;
          vec3 b = texture2D(waves, vAt.xz * 0.021 - time * vec2(0.006, 0.009)).xyz * 2.0 - 1.0;
          vec3 c = texture2D(waves, vAt.xz * 0.19 + time * vec2(-0.02, 0.025)).xyz * 2.0 - 1.0;
          swell = a + b + c * 0.6;
          float far = smoothstep(20.0, 400.0, distance(cameraPosition, vAt));
          vec3 deep = mix(vec3(0.010, 0.060, 0.085), vec3(0.02, 0.09, 0.12), far);
          vec3 shallow = vec3(0.10, 0.36, 0.36);
          float clear = exp(-max(depth, 0.0) * 0.55);
          diffuseColor.rgb = mix(deep, shallow, clear);
          float lap = 0.32 + 0.22 * sin(time * 0.7 + vAt.x * 0.05 + vAt.z * 0.04);
          float foam = smoothstep(0.35, 0.0, abs(depth - lap) + swell.x * 0.35) + smoothstep(0.22, 0.0, depth);
          foam = clamp(foam * (0.55 + swell.y), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85), foam);
          diffuseColor.a = clamp(max(1.0 - exp(-max(depth, 0.0) * 1.5), foam), 0.0, 0.97);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.1, 0.3, far), 0.9, foam);')
        .replace('#include <normal_fragment_maps>', `
          float calm = mix(0.34, 0.12, far);
          normal = normalize((viewMatrix * vec4(normalize(vec3(swell.x * calm, 1.0, -swell.y * calm)), 0.0)).xyz);`);
    };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = false;
    scene.add(mesh);
  }

  update(time: number): void { this.time.value = time; }
}
