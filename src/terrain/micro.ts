import { noiseCell } from './noise';

/**
 * Human-scale terrain: octaves from 64 m down to 6 cm layered on the macro
 * field. The GPU evaluates it per vertex and per fragment (shaders/terrain),
 * this file is the CPU twin used for footing, rocks and telemetry.
 *
 * Lattice coordinates are split into an integer cell (int32) and a fraction,
 * both derived from double-precision planet coordinates, so the pattern neither
 * swims nor loses resolution 300 km from the origin.
 */
export const OCTAVES = 11;
/** Octaves displaced as geometry; the rest only perturb normals. */
export const DISPLACED = 9;
const BASE_WAVELENGTH = 64;
const BASE_AMPLITUDE = 0.9;
const GAIN = 0.56;
/** Aeolian ripples. */
export const RIPPLE_WAVELENGTH = 2.6;
export const RIPPLE_AMPLITUDE = 0.035;
export const RIPPLE_DIR = [Math.cos(0.7), Math.sin(0.7)] as const;

export const wavelength = (i: number) => BASE_WAVELENGTH / 2 ** i;
export const amplitude = (i: number) => BASE_AMPLITUDE * GAIN ** i;
/** Octaves 1..3 are ridged: lava pressure ridges and hummocks. */
export const isRidged = (i: number) => i >= 1 && i <= 3;
export const roughnessGain = (rock: number) => 0.55 + 1.75 * rock * rock;

const ROT = Array.from({ length: OCTAVES }, (_, i) => [Math.cos(0.5 + i * 1.13), Math.sin(0.5 + i * 1.13)] as const);

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export function microHeight(x: number, z: number, rock: number): number {
  let h = 0;
  let n1 = 0;
  let n3 = 0;
  for (let i = 0; i < DISPLACED; i++) {
    const [c, s] = ROT[i];
    const l = wavelength(i);
    const qx = (c * x + s * z) / l;
    const qz = (-s * x + c * z) / l;
    const cx = Math.floor(qx);
    const cz = Math.floor(qz);
    const n = noiseCell(cx, cz, qx - cx, qz - cz, 100 + i);
    if (i === 1) n1 = n;
    if (i === 3) n3 = n;
    h += amplitude(i) * (isRidged(i) ? 0.3 - Math.sqrt(n * n + 0.004) : n);
  }
  h *= roughnessGain(rock);
  const mask = smooth(-0.05, 0.25, n1) * (1 - smooth(0.3, 0.6, rock));
  const phase = (RIPPLE_DIR[0] * x + RIPPLE_DIR[1] * z) / RIPPLE_WAVELENGTH + 1.4 * n3;
  return h + RIPPLE_AMPLITUDE * mask * Math.sin(2 * Math.PI * phase);
}

/** Per-anchor lattice uniforms for the shader. */
export class MicroUniforms {
  readonly cell = new Int32Array(OCTAVES * 2);
  readonly frac = new Float32Array(OCTAVES * 2);
  /** (cos, sin) / wavelength */
  readonly rot = new Float32Array(OCTAVES * 2);
  ripplePhase = 0;

  constructor() {
    for (let i = 0; i < OCTAVES; i++) {
      this.rot[i * 2] = ROT[i][0] / wavelength(i);
      this.rot[i * 2 + 1] = ROT[i][1] / wavelength(i);
    }
  }

  setAnchor(x: number, z: number): void {
    for (let i = 0; i < OCTAVES; i++) {
      const [c, s] = ROT[i];
      const l = wavelength(i);
      const qx = (c * x + s * z) / l;
      const qz = (-s * x + c * z) / l;
      this.cell[i * 2] = Math.floor(qx);
      this.cell[i * 2 + 1] = Math.floor(qz);
      this.frac[i * 2] = qx - Math.floor(qx);
      this.frac[i * 2 + 1] = qz - Math.floor(qz);
    }
    const p = (RIPPLE_DIR[0] * x + RIPPLE_DIR[1] * z) / RIPPLE_WAVELENGTH;
    this.ripplePhase = p - Math.floor(p);
  }
}
