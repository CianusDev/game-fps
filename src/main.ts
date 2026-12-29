import * as THREE from 'three';
import './style.css';
import { Assets } from './assets';
import { Sound } from './audio';
import { Input, isTouch } from './input';
import { Player } from './player';
import { Tank, SHOT_COST } from './tank';
import { createTargets } from './targets';
import { Water } from './water';
import { buildWorld } from './world';

const STEP = 1 / 60;
const byId = (id: string) => document.getElementById(id)!;
const canvas = byId('scene') as HTMLCanvasElement;
const shadows = !isTouch;
document.body.classList.toggle('is-touch', isTouch);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.shadowMap.enabled = shadows;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 400);
scene.add(camera);

const playButton = byId('play') as HTMLButtonElement;
const assets = await Assets.load((ratio) => {
  playButton.textContent = `Chargement ${Math.round(ratio * 100)} %`;
}).catch((error: unknown) => {
  playButton.textContent = 'Chargement impossible. Recharge la page.';
  throw error;
});
const world = buildWorld(scene, assets, shadows);
const targets = createTargets(scene, assets, shadows);
const player = new Player(camera, assets);
const tank = new Tank();
const sound = new Sound();
const input = new Input(canvas, pause);
player.onStep = () => sound.step();

let score = 0;
let time = 0;
let lastFrame = performance.now();
const water = new Water(scene, (_target, soaked) => {
  if (!soaked) return sound.hit();
  sound.soaked();
  score++;
  byId('score-value').textContent = String(score);
  byId('score-label').textContent = score > 1 ? 'cibles trempées' : 'cible trempée';
});

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function play(): void {
  sound.unlock();
  byId('menu').hidden = true;
  byId('hud').hidden = false;
  byId('touch').hidden = !isTouch;
  if (isTouch) void goFullscreen();
  void input.start();
}

function pause(): void {
  input.stop();
  sound.spray(false);
  sound.refill(false);
  byId('menu').hidden = false;
  byId('hud').hidden = true;
  byId('touch').hidden = true;
  playButton.textContent = 'Reprendre';
}

/** Confort sur téléphone. L'iPhone ne le permet pas toujours : le jeu continue alors sans. */
async function goFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape');
  } catch { /* non disponible sur cet appareil */ }
}

playButton.addEventListener('click', play);
playButton.textContent = 'Jouer';
playButton.disabled = false;
byId('pause').addEventListener('click', pause);
byId('sound').addEventListener('click', () => {
  sound.enabled = !sound.enabled;
  byId('sound').textContent = sound.enabled ? 'Son activé' : 'Son coupé';
  byId('sound').setAttribute('aria-pressed', String(sound.enabled));
});

const origin = new THREE.Vector3();
const direction = new THREE.Vector3();
let hint = '';
let refilling = false;

function setHint(text: string): void {
  if (text === hint) return;
  hint = text;
  byId('hint').textContent = text;
}

function step(dt: number): void {
  const { pos } = player.body;
  player.step(input, dt, world.boxes);
  refilling = world.refills.some((r) => Math.hypot(pos.x - r.x, pos.z - r.z) < r.radius);
  tank.update(dt, refilling);
  player.pose(dt, tank.water);
  if (input.firing && tank.shoot()) {
    player.aim(origin, direction, world.boxes);
    water.fire(origin, direction);
  }
  water.update(dt, world.boxes, targets);
  if (refilling && tank.water < 99) setHint('Recharge en cours');
  else if (tank.water < SHOT_COST) setHint('Réservoir vide : va à la piscine ou au puits');
  else setHint('');
}

function advance(elapsed: number): void {
  time += elapsed;
  world.update(time);
  for (const target of targets) target.update(elapsed, camera);
  if (!input.active) return player.pose(elapsed, tank.water);
  player.turn(input, elapsed);
  if (isTouch && input.firing) player.assist(targets, world.boxes, elapsed);
  // Petits pas réguliers : un téléphone lent garde la même physique.
  const steps = Math.max(1, Math.ceil(elapsed / STEP - 1e-6));
  for (let i = 0; i < steps; i++) step(elapsed / steps);
  sound.spray(input.firing && tank.water >= SHOT_COST);
  sound.refill(refilling && tank.water < 99);
  byId('tank-fill').style.transform = `scaleX(${tank.water / 100})`;
  byId('tank').classList.toggle('low', tank.water < 20);
}

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const elapsed = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  if (elapsed > 0) advance(elapsed);
  renderer.render(scene, camera);
});

if (import.meta.env.DEV) Object.assign(window, { game: { THREE, scene, player, tank, targets, input, world, renderer, score: () => score } });
