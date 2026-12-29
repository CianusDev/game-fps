const MOUSE_SENSITIVITY = 0.0022;
const TOUCH_SENSITIVITY = 0.0055;
const STICK_RADIUS = 52;

export const isTouch = matchMedia('(pointer: coarse)').matches;

const byId = (id: string) => document.getElementById(id)!;

/** Réunit clavier, souris et tactile en une seule intention de jeu. */
export class Input {
  active = false;
  private readonly keys = new Set<string>();
  private mouseFire = false;
  private look = { x: 0, y: 0 };
  private edge = { x: 0, y: 0 };
  private locked = false;
  private everLocked = false;
  /** Vrai si la page interdit de capturer la souris (jeu intégré dans un autre site). */
  private freeMouse = false;
  private stick = { id: -1, x: 0, y: 0, originX: 0, originY: 0 };
  private lookTouches = new Map<number, { x: number; y: number }>();
  private fireId = -1;
  private jumpId = -1;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly onPause: () => void) {
    // `code` désigne la place de la touche : ZQSD et WASD marchent sans réglage.
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'Escape' || e.code === 'KeyP') return this.onPause();
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { if (this.active) this.onPause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.active) this.onPause(); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    this.bindMouse();
    this.bindTouch();
  }

  /** À appeler depuis le clic sur « Jouer ». */
  async start(): Promise<void> {
    this.active = true;
    if (isTouch || this.freeMouse) return;
    try {
      await this.canvas.requestPointerLock();
    } catch {
      this.lockFailed();
    }
  }

  stop(): void {
    this.active = false;
    this.keys.clear();
    this.mouseFire = false;
    this.look = { x: 0, y: 0 };
    this.edge = { x: 0, y: 0 };
    this.lookTouches.clear();
    this.fireId = this.jumpId = -1;
    this.releaseStick();
    if (this.locked) document.exitPointerLock();
  }

  get firing(): boolean { return this.mouseFire || this.fireId !== -1; }
  get jumping(): boolean { return this.keys.has('Space') || this.jumpId !== -1; }
  get running(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.92;
  }

  /** Déplacement voulu : x vers la droite, y vers l'avant, longueur 1 au plus. */
  get move(): { x: number; y: number } {
    const down = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const x = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft') + this.stick.x;
    const y = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown') - this.stick.y;
    const length = Math.max(1, Math.hypot(x, y));
    return { x: x / length, y: y / length };
  }

  /** Rotation demandée depuis le dernier appel, en radians. */
  takeLook(dt: number): { x: number; y: number } {
    const out = { x: this.look.x + this.edge.x * dt, y: this.look.y + this.edge.y * dt };
    this.look = { x: 0, y: 0 };
    return out;
  }

  private lockFailed(): void {
    // Après Échap, le navigateur refuse la capture pendant une seconde : on repasse alors en pause.
    if (this.everLocked) this.onPause();
    else this.freeMouse = true;
  }

  private bindMouse(): void {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) {
        this.everLocked = true;
        if (!this.active) document.exitPointerLock();
      } else if (this.active) this.onPause();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.active || isTouch || !(this.locked || this.freeMouse)) return;
      this.look.x += e.movementX * MOUSE_SENSITIVITY;
      this.look.y += e.movementY * MOUSE_SENSITIVITY;
      if (this.freeMouse) {
        // Sans capture, la vue continue de tourner quand la souris arrive au bord.
        const push = (p: number) => (p < 0.12 ? (p - 0.12) / 0.12 : p > 0.88 ? (p - 0.88) / 0.12 : 0);
        this.edge = { x: push(e.clientX / innerWidth) * 2.4, y: push(e.clientY / innerHeight) * 1.2 };
      }
    });
    document.addEventListener('mouseleave', () => { this.edge = { x: 0, y: 0 }; });
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.active && !isTouch && e.button === 0) this.mouseFire = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseFire = false; });
  }

  private bindTouch(): void {
    const touchOnly = (handler: (e: PointerEvent) => void) => (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || !this.active) return;
      e.preventDefault();
      handler(e);
    };
    this.canvas.addEventListener('pointerdown', touchOnly((e) => {
      if (e.clientX < innerWidth * 0.45 && this.stick.id === -1) {
        this.stick = { id: e.pointerId, x: 0, y: 0, originX: e.clientX, originY: e.clientY };
        this.drawStick(e.clientX, e.clientY);
      } else {
        this.lookTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
    }));
    byId('fire').addEventListener('pointerdown', touchOnly((e) => {
      this.fireId = e.pointerId;
      // Le pouce qui tire peut aussi viser en glissant.
      this.lookTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }));
    byId('jump').addEventListener('pointerdown', touchOnly((e) => {
      this.jumpId = e.pointerId;
      this.lookTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }));
    addEventListener('pointermove', touchOnly((e) => {
      if (e.pointerId === this.stick.id) {
        const dx = (e.clientX - this.stick.originX) / STICK_RADIUS;
        const dy = (e.clientY - this.stick.originY) / STICK_RADIUS;
        const length = Math.max(1, Math.hypot(dx, dy));
        this.stick.x = dx / length;
        this.stick.y = dy / length;
        this.drawStick(this.stick.originX, this.stick.originY);
        return;
      }
      const last = this.lookTouches.get(e.pointerId);
      if (!last) return;
      this.look.x += (e.clientX - last.x) * TOUCH_SENSITIVITY;
      this.look.y += (e.clientY - last.y) * TOUCH_SENSITIVITY;
      last.x = e.clientX;
      last.y = e.clientY;
    }));
    const release = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) this.releaseStick();
      if (e.pointerId === this.fireId) this.fireId = -1;
      if (e.pointerId === this.jumpId) this.jumpId = -1;
      this.lookTouches.delete(e.pointerId);
    };
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
  }

  private releaseStick(): void {
    this.stick = { id: -1, x: 0, y: 0, originX: 0, originY: 0 };
    byId('stick').removeAttribute('style');
    byId('knob').removeAttribute('style');
  }

  private drawStick(x: number, y: number): void {
    Object.assign(byId('stick').style, { left: `${x}px`, top: `${y}px`, bottom: 'auto', opacity: '1' });
    byId('knob').style.transform = `translate(${this.stick.x * STICK_RADIUS}px, ${this.stick.y * STICK_RADIUS}px)`;
  }
}
