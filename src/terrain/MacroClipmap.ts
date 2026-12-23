import * as THREE from 'three';
import type { FloatingOrigin } from '../planet/floatingOrigin';
import type { Dem } from './dem';
import type { MacroJob, MacroResult, WorkerIn } from './macro.worker';
import { LEVELS, RECENTRE, SIZE, levelHalfExtent, levelSpacing } from './macroLayout';

interface Level {
  x0: number;
  z0: number;
  ref: number;
  ready: boolean;
  /** Id of the newest job issued for this level, or 0 when idle. */
  pending: number;
}

/** Sampling margin: the B-spline reads one texel before and two after. */
const EDGE = 3;

/**
 * Nested height textures centred on the viewer (16 m ... 2 km per texel, 8 km ...
 * 1000 km half extent), filled in double precision by a worker pool. The same
 * buffer feeds the GPU texture and the CPU ground lookup.
 */
export class MacroClipmap {
  readonly data = new Float32Array(SIZE * SIZE * 2 * LEVELS);
  readonly texture: THREE.DataArrayTexture;
  /** Shader transforms, see uMacroXf. */
  readonly xf = new Float32Array(LEVELS * 4);
  readonly levels: Level[] = Array.from({ length: LEVELS }, () => ({ x0: 0, z0: 0, ref: 0, ready: false, pending: 0 }));
  /** Called after a level's texels change. */
  onLevel: (level: number) => void = () => {};

  private workers: Worker[] = [];
  private busy: boolean[] = [];
  private queue: MacroJob[] = [];
  private waiting = new Map<number, (r: MacroResult) => void>();
  private nextId = 1;
  private travelling = 0;

  constructor(dem: Dem | null) {
    const t = new THREE.DataArrayTexture(this.data, SIZE, SIZE, LEVELS);
    t.format = THREE.RGFormat;
    t.type = THREE.FloatType;
    t.internalFormat = 'RG32F';
    t.minFilter = t.magFilter = THREE.LinearFilter; // the sun march uses hardware bilinear
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    this.texture = t;
    const n = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./macro.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<MacroResult>) => {
        this.busy[i] = false;
        const done = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        done?.(e.data);
        this.pump();
      };
      if (dem) w.postMessage({ type: 'dem', dem } satisfies WorkerIn);
      this.workers.push(w);
      this.busy.push(false);
    }
  }

  dispose(): void {
    for (const w of this.workers) w.terminate();
    this.texture.dispose();
  }

  /** Loads every level around a new location, then swaps them in together. */
  async travel(x: number, z: number, onProgress: (f: number) => void = () => {}): Promise<boolean> {
    const token = ++this.travelling;
    this.queue.length = 0; // drop recentre jobs for the place we are leaving
    let done = 0;
    const results = await Promise.all(
      this.levels.map((_, k) => this.request(k, x, z).then((r) => (onProgress(++done / LEVELS), r))),
    );
    if (token !== this.travelling) return false;
    this.travelling = 0;
    for (const r of results) this.commit(r);
    return true;
  }

  /** Recentres levels the camera has drifted away from. */
  follow(x: number, z: number): void {
    if (this.travelling) return;
    for (let k = 0; k < LEVELS; k++) {
      const l = this.levels[k];
      if (!l.ready || l.pending) continue;
      const half = levelHalfExtent(k);
      if (Math.max(Math.abs(x - l.x0 - half), Math.abs(z - l.z0 - half)) < RECENTRE * half) continue;
      void this.request(k, x, z).then((r) => {
        if (this.travelling || l.pending !== r.id) return;
        this.commit(r);
      });
    }
  }

  private request(level: number, cx: number, cz: number): Promise<MacroResult> {
    const s = levelSpacing(level);
    const id = this.nextId++;
    this.levels[level].pending = id;
    const job: MacroJob = {
      id,
      level,
      size: SIZE,
      spacing: s,
      // Texels stay on a fixed planetary grid, so recentring never resamples.
      x0: (Math.round(cx / s) - SIZE / 2) * s,
      z0: (Math.round(cz / s) - SIZE / 2) * s,
      refX: cx,
      refZ: cz,
    };
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.queue.push(job);
      this.pump();
    });
  }

  private pump(): void {
    for (let i = 0; i < this.workers.length && this.queue.length; i++) {
      if (this.busy[i]) continue;
      this.busy[i] = true;
      this.workers[i].postMessage({ type: 'job', job: this.queue.shift()! } satisfies WorkerIn);
    }
  }

  private commit(r: MacroResult): void {
    const l = this.levels[r.level];
    this.data.set(r.data, r.level * SIZE * SIZE * 2);
    Object.assign(l, { x0: r.x0, z0: r.z0, ref: r.ref, ready: true, pending: 0 });
    this.texture.addLayerUpdate(r.level);
    this.texture.needsUpdate = true;
    this.onLevel(r.level);
  }

  /** Rewrites the anchor-relative transforms. Cheap; called every frame. */
  updateTransforms(o: FloatingOrigin): void {
    this.levels.forEach((l, k) => {
      this.xf[k * 4] = l.x0 - o.x;
      this.xf[k * 4 + 1] = l.z0 - o.z;
      this.xf[k * 4 + 2] = 1 / levelSpacing(k);
      this.xf[k * 4 + 3] = l.ref - o.elevation;
    });
  }

  /**
   * Macro elevation and rock exposure from the finest level that covers (x, z):
   * the same spline over the same texels as the shader's macroSpline().
   */
  sample(x: number, z: number, out: { h: number; rock: number }): { h: number; rock: number } {
    for (let k = 0; k < LEVELS; k++) {
      const l = this.levels[k];
      if (!l.ready) continue;
      const s = levelSpacing(k);
      let u = (x - l.x0) / s;
      let v = (z - l.z0) / s;
      const lo = EDGE;
      const hi = SIZE - 1 - EDGE;
      if (u < lo || v < lo || u > hi || v > hi) {
        if (k < LEVELS - 1) continue;
        u = Math.min(Math.max(u, lo), hi);
        v = Math.min(Math.max(v, lo), hi);
      }
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      const wx = weights(u - iu, WX);
      const wy = weights(v - iv, WY);
      let h = 0;
      let rock = 0;
      const base = k * SIZE * SIZE;
      for (let j = 0; j < 4; j++) {
        const row = base + (iv + j - 1) * SIZE + iu - 1;
        let rh = 0;
        let rr = 0;
        for (let i = 0; i < 4; i++) {
          rh += wx[i] * this.data[(row + i) * 2];
          rr += wx[i] * this.data[(row + i) * 2 + 1];
        }
        h += wy[j] * rh;
        rock += wy[j] * rr;
      }
      out.h = h + l.ref;
      out.rock = rock;
      return out;
    }
    out.h = 0;
    out.rock = 0;
    return out;
  }
}

const WX = new Float64Array(4);
const WY = new Float64Array(4);
function weights(t: number, w: Float64Array): Float64Array {
  const t2 = t * t;
  const t3 = t2 * t;
  w[0] = (1 - 3 * t + 3 * t2 - t3) / 6;
  w[1] = (4 - 6 * t2 + 3 * t3) / 6;
  w[2] = (1 + 3 * t + 3 * t2 - 3 * t3) / 6;
  w[3] = t3 / 6;
  return w;
}
