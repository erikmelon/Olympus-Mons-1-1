import { sampleDem, type Dem } from './dem';
import { noise2 } from './noise';
import { sampleOlympus, type TerrainSample } from './olympus';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * DEM terrain. MOLA resolves ~460 m, so features between there and the 64 m
 * hand-over to the micro terrain are filled with slope-scaled fBm.
 */
function sampleFromDem(dem: Dem, x: number, z: number, fp: number, out: TerrainSample): TerrainSample {
  const e = 460;
  const h = sampleDem(dem, x, z);
  const gx = (sampleDem(dem, x + e, z) - h) / e;
  const gz = (sampleDem(dem, x, z + e) - h) / e;
  const slope = Math.hypot(gx, gz);
  const band = (l: number) => (fp <= 0 ? 1 : 1 - smooth(0.22, 0.45, fp / l));
  const rock = clamp01(0.15 + smooth(0.08, 0.45, slope) * 0.8 + 0.4 * noise2(x / 1_300, z / 1_300, 75) * band(1_300));
  const amp = 0.5 + 3 * smooth(0.05, 0.5, slope);
  out.h =
    h +
    amp *
      (5 * band(520) * noise2(x / 520, z / 520, 72) +
        2.4 * band(260) * noise2(x / 260, z / 260, 73) +
        1.1 * band(131) * noise2(x / 131, z / 131, 74));
  out.rock = rock;
  return out;
}

export function sampleTerrain(dem: Dem | null, x: number, z: number, fp: number, out: TerrainSample): TerrainSample {
  return dem ? sampleFromDem(dem, x, z, fp, out) : sampleOlympus(x, z, fp, out);
}
