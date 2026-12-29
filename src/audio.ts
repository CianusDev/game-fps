import { loadSound } from './assets';

const NAMES = ['spray-2', 'splash-1', 'bubbles-3', 'water_flow-1', 'confirmation_001', 'footstep_snow_000', 'footstep_snow_002'] as const;
type Name = (typeof NAMES)[number];

export class Sound {
  enabled = true;
  private context: AudioContext | null = null;
  private readonly buffers = new Map<Name, AudioBuffer>();
  private readonly loops = new Map<Name, GainNode>();
  private foot = false;

  /** À appeler depuis un clic ou un toucher, sinon les navigateurs bloquent le son. */
  unlock(): void {
    try {
      if (!this.context) {
        const context = (this.context = new AudioContext());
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

  spray(on: boolean): void { this.loop('spray-2', on ? 0.22 : 0); }
  refill(on: boolean): void { this.loop('water_flow-1', on ? 0.5 : 0); }
  hit(): void { this.play('bubbles-3', 0.35, 0.9 + Math.random() * 0.4); }
  soaked(): void { this.play('splash-1', 0.9); this.play('confirmation_001', 0.35); }
  step(): void {
    this.foot = !this.foot;
    this.play(this.foot ? 'footstep_snow_000' : 'footstep_snow_002', 0.22, 0.9 + Math.random() * 0.2);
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
    gain.gain.setTargetAtTime(this.enabled ? volume : 0, this.context!.currentTime, 0.03);
  }
}
