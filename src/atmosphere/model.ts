import * as THREE from 'three';
import { DEG, MARS_RADIUS, SCALE_HEIGHT, SOLAR_IRRADIANCE_REL } from '../planet/constants';

/**
 * Martian atmosphere, three constituents, each with a normalised density profile
 * (1 at the datum) and an RGB extinction coefficient (1/m at the datum):
 *
 *  dust     ~1.5 um iron-oxide grains, Conrath profile (thins faster than the gas)
 *  gas      CO2 Rayleigh scattering, H = 10.8 km
 *  haze     submicron high-altitude ice/dust, which keeps the summit sky indigo
 */
export const DUST_OPTICAL_DEPTH = 0.33; // vertical, at the datum; a clear season
export const CONRATH_NU = 0.3;
const HAZE_H = 26_000;
const GAS_TAU = [0.001, 0.0026, 0.007];
const HAZE_TAU = [0.0008, 0.0024, 0.0098];
/** Dust single-scattering albedo (Tomasko et al. 1999, Wolff et al. 2009). */
export const DUST_ALBEDO = [0.965, 0.865, 0.72];
/** Share of light in the narrow forward lobe. Larger in blue: the blue aureole. */
export const DUST_FORWARD = [0.4, 0.68, 0.92];
/** Peaks near P(0) = 20, as measured for 1.5 um dust, not a mirror-like spike. */
export const G_FORWARD = 0.72;
export const G_BROAD = 0.26;

export const Z_MIN = -5_000;
export const Z_TOP = 95_000;
const W = 256;
const H = 64;

export const dustDensity = (z: number) => Math.exp(-z / SCALE_HEIGHT + CONRATH_NU * (1 - Math.exp(Math.min(z / SCALE_HEIGHT, 8))));
export const gasDensity = (z: number) => Math.exp(-z / SCALE_HEIGHT);
export const hazeDensity = (z: number) => Math.exp(-z / HAZE_H);

/** Column density (m) of each constituent from altitude z along cos(zenith) mu. */
export function integrateColumns(z0: number, mu: number, out: number[]): number[] {
  const r = MARS_RADIUS + z0;
  const top = MARS_RADIUS + Z_TOP;
  const L = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + top * top));
  let d = 0;
  let g = 0;
  let a = 0;
  const N = 96;
  let prev = 0;
  for (let i = 1; i <= N; i++) {
    const t = L * (i / N) ** 2;
    const m = (t + prev) / 2;
    const ds = t - prev;
    prev = t;
    // Rays that dip into the ground keep accumulating dense air and go opaque.
    const z = Math.max(Z_MIN, Math.sqrt(r * r + m * m + 2 * r * m * mu) - MARS_RADIUS);
    d += dustDensity(z) * ds;
    g += gasDensity(z) * ds;
    a += hazeDensity(z) * ds;
  }
  out[0] = d;
  out[1] = g;
  out[2] = a;
  return out;
}

const vertical = integrateColumns(0, 1, [0, 0, 0]);
export const BETA_DUST = DUST_OPTICAL_DEPTH / vertical[0];
export const BETA_GAS = GAS_TAU.map((t) => t / vertical[1]);
export const BETA_HAZE = HAZE_TAU.map((t) => t / vertical[2]);

/** log(column) lookup over (altitude, cos zenith), linearly filterable. */
export function createColumnLut(): THREE.DataTexture {
  const data = new Float32Array(W * H * 4);
  const c = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const v = j / (H - 1);
    const z = Z_MIN + v * v * (Z_TOP - Z_MIN);
    for (let i = 0; i < W; i++) {
      const s = (i / (W - 1)) * 2 - 1;
      integrateColumns(z, Math.sign(s) * s * s, c);
      const o = (j * W + i) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = Math.log(Math.max(c[k], 1e-3));
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Direct and diffuse solar irradiance on level ground (relative to Earth = 1). */
export function groundIrradiance(z: number, sinEl: number): { direct: number[]; diffuse: number[] } {
  const c = integrateColumns(z, sinEl, [0, 0, 0]);
  const mu = Math.max(sinEl, 0);
  const mu2 = softMu(sinEl);
  const direct: number[] = [];
  const diffuse: number[] = [];
  for (let k = 0; k < 3; k++) {
    const td = BETA_DUST * c[0];
    const tr = BETA_GAS[k] * c[1] + BETA_HAZE[k] * c[2];
    const T = Math.exp(-td - tr);
    const Tall = Math.exp(-td * (1 - DUST_DOWN[k]) - 0.5 * tr);
    direct.push(SOLAR_IRRADIANCE_REL * mu * T);
    diffuse.push(SOLAR_IRRADIANCE_REL * mu2 * (Tall - T));
  }
  return { direct, diffuse };
}

/** Fraction of intercepted light that dust still sends downward, per channel. */
export const DUST_DOWN = [0.965 * 0.86, 0.865 * 0.89, 0.72 * 0.94];
/** cos(zenith) with a twilight tail for the extended sky source. */
export const softMu = (mu: number) => 0.5 * (mu + Math.sqrt(mu * mu + 0.006));

/** Camera exposure: partial adaptation, so dusk still reads darker than noon. */
export function exposureFor(z: number, sinEl: number): number {
  const { direct, diffuse } = groundIrradiance(z, sinEl);
  const E = 0.3 * (direct[0] + diffuse[0]) + 0.6 * (direct[1] + diffuse[1]) + 0.1 * (direct[2] + diffuse[2]);
  return 12 / Math.sqrt(E + 0.004);
}

/** Sun direction (east, up, south) for local solar time in Mars hours. */
export function sunDirection(latDeg: number, solarTime: number, declinationDeg = 0): THREE.Vector3 {
  const p = latDeg * DEG;
  const d = declinationDeg * DEG;
  const H = (solarTime - 12) * 15 * DEG;
  const up = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H);
  const east = -Math.cos(d) * Math.sin(H);
  const north = Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(H);
  return new THREE.Vector3(east, up, -north).normalize();
}
