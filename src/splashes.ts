import * as THREE from 'three';

const MAX_SPLASHES = 72;
const MAX_STAINS = 80;
const STAIN_LIFE = 14;
/** Deux impacts plus proches que cela agrandissent la même flaque au lieu d'en créer une autre. */
const MERGE = 0.42;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FLAT_UP = new THREE.Vector3(0, 0, 1);

interface Splash { at: THREE.Vector3; drift: THREE.Vector3; age: number; time: number; size: number; crown: boolean; frame: number; spin: number }
interface Stain { at: THREE.Vector3; facing: THREE.Vector3; turn: THREE.Quaternion; life: number; size: number; shown: number }

const matrix = new THREE.Matrix4();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const scale = new THREE.Vector3();

/**
 * Éclaboussures et traces mouillées. Une gerbe est une image de filets d'eau qui s'ouvre,
 * se déchire en gouttelettes puis retombe : rien ne reste en suspension.
 */
export class Splashes {
  private readonly splashes: Splash[] = Array.from({ length: MAX_SPLASHES }, () => ({ at: new THREE.Vector3(), drift: new THREE.Vector3(), age: 1, time: 1, size: 1, crown: false, frame: 0, spin: 0 }));
  private readonly stains: Stain[] = Array.from({ length: MAX_STAINS }, () => ({ at: new THREE.Vector3(), facing: new THREE.Vector3(), turn: new THREE.Quaternion(), life: 0, size: 0, shown: 0 }));
  private next = 0;
  private nextStain = 0;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly puddles: THREE.InstancedMesh;
  private readonly runs: THREE.InstancedMesh;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLASHES * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLASHES * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('place', this.place);
    geometry.setAttribute('look', this.look);
    geometry.instanceCount = MAX_SPLASHES;
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { sheet: { value: sheetTexture() } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 place; // position, taille
        attribute vec4 look;  // âge, case de l'image, rotation, gerbe au sol
        varying vec2 vUv; varying float vAge;
        void main() {
          vAge = look.x;
          vec2 p = position.xy;
          float c = cos(look.z), s = sin(look.z);
          vec4 view;
          if (look.w > 0.5) {
            // Gerbe posée au sol : elle reste droite et son pied ne bouge pas.
            view = viewMatrix * vec4(place.xyz + vec3(0.0, (p.y + 0.46) * place.w, 0.0), 1.0);
            view.x += p.x * place.w * (look.z > 3.14 ? -1.0 : 1.0);
          } else {
            view = viewMatrix * vec4(place.xyz, 1.0);
            view.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y) * place.w;
          }
          view.z += 0.12;
          vUv = (p + 0.5 + vec2(mod(look.y, 2.0), floor(look.y * 0.5))) * 0.5;
          gl_Position = place.w > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D sheet;
        varying vec2 vUv; varying float vAge;
        void main() {
          float water = texture2D(sheet, vUv).a;
          float torn = vAge * 0.86;
          float a = smoothstep(torn, torn + 0.34, water) * (1.0 - smoothstep(0.7, 1.0, vAge)) * 0.86;
          if (a < 0.01) discard;
          // Bords plus denses, cœur translucide : c'est ce qui fait lire de l'eau et pas de la fumée.
          gl_FragColor = vec4(mix(vec3(0.42, 0.55, 0.62), vec3(0.98, 1.05, 1.08), smoothstep(0.15, 0.95, water)), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    scene.add(mesh);

    const wet = (map: THREE.Texture) => {
      const material = new THREE.MeshStandardMaterial({ color: 0x20282b, map, roughness: 0.06, envMapIntensity: 1.5, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
      const stains = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, MAX_STAINS);
      stains.frustumCulled = false;
      stains.receiveShadow = true;
      stains.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(stains);
      return stains;
    };
    this.puddles = wet(puddleTexture(false));
    this.runs = wet(puddleTexture(true));
  }

  /** Gerbe à l'endroit touché. `facing` est la direction de la surface. */
  burst(at: THREE.Vector3, facing: THREE.Vector3, size: number): void {
    const ground = facing.y > 0.7;
    const add = (crown: boolean, scaleBy: number, time: number) => {
      const s = this.splashes[this.next++ % MAX_SPLASHES]!;
      s.at.copy(at).addScaledVector(facing, crown ? 0.01 : 0.06);
      s.drift.copy(facing).multiplyScalar(crown ? 0 : 0.9);
      s.age = 0;
      s.time = time * (0.85 + Math.random() * 0.3);
      s.size = size * scaleBy * (0.85 + Math.random() * 0.35);
      s.crown = crown;
      s.frame = (crown ? 2 : 0) + (Math.random() < 0.5 ? 0 : 1);
      s.spin = Math.random() * Math.PI * 2;
    };
    if (ground) add(true, 1, 0.42);
    else add(false, 1, 0.36);
    add(false, 0.55, 0.24);
  }

  /** Mouille la surface. Des impacts répétés forment une seule grande trace. */
  wet(at: THREE.Vector3, facing: THREE.Vector3): void {
    for (const s of this.stains) {
      if (s.life <= 0 || s.facing.dot(facing) < 0.9 || s.at.distanceToSquared(at) > MERGE * MERGE) continue;
      s.life = STAIN_LIFE;
      s.size = Math.min(1.7, s.size + 0.09);
      return;
    }
    const s = this.stains[this.nextStain++ % MAX_STAINS]!;
    s.at.copy(at).addScaledVector(facing, 0.012);
    s.facing.copy(facing);
    s.life = STAIN_LIFE;
    s.size = 0.5 + Math.random() * 0.25;
    s.shown = 0.12;
    // Sur un mur, le haut de l'image reste en haut pour que l'eau coule vers le bas.
    up.copy(Math.abs(facing.y) > 0.7 ? FLAT_UP : WORLD_UP);
    if (Math.abs(facing.y) > 0.7) up.applyAxisAngle(WORLD_UP, Math.random() * 6.28);
    right.crossVectors(up, facing).normalize();
    up.crossVectors(facing, right);
    s.turn.setFromRotationMatrix(matrix.makeBasis(right, up, facing));
  }

  update(dt: number): void {
    this.splashes.forEach((s, i) => {
      if (s.age < 1) {
        s.age = Math.min(1, s.age + dt / s.time);
        s.at.addScaledVector(s.drift, dt);
        if (!s.crown) s.drift.y -= 5 * dt;
      }
      // Ouverture très rapide puis ralentie, comme une vraie gerbe.
      const open = 0.3 + 0.7 * (1 - (1 - s.age) ** 3);
      this.place.setXYZW(i, s.at.x, s.at.y, s.at.z, s.age < 1 ? s.size * open : 0);
      this.look.setXYZW(i, s.age, s.frame, s.spin, s.crown ? 1 : 0);
    });
    this.place.needsUpdate = this.look.needsUpdate = true;
    this.stains.forEach((s, i) => {
      s.life = Math.max(0, s.life - dt);
      s.shown += (s.size - s.shown) * (1 - Math.exp(-7 * dt));
      const size = s.shown * Math.min(1, s.life / 4);
      const flat = Math.abs(s.facing.y) > 0.7;
      this.puddles.setMatrixAt(i, flat ? matrix.compose(s.at, s.turn, scale.set(size, size, 1)) : matrix.makeScale(0, 0, 0));
      this.runs.setMatrixAt(i, flat ? matrix.makeScale(0, 0, 0) : matrix.compose(s.at, s.turn, scale.set(size, size * 1.5, 1)));
    });
    this.puddles.instanceMatrix.needsUpdate = this.runs.instanceMatrix.needsUpdate = true;
  }
}

/** Hasard répétable, pour que les images soient les mêmes à chaque partie. */
function dice(seed: number): () => number {
  let s = seed;
  return () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; };
}

function paint(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  return new THREE.CanvasTexture(canvas);
}

/** Quatre images : deux gerbes de face, deux gerbes qui montent du sol. L'opacité code l'ordre de disparition. */
function sheetTexture(): THREE.Texture {
  const size = 256;
  const texture = paint(size * 2, size * 2, (c) => {
    const random = dice(7);
    c.lineCap = 'round';
    const filament = (x: number, y: number, angle: number, length: number, width: number, fall: number) => {
      const steps = 14;
      let px = x;
      let py = y;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const wobble = Math.sin(t * 9 + angle * 7) * width * 0.35;
        const nx = x + Math.cos(angle) * length * t - Math.sin(angle) * wobble;
        const ny = y + Math.sin(angle) * length * t + Math.cos(angle) * wobble + fall * t * t;
        c.strokeStyle = `rgba(255,255,255,${0.16 + 0.8 * t})`;
        c.lineWidth = Math.max(0.8, width * (1 - t * 0.75));
        if (t < 0.6 || random() < 0.72) { c.beginPath(); c.moveTo(px, py); c.lineTo(nx, ny); c.stroke(); }
        px = nx;
        py = ny;
      }
      c.fillStyle = 'rgba(255,255,255,1)';
      c.beginPath();
      c.arc(px, py, width * (0.35 + random() * 0.4), 0, 7);
      c.fill();
    };
    for (let frame = 0; frame < 4; frame++) {
      const crown = frame > 1;
      c.save();
      // Le canevas a l'axe vertical inversé par rapport à la texture.
      c.translate((frame % 2) * size, (1 - Math.floor(frame / 2)) * size);
      c.beginPath();
      c.rect(2, 2, size - 4, size - 4);
      c.clip();
      const cx = size / 2;
      const cy = crown ? size * 0.96 : size / 2;
      const sheet = c.createRadialGradient(cx, cy, 0, cx, cy, size * (crown ? 0.3 : 0.26));
      sheet.addColorStop(0, 'rgba(255,255,255,0.5)');
      sheet.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = sheet;
      c.fillRect(0, 0, size, size);
      for (let i = 0; i < (crown ? 34 : 30); i++) {
        if (crown) {
          const lean = (random() - 0.5) * 2;
          filament(cx + lean * 16, cy, -Math.PI / 2 + lean * 0.95, size * (0.35 + random() * 0.5) * (1 - Math.abs(lean) * 0.25), 2 + random() * 5, 30 * random());
        } else filament(cx, cy, random() * Math.PI * 2, size * (0.16 + random() ** 1.6 * 0.3), 2 + random() * 6.5, 10 + random() * 34);
      }
      for (let i = 0; i < 64; i++) {
        const a = crown ? -Math.PI * (0.12 + random() * 0.76) : random() * Math.PI * 2;
        const d = size * (crown ? 0.25 + random() * 0.6 : 0.15 + random() * 0.32);
        c.fillStyle = `rgba(255,255,255,${0.7 + random() * 0.3})`;
        c.beginPath();
        c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.8 + random() ** 2 * 4.6, 0, 7);
        c.fill();
      }
      c.restore();
    }
  });
  texture.generateMipmaps = true;
  return texture;
}

/** Trace d'eau aux bords doux et irréguliers, avec des coulures quand elle est sur un mur. */
function puddleTexture(runs: boolean): THREE.Texture {
  return paint(256, 256, (c) => {
    const random = dice(runs ? 23 : 41);
    const blob = (x: number, y: number, r: number, alpha: number) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${alpha})`);
      g.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.75})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const cy = runs ? 74 : 128;
    const spread = runs ? 42 : 66;
    for (let i = 0; i < 26; i++) {
      const a = random() * Math.PI * 2;
      const d = Math.sqrt(random()) * spread;
      blob(128 + Math.cos(a) * d, cy + Math.sin(a) * d * 0.85, 22 + random() * 24, 0.34);
    }
    for (let i = 0; i < 20; i++) {
      const a = random() * Math.PI * 2;
      const d = spread + 14 + random() * 32;
      blob(128 + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7, 2 + random() * 5, 0.8);
    }
    if (!runs) return;
    for (let i = 0; i < 9; i++) {
      let x = 78 + random() * 100;
      const end = 130 + random() * 110;
      const width = 3 + random() * 5;
      for (let y = cy; y < end; y += 3) {
        x += (random() - 0.5) * 1.1;
        blob(x, y, width * (1 - 0.35 * (y - cy) / (end - cy)) + 2, 0.42);
      }
      blob(x, end, width + 2, 0.6);
    }
  });
}
