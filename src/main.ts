import * as THREE from 'three';
import './style.css';
import { Assets } from './assets';
import { Sound } from './audio';
import { Hud } from './hud';
import { Input, isTouch } from './input';
import { Player } from './player';
import { QUALITIES, savedQuality, saveQuality, type QualityName } from './quality';
import { SHOT_COST, Tank } from './tank';
import type { Prey } from './bot';
import { Navigation } from './navigation';
import { STAND_HEIGHT } from './physics';
import { Squad } from './soldiers';
import { Water } from './water';
import { World } from './world';
import { SUN } from './world/sky';

const STEP = 1 / 60;
const byId = (id: string) => document.getElementById(id)!;
const canvas = byId('scene') as HTMLCanvasElement;
document.body.classList.toggle('is-touch', isTouch);

const quality = savedQuality(isTouch);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.name !== 'basse', powerPreference: 'high-performance', preserveDrawingBuffer: import.meta.env.DEV });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = quality.shadowSize > 0;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;
let resolution = 1;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(74, 1, 0.06, 2600);
scene.add(camera);

const playButton = byId('play') as HTMLButtonElement;
const playLabel = byId('play-label');
const assets = await Assets.load(Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy()), (ratio) => {
  byId('play-bar').style.transform = `scaleX(${ratio})`;
}).catch((error: unknown) => {
  playLabel.textContent = 'Échec du chargement, recharge la page';
  throw error;
});

const world = new World(scene, renderer, assets, quality);
const { colliders, terrain } = world;
/** Points de retour, à l'écart des lieux tenus par les soldats. */
const STARTS = [[10, 86, Math.PI - 0.2], [-52, 88, -2.3], [50, 42, -0.9], [-118, 8, -2.6], [-52, -12, 0]].map(([x, z, yaw]) => ({ x: x!, y: terrain.height(x!, z!), z: z!, yaw: yaw! }));
const START = STARTS[0]!;
const player = new Player(camera, assets, START);
player.weapon.setEnvironment(scene);
const navigation = new Navigation(232, (x, z) => terrain.height(x, z), colliders);
const prey: Prey = { pos: player.position, vel: player.mover.body.vel, height: STAND_HEIGHT, alive: false, crouched: false };
/** Répit au début et après un retour en jeu. */
let shelter = 4;
let outFor = 0;
const squad = new Squad(scene, assets, terrain, colliders, world.floor, navigation, prey, quality.detailRange, (soldier, from, towards) => {
  water.fire(from, towards, soldier);
  sound.distantShot(from.distanceTo(camera.position));
});
const targets = squad.soldiers;
const hud = new Hud(terrain, colliders, world.refills);
const tank = new Tank();
const sound = new Sound();
const input = new Input(canvas, pause);
player.onStep = (sprinting) => {
  const { x, y, z } = player.position;
  sound.step(y > terrain.height(x, z) + 0.05 || terrain.padDistance(x, z) < 2 || terrain.road(x, z) < 3, sprinting);
};
player.onLand = () => sound.land();

let score = 0;
let time = 0;
let playing = false;
let sunlit = 1;
let sunCheck = 0;
let lastFrame = performance.now();
const water = new Water(scene, (x, z) => terrain.height(x, z), {
  onHit({ target, zone, soaked, distance }) {
    hud.hit(soaked ? 'éliminé' : zone);
    if (!soaked) return sound.hit(zone === 'tête');
    sound.soaked();
    hud.eliminated(++score, target.place.name, distance, zone === 'tête');
  },
  onPlayer(from, amount) {
    if (!playing || !player.alive) return;
    hud.hurt(from, player.position, player.yaw);
    sound.hurt();
    if (!player.soak(amount)) return;
    outFor = 3;
    sound.soaked();
    hud.out(true);
    squad.calm();
  },
  onImpact(at) { sound.splash(at.distanceTo(camera.position)); },
});

/** Retour en jeu au point le plus éloigné des soldats. */
function comeBack(): void {
  const gap = (s: { x: number; z: number }) => Math.min(...targets.map((t) => Math.hypot(t.bot.pos.x - s.x, t.bot.pos.z - s.z)));
  player.respawn(STARTS.reduce((a, b) => (gap(b) > gap(a) ? b : a)));
  tank.water = 100;
  shelter = 3;
  hud.out(false);
}

function resize(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio) * resolution);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function play(): void {
  sound.unlock();
  playing = true;
  byId('menu').hidden = true;
  byId('hud').hidden = false;
  byId('touch').hidden = !isTouch;
  if (isTouch) void goFullscreen();
  void input.start();
}

function pause(): void {
  input.stop();
  playing = false;
  sound.spray(false);
  sound.refill(false);
  sound.sea(0);
  byId('menu').hidden = false;
  byId('hud').hidden = true;
  byId('touch').hidden = true;
  playLabel.textContent = 'Reprendre';
}

/** Confort sur téléphone. L'iPhone ne le permet pas toujours : le jeu continue alors sans. */
async function goFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape');
  } catch { /* non disponible sur cet appareil */ }
}

playButton.addEventListener('click', play);
byId('pause').addEventListener('click', pause);
byId('sound').addEventListener('click', () => {
  sound.enabled = !sound.enabled;
  byId('sound').textContent = sound.enabled ? 'Son activé' : 'Son coupé';
  byId('sound').setAttribute('aria-pressed', String(sound.enabled));
});
byId('sensitivity').addEventListener('input', (e) => { input.sensitivity = Number((e.target as HTMLInputElement).value); });
byId('quality').textContent = `Qualité ${quality.name}`;
byId('quality').addEventListener('click', () => {
  const names = Object.keys(QUALITIES) as QualityName[];
  saveQuality(names[(names.indexOf(quality.name) + 1) % names.length]!);
  location.reload();
});

const origin = new THREE.Vector3();
const direction = new THREE.Vector3();
let refilling = false;
let sliding = false;

function step(dt: number): void {
  const { x, y, z } = player.position;
  if (!player.alive) {
    outFor -= dt;
    if (outFor <= 0) comeBack();
    else { water.update(dt, colliders, targets, victim()); return; }
  }
  player.step(input, dt, colliders, world.floor);
  shelter = Math.max(0, shelter - dt);
  refilling = world.refills.some((r) => Math.hypot(x - r.x, z - r.z) < r.radius && Math.abs(y - r.y) < 2.5);
  tank.update(dt, refilling && !input.firing);
  player.pose(dt, tank.water, sunlit);
  if (input.firing && !player.mover.sprinting && tank.shoot()) {
    player.fire(origin, direction, colliders);
    water.fire(origin, direction);
    sound.shot();
    shelter = 0;
    squad.noise(player.position);
  }
  if (input.firing) water.hold('joueur', player.weapon.muzzle.getWorldPosition(origin));
  water.update(dt, colliders, targets, victim());
  if (refilling && tank.water < 99) hud.setHint(input.firing ? 'Relâche la détente pour remplir' : 'Remplissage du réservoir');
  else if (tank.water < SHOT_COST) hud.setHint('Réservoir vide, rejoins un point bleu sur la carte');
  else hud.setHint('');
}

const victim = () => ({ alive: player.alive, pos: player.position, height: player.mover.body.height });

/** L'arme s'assombrit quand le joueur passe à l'ombre d'un mur ou d'un arbre. */
function checkSun(dt: number): void {
  sunCheck -= dt;
  if (sunCheck > 0) return;
  sunCheck = 0.12;
  const eye = camera.position;
  const far = { x: eye.x + SUN.x * 40, y: eye.y + SUN.y * 40, z: eye.z + SUN.z * 40 };
  const goal = colliders.cast(eye, far) ? 0 : 1;
  sunlit += (goal - sunlit) * 0.5;
}

function advance(elapsed: number): void {
  time += elapsed;
  if (playing) {
    player.turn(input, elapsed);
    if (isTouch && (input.firing || input.aiming)) player.assist(targets, colliders, elapsed);
    checkSun(elapsed);
    // Petits pas réguliers : un téléphone lent garde la même physique.
    const steps = Math.max(1, Math.ceil(elapsed / STEP - 1e-6));
    for (let i = 0; i < steps; i++) step(elapsed / steps);
    const { x, y, z } = player.position;
    const slides = player.mover.stance === 'glissade';
    if (slides && !sliding) sound.slide();
    sliding = slides;
    sound.spray(input.firing && tank.water >= SHOT_COST);
    sound.refill(refilling && !input.firing && tank.water < 99);
    sound.sea(Math.max(0.1, 1 - Math.max(0, y) / 14));
    hud.setDry(player.dry);
    hud.update(elapsed, { x, z, yaw: player.yaw, water: tank.water, bloom: player.bloom, aim: player.aim });
  } else if (playLabel.textContent !== 'Reprendre') {
    // Survol lent du port derrière le menu.
    const a = time * 0.025 + 0.5;
    camera.position.set(-8 + Math.sin(a) * 58, 19, 150 + Math.cos(a) * 58);
    camera.lookAt(-26, 8, 128);
  }
  prey.alive = playing && player.alive && shelter <= 0;
  prey.height = player.mover.body.height;
  prey.crouched = player.mover.stance === 'accroupi';
  // En pause, l'île s'arrête aussi.
  if (playing || playLabel.textContent !== 'Reprendre') squad.update(elapsed, camera);
  world.update(time, camera.position);
}

/** Baisse la résolution si l'appareil peine, plutôt que de laisser saccader. */
const pace = { time: 0, frames: 0 };
function watchPace(elapsed: number): void {
  if (!playing) return;
  pace.time += elapsed;
  pace.frames++;
  if (pace.time < 2) return;
  const average = pace.time / pace.frames;
  pace.time = pace.frames = 0;
  if (average > 1 / 42 && resolution > 0.6) resolution = Math.max(0.6, resolution - 0.12);
  else if (average < 1 / 57 && resolution < 1) resolution = Math.min(1, resolution + 0.06);
  else return;
  resize();
}

function frame(elapsed: number): void {
  advance(elapsed);
  renderer.clear();
  renderer.render(scene, camera);
  if (!playing) return;
  renderer.clearDepth();
  renderer.render(player.weapon.scene, player.weapon.camera);
}

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const elapsed = (now - lastFrame) / 1000;
  lastFrame = now;
  if (elapsed <= 0) return;
  watchPace(elapsed);
  frame(Math.min(elapsed, 0.1));
});
playLabel.textContent = 'Jouer';
playButton.disabled = false;

if (import.meta.env.DEV) Object.assign(window, { game: { THREE, scene, camera, player, tank, targets, input, world, renderer, frame, advance, water, squad, navigation, prey, score: () => score } });
