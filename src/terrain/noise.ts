/**
 * Integer-lattice gradient noise. The GLSL twin lives in shaders/noise.glsl.ts;
 * both use the same 32-bit hash so the CPU ground height under the viewer's feet
 * matches the GPU-displaced surface.
 */

export function hash2(cx: number, cy: number, seed: number): number {
  let h = Math.imul(cx, 0x27d4eb2d) ^ Math.imul(cy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b9);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform [0, 1) from a lattice cell. */
export function hash01(cx: number, cy: number, seed: number): number {
  return hash2(cx, cy, seed) / 4294967296;
}

const K = 1 / 32767.5;

function corner(cx: number, cy: number, seed: number, fx: number, fy: number): number {
  const h = hash2(cx, cy, seed);
  return ((h & 0xffff) * K - 1) * fx + ((h >>> 16) * K - 1) * fy;
}

/** Gradient noise, quintic fade, roughly [-0.8, 0.8] with rms ~0.25. */
export function noise2(x: number, y: number, seed: number): number {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  return noiseCell(cx, cy, x - cx, y - cy, seed);
}

export function noiseCell(cx: number, cy: number, fx: number, fy: number, seed: number): number {
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = corner(cx, cy, seed, fx, fy);
  const b = corner(cx + 1, cy, seed, fx - 1, fy);
  const c = corner(cx, cy + 1, seed, fx, fy - 1);
  const d = corner(cx + 1, cy + 1, seed, fx - 1, fy - 1);
  return a + u * (b - a) + v * (c - a) + u * v * (a - b - c + d);
}

/** Noise that wraps in x with an integer period (used around the edifice). */
export function noisePeriodic(x: number, y: number, period: number, seed: number): number {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const fx = x - cx;
  const fy = y - cy;
  const x0 = ((cx % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = corner(x0, cy, seed, fx, fy);
  const b = corner(x1, cy, seed, fx - 1, fy);
  const c = corner(x0, cy + 1, seed, fx, fy - 1);
  const d = corner(x1, cy + 1, seed, fx - 1, fy - 1);
  return a + u * (b - a) + v * (c - a) + u * v * (a - b - c + d);
}
