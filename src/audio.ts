import { loadSound } from './assets';

const NAMES = [
  'spray-2', 'splash-1', 'bubbles-3', 'water_flow-1', 'ocean_wave-2', 'impactSoft_heavy_001', 'cloth2',
  'footstep_concrete_000', 'footstep_concrete_002', 'footstep_grass_000', 'footstep_grass_002',
] as const;
type Name = (typeof NAMES)[number];

export class Sound {
  enabled = true;
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private readonly buffers = new Map<Name, AudioBuffer>();
  private readonly loops = new Map<Name, GainNode>();
  private foot = false;

  /** À appeler depuis un clic ou un toucher, sinon les navigateurs bloquent le son. */
  unlock(): void {
    try {
      if (!this.context) {
        const context = (this.context = new AudioContext());
        this.noise = context.createBuffer(1, context.sampleRate / 2, context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        for (const name of NAMES) {
          // Un son manquant ne doit pas empêcher de jouer.
          loadSound(context, name).then((b) => this.buffers.set(name, b), (e) => console.warn(e));
        }
      }
      void this.context.resume();
    } catch (e) {
      console.warn('Son indisponible', e);
    }
  }

  spray(on: boolean): void { this.loop('spray-2', on ? 0.1 : 0); }
  refill(on: boolean): void { this.loop('water_flow-1', on ? 0.5 : 0); }
  sea(volume: number): void { this.loop('ocean_wave-2', volume * 0.3); }

  /** Son d'eau qui frappe une surface, plus faible avec la distance. */
  splash(distance: number): void {
    const near = 1 / (1 + distance * 0.16);
    if (near < 0.06) return;
    this.burst(900 + Math.random() * 700, 0.6, 0.22 * near, 0.16);
    if (Math.random() < 0.3) this.play('splash-1', 0.16 * near, 1.5 + Math.random() * 0.6);
  }
  /** Tir d'un soldat, entendu de loin. */
  distantShot(distance: number): void {
    const near = 1 / (1 + distance * 0.09);
    this.burst(1300 + Math.random() * 300, 0.8, 0.16 * near, 0.09);
  }
  hurt(): void { this.burst(520, 0.7, 0.4, 0.14); this.play('splash-1', 0.3, 1.3 + Math.random() * 0.3); }
  /** Détente sèche : un souffle de pression et un coup sourd. */
  shot(): void {
    this.burst(1900 + Math.random() * 500, 0.9, 0.2, 0.085);
    this.burst(170, 0.8, 0.5, 0.05);
  }
  hit(head: boolean): void {
    this.tone(head ? 1750 : 1150, 0.13, 0.05);
    this.play('bubbles-3', 0.22, 1.1 + Math.random() * 0.4);
  }
  soaked(): void { this.play('splash-1', 0.8); this.tone(820, 0.16, 0.09); this.tone(1240, 0.16, 0.16, 0.07); }
  slide(): void { this.play('cloth2', 0.6, 0.8); }
  land(): void { this.play('impactSoft_heavy_001', 0.4, 1.1); }
  step(hard: boolean, sprinting: boolean): void {
    this.foot = !this.foot;
    const name = hard ? (this.foot ? 'footstep_concrete_000' : 'footstep_concrete_002') : this.foot ? 'footstep_grass_000' : 'footstep_grass_002';
    this.play(name, sprinting ? 0.34 : 0.2, 0.9 + Math.random() * 0.2);
  }

  private burst(frequency: number, q: number, volume: number, length: number): void {
    const { context, noise } = this;
    if (!this.enabled || !context || !noise) return;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + length);
    source.connect(filter).connect(gain).connect(context.destination);
    source.start(0, Math.random() * 0.3, length);
  }

  private tone(frequency: number, volume: number, length: number, delay = 0): void {
    const { context } = this;
    if (!this.enabled || !context) return;
    const at = context.currentTime + delay;
    const wave = context.createOscillator();
    wave.type = 'triangle';
    wave.frequency.value = frequency;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    wave.connect(gain).connect(context.destination);
    wave.start(at);
    wave.stop(at + length);
  }

  private source(name: Name, loop: boolean): { source: AudioBufferSourceNode; gain: GainNode } | null {
    const buffer = this.buffers.get(name);
    if (!this.context || !buffer) return null;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = this.context.createGain();
    source.connect(gain).connect(this.context.destination);
    return { source, gain };
  }

  private play(name: Name, volume: number, rate = 1): void {
    if (!this.enabled) return;
    const made = this.source(name, false);
    if (!made) return;
    made.source.playbackRate.value = rate;
    made.gain.gain.value = volume;
    made.source.start();
  }

  private loop(name: Name, volume: number): void {
    let gain = this.loops.get(name);
    if (!gain) {
      const made = volume > 0 ? this.source(name, true) : null;
      if (!made) return;
      gain = made.gain;
      gain.gain.value = 0;
      made.source.start();
      this.loops.set(name, gain);
    }
    gain.gain.setTargetAtTime(this.enabled ? volume : 0, this.context!.currentTime, 0.05);
  }
}
