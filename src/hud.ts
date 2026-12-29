import type { Colliders } from './physics';
import { MAP_SIZE, ZONES, type Terrain } from './terrain';
import type { Refill } from './world/places';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Teintes de la carte, dans l'ordre des matières du sol. */
const MAP_COLORS = [[92, 108, 66], [62, 80, 50], [190, 174, 138], [120, 116, 108], [138, 118, 90], [122, 126, 130], [58, 60, 64]];
const VIEW = 85;
const PIXELS = 256;

/** Tout ce qui s'affiche par-dessus le jeu. */
export class Hud {
  private readonly map = byId<HTMLCanvasElement>('map-canvas').getContext('2d')!;
  private readonly compass = byId<HTMLCanvasElement>('compass-canvas').getContext('2d')!;
  private readonly chart: HTMLCanvasElement;
  private hint = '';
  private place = '';
  private water = -1;
  private dry = -1;
  private wait = 0;
  private hitUntil = 0;

  constructor(terrain: Terrain, colliders: Colliders, private readonly refills: readonly Refill[]) {
    this.chart = drawChart(terrain, colliders);
    byId('soaked').style.backgroundImage = `url(${wetGlass()})`;
  }

  update(dt: number, state: { x: number; z: number; yaw: number; water: number; bloom: number; aim: number }): void {
    const water = Math.round(state.water);
    if (water !== this.water) {
      this.water = water;
      byId('water').textContent = String(water);
      byId('ammo-fill').style.transform = `scaleX(${water / 100})`;
      byId('ammo').classList.toggle('low', water < 20);
    }
    const cross = byId('crosshair').style;
    cross.setProperty('--gap', `${(5 + state.bloom * 15).toFixed(1)}px`);
    cross.opacity = state.aim > 0.5 ? '0' : '1';
    if (this.hitUntil && performance.now() > this.hitUntil) {
      this.hitUntil = 0;
      byId('hit').style.opacity = '0';
    }
    // Carte et boussole n'ont pas besoin de suivre chaque image.
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 1 / 30;
    this.drawMap(state);
    this.drawCompass(state.yaw);
    this.arrive(state.x, state.z);
  }

  /** Tenue du joueur : barre, et eau sur les bords de l'écran quand il est trempé. */
  setDry(dry: number): void {
    const value = Math.ceil(dry);
    if (value === this.dry) return;
    this.dry = value;
    byId('dry').textContent = String(value);
    byId('dry-fill').style.transform = `scaleX(${value / 100})`;
    byId('body').classList.toggle('low', value < 35);
    byId('soaked').style.opacity = String(Math.min(1, (100 - value) / 75));
  }

  /** Indique d'où vient le jet qui vient de toucher le joueur. */
  hurt(from: { x: number; z: number }, at: { x: number; z: number }, yaw: number): void {
    const mark = byId('from');
    const angle = Math.atan2(from.x - at.x, -(from.z - at.z)) + yaw;
    mark.style.transform = `rotate(${angle}rad)`;
    mark.classList.remove('show');
    void mark.offsetWidth;
    mark.classList.add('show');
  }

  /** Écran affiché entre l'élimination et le retour en jeu. */
  out(shown: boolean): void { byId('out').hidden = !shown; }

  setHint(text: string): void {
    if (text === this.hint) return;
    this.hint = text;
    byId('hint').textContent = text;
  }

  hit(kind: 'corps' | 'tête' | 'éliminé'): void {
    const mark = byId('hit');
    mark.className = kind === 'éliminé' ? 'out' : kind === 'tête' ? 'head' : '';
    mark.style.opacity = '1';
    this.hitUntil = performance.now() + (kind === 'éliminé' ? 260 : 110);
  }

  eliminated(score: number, place: string, distance: number, head: boolean): void {
    byId('score').textContent = String(score);
    const line = document.createElement('li');
    const detail = document.createElement('em');
    detail.textContent = `${head ? 'Tir à la tête, ' : ''}${Math.round(distance)} m`;
    line.append(`Soldat trempé, ${place}  `, detail);
    line.addEventListener('animationend', () => line.remove());
    const feed = byId('feed');
    feed.prepend(line);
    while (feed.children.length > 4) feed.lastElementChild!.remove();
  }

  private arrive(x: number, z: number): void {
    const zone = ZONES.find((p) => Math.hypot(p.x - x, p.z - z) < p.radius);
    const name = zone?.name ?? 'Île';
    if (name === this.place) return;
    this.place = name;
    byId('place').textContent = name;
    if (!zone) return;
    const title = byId('arrival');
    title.textContent = name;
    title.classList.remove('show');
    void title.offsetWidth;
    title.classList.add('show');
  }

  private drawMap({ x, z, yaw }: { x: number; z: number; yaw: number }): void {
    const c = this.map;
    const size = c.canvas.width;
    const scale = size / 2 / VIEW;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#17323d';
    c.fillRect(0, 0, size, size);
    c.translate(size / 2, size / 2);
    c.rotate(yaw);
    c.scale(scale, scale);
    c.translate(-x, -z);
    c.drawImage(this.chart, -MAP_SIZE / 2, -MAP_SIZE / 2, MAP_SIZE, MAP_SIZE);
    c.fillStyle = '#63cdf2';
    for (const r of this.refills) {
      c.beginPath();
      c.arc(r.x, r.z, 2.6, 0, Math.PI * 2);
      c.fill();
    }
    // Un point d'eau hors champ reste indiqué au bord.
    c.setTransform(1, 0, 0, 1, size / 2, size / 2);
    const nearest = this.refills.reduce((a, b) => (Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? a : b));
    const dx = nearest.x - x;
    const dz = nearest.z - z;
    const px = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * scale;
    const py = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * scale;
    const over = Math.max(Math.abs(px), Math.abs(py)) / (size / 2 - 12);
    if (over > 1) {
      c.beginPath();
      c.arc(px / over, py / over, 6, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = 'rgba(243,246,246,0.14)';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(-size * 0.42, -size * 0.6);
    c.lineTo(size * 0.42, -size * 0.6);
    c.fill();
    c.fillStyle = '#f3f6f6';
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -11);
    c.lineTo(8, 9);
    c.lineTo(0, 4);
    c.lineTo(-8, 9);
    c.closePath();
    c.stroke();
    c.fill();
  }

  private drawCompass(yaw: number): void {
    const c = this.compass;
    const { width, height } = c.canvas;
    const heading = ((-yaw * 180) / Math.PI + 3600) % 360;
    c.clearRect(0, 0, width, height);
    c.textAlign = 'center';
    c.fillStyle = '#f3f6f6';
    c.shadowColor = 'rgba(0,0,0,0.7)';
    c.shadowBlur = 5;
    const perDegree = width / 110;
    for (let mark = Math.ceil((heading - 55) / 15) * 15; mark <= heading + 55; mark += 15) {
      const px = width / 2 + (mark - heading) * perDegree;
      c.globalAlpha = Math.max(0, 1 - (Math.abs(px - width / 2) / (width / 2)) ** 2);
      const name = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' }[((mark % 360) + 360) % 360];
      c.font = `${name ? '700 30px' : '500 21px'} 'Barlow Condensed', sans-serif`;
      c.fillText(name ?? String(((mark % 360) + 360) % 360), px, 30);
      c.fillRect(px - 1, 40, 2, name ? 12 : 7);
    }
    c.globalAlpha = 1;
    c.fillStyle = '#63cdf2';
    c.fillRect(width / 2 - 1.5, 38, 3, 20);
  }
}

/** Dessine l'île vue du ciel, à partir des mêmes données que le jeu. */
function drawChart(terrain: Terrain, colliders: Colliders): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS * 2;
  const small = document.createElement('canvas');
  small.width = small.height = PIXELS;
  const s = small.getContext('2d')!;
  const image = s.createImageData(PIXELS, PIXELS);
  const step = MAP_SIZE / PIXELS;
  const mix: number[] = [];
  for (let j = 0; j < PIXELS; j++) {
    for (let i = 0; i < PIXELS; i++) {
      const x = (i + 0.5) * step - MAP_SIZE / 2;
      const z = (j + 0.5) * step - MAP_SIZE / 2;
      const h = terrain.height(x, z);
      const color = [0, 0, 0];
      if (h < 0) {
        const k = Math.max(0, 1 + h / 5);
        color[0] = 23 + 40 * k; color[1] = 50 + 62 * k; color[2] = 61 + 62 * k;
      } else {
        terrain.layers(x, z, mix).forEach((w, k) => MAP_COLORS[k]!.forEach((v, n) => { color[n]! += v * w; }));
        const shade = 1 + (terrain.height(x + 2, z + 2) - terrain.height(x - 2, z - 2)) * 0.12;
        color.forEach((v, n) => { color[n] = v * Math.min(1.35, Math.max(0.6, shade)); });
      }
      image.data.set([color[0]!, color[1]!, color[2]!, 255], (j * PIXELS + i) * 4);
    }
  }
  s.putImageData(image, 0, 0);
  const c = canvas.getContext('2d')!;
  c.imageSmoothingEnabled = true;
  c.drawImage(small, 0, 0, canvas.width, canvas.height);
  c.setTransform(canvas.width / MAP_SIZE, 0, 0, canvas.width / MAP_SIZE, canvas.width / 2, canvas.width / 2);
  for (const b of colliders.all) {
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    if (Math.max(w, d) < 3 || b.max.y - b.min.y < 1 || w * d > 400 || b.min.y > terrain.height((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2) + 8) continue;
    c.fillStyle = 'rgba(222,226,224,0.75)';
    c.fillRect(b.min.x, b.min.z, Math.max(w, 0.8), Math.max(d, 0.8));
  }
  return canvas;
}

/** Gouttes sur la visière : elles se concentrent au bord et laissent le centre lisible. */
function wetGlass(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const c = canvas.getContext('2d')!;
  const edge = c.createRadialGradient(480, 270, 190, 480, 270, 560);
  edge.addColorStop(0, 'rgba(120,190,215,0)');
  edge.addColorStop(1, 'rgba(120,190,215,0.5)');
  c.fillStyle = edge;
  c.fillRect(0, 0, 960, 540);
  for (let i = 0; i < 150; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 0.68 + Math.random() * 0.5;
    const x = 480 + Math.cos(a) * 480 * d;
    const y = 270 + Math.sin(a) * 290 * d;
    const r = 1.5 + Math.random() ** 3 * 9;
    // Une goutte sur du verre : sombre en haut, claire en bas, parfois suivie d'une coulure.
    if (r > 5) {
      const trail = c.createLinearGradient(0, y - r * 9, 0, y);
      trail.addColorStop(0, 'rgba(225,240,246,0)');
      trail.addColorStop(1, 'rgba(225,240,246,0.2)');
      c.fillStyle = trail;
      c.fillRect(x - r * 0.4, y - r * 9, r * 0.8, r * 9);
    }
    const drop = c.createLinearGradient(0, y - r, 0, y + r * 1.3);
    drop.addColorStop(0, 'rgba(16,40,50,0.34)');
    drop.addColorStop(0.55, 'rgba(150,190,205,0.16)');
    drop.addColorStop(1, 'rgba(240,250,252,0.55)');
    c.fillStyle = drop;
    c.beginPath();
    c.ellipse(x, y, r * (0.75 + Math.random() * 0.3), r * (1 + Math.random() * 0.5), (Math.random() - 0.5) * 0.5, 0, Math.PI * 2);
    c.fill();
  }
  return canvas.toDataURL();
}
