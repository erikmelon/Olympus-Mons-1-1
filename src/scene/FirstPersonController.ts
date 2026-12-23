import { DEG, EYE_HEIGHT } from '../planet/constants';
import type { Ground } from '../terrain/Ground';

export type MoveMode = 'walk' | 'rover' | 'fly';
export const SPEED: Record<MoveMode, number> = { walk: 1.4, rover: 8, fly: 500 };

export const DEFAULT_FOV = 50;

/** First-person movement in double-precision planet coordinates. */
export class FirstPersonController {
  x = 0;
  z = 0;
  /** Compass azimuth and pitch of the view (rad). */
  yaw = 0;
  pitch = 0;
  fov = DEFAULT_FOV;
  mode: MoveMode = 'walk';
  /** Height of the eye above the ground (m, true scale). */
  altitude = EYE_HEIGHT;
  onModeKey: (m: MoveMode) => void = () => {};

  private readonly keys = new Set<string>();
  private readonly el: HTMLElement;
  private dragging = false;
  private readonly abort = new AbortController();

  constructor(el: HTMLElement) {
    this.el = el;
    const o = { signal: this.abort.signal };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.focus();
      this.dragging = true;
      el.setPointerCapture(e.pointerId);
    }, o);
    el.addEventListener('pointerup', () => (this.dragging = false), o);
    el.addEventListener('pointercancel', () => (this.dragging = false), o);
    el.addEventListener('dblclick', () => void el.requestPointerLock?.(), o);
    el.addEventListener('pointermove', (e) => {
      const locked = document.pointerLockElement === el;
      if (!locked && !this.dragging) return;
      // Dragging grabs the scene; pointer lock looks like a mouse-look game.
      const perPx = ((this.fov * DEG) / el.clientHeight) * (locked ? 1 : -1);
      this.yaw += e.movementX * perPx;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * perPx));
    }, o);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.fov = Math.max(5, Math.min(75, this.fov * Math.exp(e.deltaY * 0.0008)));
    }, { ...o, passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTextOrSlider(e.target, e.code)) return;
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    }, o);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), o);
    window.addEventListener('blur', () => this.keys.clear(), o);
  }

  dispose(): void {
    this.abort.abort();
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  setMode(m: MoveMode): void {
    this.mode = m;
    if (m !== 'fly') this.altitude = EYE_HEIGHT;
  }

  stand(x: number, z: number, azimuthDeg: number, pitchDeg: number): void {
    this.x = x;
    this.z = z;
    this.yaw = azimuthDeg * DEG;
    this.pitch = pitchDeg * DEG;
    this.fov = DEFAULT_FOV;
    this.altitude = EYE_HEIGHT;
  }

  get moving(): boolean {
    return ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ'].some((k) => this.keys.has(k));
  }

  update(dt: number, ground: Ground): void {
    const k = (...c: string[]) => (c.some((v) => this.keys.has(v)) ? 1 : 0);
    let f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    let r = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    const u = k('KeyE', 'Space') - k('KeyQ');
    if (!f && !r && !(u && this.mode === 'fly')) return;
    const n = Math.hypot(f, r) || 1;
    f /= n;
    r /= n;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const v = SPEED[this.mode] * dt;
    if (this.mode === 'fly') {
      const flat = Math.cos(this.pitch);
      const before = ground.height(this.x, this.z);
      this.x += (sin * f * flat + cos * r) * v;
      this.z += (-cos * f * flat + sin * r) * v;
      const elev = before + this.altitude + (Math.sin(this.pitch) * f + u) * v;
      this.altitude = Math.max(EYE_HEIGHT, elev - ground.height(this.x, this.z));
      return;
    }
    // On foot the pace is measured along the ground, not in plan view.
    const dx = sin * f + cos * r;
    const dz = -cos * f + sin * r;
    const grade = (ground.height(this.x + dx * 2, this.z + dz * 2) - ground.height(this.x, this.z)) / 2;
    const plan = v / Math.sqrt(1 + grade * grade);
    this.x += dx * plan;
    this.z += dz * plan;
  }
}

function isTextOrSlider(t: EventTarget | null, code: string): boolean {
  if (!(t instanceof HTMLInputElement)) return t instanceof HTMLButtonElement && code === 'Space';
  return code.startsWith('Arrow') || code === 'Space';
}
