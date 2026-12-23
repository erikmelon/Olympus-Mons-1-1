import { SUMMIT_ELEVATION } from '../planet/constants';
import { hash01, noise2, noisePeriodic } from './noise';

/**
 * Analytic stand-in for the MOLA topography of Olympus Mons.
 *
 * x = metres east, z = metres south of the caldera centre. Every feature is
 * band-limited by `footprint` (sample spacing, m) so coarse clipmap levels do not
 * alias. All angles are compass azimuths measured clockwise from north.
 */

export interface TerrainSample {
  /** Elevation above datum (m). */
  h: number;
  /** 0 = dust-mantled, 1 = exposed rock. Drives roughness, rocks and albedo. */
  rock: number;
}

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Polynomial smooth min / max with blend width k (m). */
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
/** Weight of a feature of wavelength `lambda` when sampled every `fp` metres. */
const band = (lambda: number, fp: number) => (fp <= 0 ? 1 : 1 - smooth(0.22, 0.45, fp / lambda));

// ---------------------------------------------------------------- shield

/** Flank starts here; inside is the gently domed summit plateau. */
const FLANK_TOP_R = 47_000;
const PLATEAU_ELEVATION = 21_200;

/** Normalised flank rise: ~2.6 deg at the crest, ~5.5 deg mid-flank, 0 at the top. */
function flankRise(u: number): number {
  const total = 0.96 - 0.6 / 9;
  if (u <= 0) return (0.6 / total) * u;
  if (u >= 1) return 1;
  const u9 = u ** 9;
  return (0.6 * (u - u9 / 9) + 0.72 * (u / 2 - Math.sin(TAU * u) / (2 * TAU))) / total;
}

// ---------------------------------------------------------------- caldera

/** Long axis of the complex runs SW-NE. */
const AX = Math.SQRT1_2;
const AZ = -Math.SQRT1_2;
const WALL_TAN = 0.65; // 33 deg

/** Six collapse craters: axis offset, cross offset, rim radius, depth (m). */
export const CALDERAS = [
  { t: 1_500, p: 0, r: 32_500, d: 2_000 },
  { t: -22_000, p: -4_000, r: 18_000, d: 3_200 },
  { t: -13_500, p: 12_500, r: 13_000, d: 2_650 },
  { t: 27_000, p: 3_500, r: 13_000, d: 2_550 },
  { t: 17_500, p: -14_500, r: 12_000, d: 2_300 },
  { t: 8_000, p: 14_500, r: 10_000, d: 2_900 },
] as const;

/** Highest ground: the SW rim, at the end of the long axis. */
const SUMMIT_T = -46_000;
const SUMMIT_P = -4_000;

export function axisToPlanet(t: number, p: number): { x: number; z: number } {
  return { x: t * AX - p * AZ, z: t * AZ + p * AX };
}

// ---------------------------------------------------------------- impact craters

/** Real impact craters on the upper flank: [x, z, diameter, depth] in m. */
const NAMED_CRATERS = [
  [80_100, -3_700, 15_600, 1_500], // Karzok
  [-11_500, 62_300, 10_400, 1_050], // Pangboche
] as const;

function craterProfile(q: number, depth: number, rim: number): number {
  if (q >= 2.2) return 0;
  if (q < 1) return -depth + (depth + rim) * Math.pow(q, 3.2);
  const e = (2.2 - q) / 1.2;
  return rim * e * e * e;
}

function impactCraters(x: number, z: number, fp: number): number {
  let h = 0;
  for (const [cx, cz, D, depth] of NAMED_CRATERS) {
    const q = Math.hypot(x - cx, z - cz) / (D / 2);
    h += craterProfile(q, depth, depth * 0.14);
  }
  const cell = 14_000;
  const gx = Math.floor(x / cell);
  const gz = Math.floor(z / cell);
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = gx + i;
      const cz = gz + j;
      if (hash01(cx, cz, 901) > 0.22) continue;
      const s = hash01(cx, cz, 902);
      const D = 280 / Math.pow(s + 0.012, 0.62); // steep size distribution
      const w = band(D, fp);
      if (w === 0) continue;
      const q = Math.hypot(
        x - (cx + 0.15 + 0.7 * hash01(cx, cz, 903)) * cell,
        z - (cz + 0.15 + 0.7 * hash01(cx, cz, 904)) * cell,
      ) / (D / 2);
      if (q < 2.2) h += w * craterProfile(q, D * 0.12, D * 0.022);
    }
  }
  return h;
}

// ---------------------------------------------------------------- full field

/** Outline of the basal scarp toe (m from centre) before gullying. */
function toeRadius(az: number, cosNW: number): number {
  const c = az / TAU;
  return (
    299_000 +
    9_000 * cosNW +
    9_000 * noisePeriodic(c * 7, 0.5, 7, 11) +
    7_000 * noisePeriodic(c * 23, 3.5, 23, 12) +
    5_500 * noisePeriodic(c * 71, 7.5, 71, 13) +
    3_200 * noisePeriodic(c * 173, 2.5, 173, 14)
  );
}

/** Discontinuous arcuate grabens near the margin of the oldest caldera floor. */
function graben(x: number, z: number, d: number, q: number, fp: number): number {
  const w = band(900, fp) * smooth(0.6, 0.78, q);
  if (w === 0) return 0;
  const phase = d / 420 + 5 * noise2(x / 9_000, z / 9_000, 65);
  const open = smooth(-0.02, 0.18, noise2(x / 6_500, z / 6_500, 66));
  return -55 * w * open * smooth(0.6, 0.85, Math.sin(phase));
}

export function sampleOlympus(x: number, z: number, footprint = 0, out: TerrainSample = { h: 0, rock: 0 }): TerrainSample {
  const fp = footprint;
  const r = Math.hypot(x, z);
  let az = Math.atan2(x, -z);
  if (az < 0) az += TAU;
  const turn = az / TAU;
  const cosNW = Math.cos(az - 1.75 * Math.PI);

  // Regional plain: Amazonis (NW) low, Tharsis side (SE) high.
  const far = smooth(20_000, 260_000, r);
  let plain = -900 - 1_600 * cosNW * far - 700 * Math.max(0, cosNW) * smooth(340_000, 900_000, r);
  let rock = 0.12;

  const toe = toeRadius(az, cosNW);
  const inside = toe - r; // >0 on the edifice

  // ---- plains: long swells and lobate lava-flow fronts
  if (inside < 9_000) {
    const wx = 900 * noise2(x / 5_000, z / 5_000, 21);
    const wz = 900 * noise2(x / 5_000, z / 5_000, 22);
    plain += 70 * band(26_000, fp) * noise2(x / 26_000, z / 26_000, 23);
    const f = noise2((x + wx) / 7_300, (z + wz) / 7_300, 24);
    plain += 16 * band(900, fp) * (smooth(-0.02, 0.02, f) + smooth(0.2, 0.23, f));

    // Aureole (Lycus Sulci): lobes of arcuate ridge-and-trough terrain.
    const out2 = -inside;
    const lobe =
      260_000 * smooth(-0.1, 0.9, cosNW) +
      70_000 * noisePeriodic(turn * 9, 1.5, 9, 31) +
      26_000 * noisePeriodic(turn * 31, 2.5, 31, 32) +
      70_000;
    const m = smooth(46_000, 74_000, out2) * (1 - smooth(lobe * 0.86, lobe + 9_000, out2));
    if (m > 0) {
      const bx = x + 9_000 * noise2(x / 34_000, z / 34_000, 33);
      const bz = z + 9_000 * noise2(x / 34_000, z / 34_000, 34);
      const br = Math.hypot(bx, bz);
      let ba = Math.atan2(bx, -bz) / TAU;
      if (ba < 0) ba += 1;
      const ridge = (lr: number, na: number, seed: number) => 1 - 2.1 * Math.abs(noisePeriodic(ba * na, br / lr, na, seed));
      const sulci = 0.6 * band(6_500, fp) * ridge(6_500, 120, 35) + 0.28 * band(2_700, fp) * ridge(2_700, 420, 36) + 0.12 * band(1_100, fp) * ridge(1_100, 1300, 37);
      plain += m * (260 + 900 * (sulci - 0.35));
      rock = Math.max(rock, m * 0.55);
    }
  }

  let h: number;
  if (inside < -6_000) {
    h = plain;
  } else {
    // ---- basal scarp (Olympus Rupes): 8 km high in the NW, ~6 km in the S/SE
    const Hs = 7_000 + 900 * cosNW + 500 * noisePeriodic(turn * 11, 4.5, 11, 41);
    const W = Hs / 0.665;
    const v0 = inside / W;
    const taper = v0 > -0.1 && v0 < 1.25 ? smooth(-0.1, 0.35, v0) * (1 - smooth(0.8, 1.25, v0)) : 0;
    let s = inside;
    if (taper > 0) {
      const arc = (TAU * r) / 1; // metres around the edifice at this radius
      const spur = (n: number, seed: number) =>
        band(arc / n, fp) * (0.42 - 1.6 * Math.abs(noisePeriodic(turn * n + 0.35 * noise2(x / 3_000, z / 3_000, seed + 5), v0 * 1.3 + 9.5, n, seed)));
      s += taper * (2_100 * spur(311, 42) + 950 * spur(787, 43) + 380 * spur(2_003, 44) + 130 * spur(5_501, 45));
    }
    const v = s / W;
    // Talus apron ~27 deg below, bedrock face ~38 deg above; linear beyond.
    const a = 0.785;
    const b = 1.2;
    let P: number;
    if (v < 0.35) P = a * v;
    else if (v > 0.6) P = a * 0.475 + b * (v - 0.475);
    else {
      const q = (v - 0.35) / 0.25;
      P = a * v + (b - a) * 0.25 * (q * q * q - 0.5 * q * q * q * q);
    }
    const base = -900 - 1_600 * cosNW * far;
    let face = base + Hs * P;
    if (taper > 0) {
      // Resistant lava strata: benches every ~230 m of elevation.
      const st = band(380, fp) * smooth(0.3, 0.6, v0) * taper;
      const lateral = turn * 90;
      face += st * 95 * noise2(face / 210, lateral, 46);
      // Bedrock crags and chutes; the talus below is far smoother.
      const crag = taper * (0.25 + smooth(0.3, 0.6, v0 + 0.25 * noise2(x / 2_600, z / 2_600, 49)));
      face += crag * 120 * band(1_150, fp) * (0.2 - Math.abs(noise2(x / 1_150, z / 1_150, 47)));
      face += crag * 62 * band(460, fp) * (0.2 - Math.abs(noise2(x / 460, z / 460, 48)));
      face += crag * 26 * band(180, fp) * noise2(x / 180, z / 180, 50);
    }

    // ---- shield flank
    const crestR = toe - W;
    const crestH = base + Hs;
    const u = (crestR - r) / (crestR - FLANK_TOP_R);
    let flank = crestH + (PLATEAU_ELEVATION - crestH) * flankRise(u);
    const onFlank = 1 - smooth(0.9, 1.02, u);
    if (onFlank > 0 && u > -0.4) {
      // Concentric flank terraces.
      flank += 55 * onFlank * noisePeriodic(turn * 9, r / 26_000, 9, 51);
      // Radial lava-flow lobes and channels, elongated downslope.
      const wob = 0.9 * noise2(x / 15_000, z / 15_000, 52);
      const lam = (n: number) => (TAU * r) / n;
      flank += onFlank * 26 * band(lam(420), fp) * noisePeriodic(turn * 420 + wob, r / 21_000, 420, 53);
      flank += onFlank * 13 * band(lam(1_250), fp) * noisePeriodic(turn * 1_250 + wob * 2, r / 9_000, 1_250, 54);
      const lv = noisePeriodic(turn * 2_900 + wob * 4, r / 5_200, 2_900, 55);
      flank += onFlank * 9 * band(lam(2_900), fp) * (smooth(-0.05, 0.05, lv) - 0.8 * smooth(0.28, 0.36, lv));
    }
    // Summit swell: brings the highest rim to 21,290 m.
    const t = x * AX + z * AZ;
    const p = -x * AZ + z * AX;
    const ds = Math.hypot(t - SUMMIT_T, p - SUMMIT_P);
    flank += (SUMMIT_ELEVATION - PLATEAU_ELEVATION) * Math.exp(-(ds * ds) / (2 * 6_500 * 6_500));

    const edifice = smin(face, flank, 420);
    h = inside > 9_000 ? edifice : smax(plain, edifice, 260);

    const onFace = smooth(-0.02, 0.12, v0) * (1 - smooth(1.0, 1.15, v0));
    rock = Math.max(rock * (1 - onFace), onFace * (0.55 + 0.45 * smooth(0.3, 0.6, v0)));
    const fr = smooth(1.0, 1.2, v0);
    rock = rock * (1 - fr) + fr * clamp01(0.42 + 0.7 * noise2(x / 6_000, z / 6_000, 56));

    // ---- caldera complex
    if (r < 60_000) {
      let floor = 1e9;
      const wall = 700 * noise2(x / 3_400, z / 3_400, 61) * band(3_400, fp) + 260 * noise2(x / 1_100, z / 1_100, 62) * band(1_100, fp) + 90 * noise2(x / 400, z / 400, 63) * band(400, fp);
      let nearest = 1e9;
      for (let i = 0; i < CALDERAS.length; i++) {
        const c = CALDERAS[i];
        const d = Math.hypot(t - c.t, p - c.p) + wall;
        const floorR = c.r - c.d / WALL_TAN;
        const e = d - floorR;
        // Floors sag slightly and carry concentric grabens near the margin.
        const g = c.r > 20_000 ? graben(x, z, d, d / floorR, fp) : 0;
        const hi = PLATEAU_ELEVATION - c.d + g + (e > 0 ? e * WALL_TAN : 0);
        floor = i === 0 ? hi : smin(floor, hi, 60);
        if (floor === hi || i === 0 || hi < floor + 80) nearest = Math.min(nearest, Math.abs(e - c.d / WALL_TAN / 2) / (c.d / WALL_TAN / 2));
      }
      // Wrinkle ridges on the ponded floor lavas.
      const wr = noise2(x / 5_200, z / 5_200, 64);
      floor += 42 * band(1_600, fp) * Math.max(0, 1 - 9 * Math.abs(wr));
      const inC = clamp01((h - floor) / 60);
      h = smin(h, floor, 50);
      // Walls are bare; floors are dusty lavas with patchy exposure.
      const onWall = 1 - smooth(0.82, 1.2, nearest + 0.35 * noise2(x / 1_700, z / 1_700, 67));
      const patch = clamp01(0.34 + 0.75 * noise2(x / 4_400, z / 4_400, 68) + 0.5 * noise2(x / 1_500, z / 1_500, 69));
      rock = rock * (1 - inC) + inC * patch;
      rock += onWall * (0.9 - rock);
    }
  }

  h += impactCraters(x, z, fp) * (1 - smooth(-3_000, 0, inside) * (1 - smooth(14_000, 17_000, inside)));

  // ---- hectometre fBm, handed over to the GPU micro terrain at 64 m
  const calm = r < 52_000 ? 0.35 : 1;
  h += calm * (0.5 + rock) * (
    9 * band(2_100, fp) * noise2(x / 2_100 + 5.2, z / 2_100 + 1.3, 71) +
    4.2 * band(830, fp) * noise2(x / 830 + 1.7, z / 830 + 9.2, 72) +
    2.0 * band(330, fp) * noise2(x / 330 + 8.3, z / 330 + 2.8, 73) +
    1.0 * band(131, fp) * noise2(x / 131 + 4.1, z / 131 + 7.7, 74)
  );
  rock = clamp01(rock + 0.35 * noise2(x / 1_300, z / 1_300, 75) * band(1_300, fp));

  out.h = h;
  out.rock = rock;
  return out;
}

