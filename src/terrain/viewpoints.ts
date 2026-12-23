import { DEG } from '../planet/constants';

/**
 * Finds the three preset viewpoints by reading the terrain itself, so they work
 * unchanged on the analytic field and on a real DEM.
 */

export type HeightFn = (x: number, z: number) => number;

export interface Viewpoint {
  x: number;
  z: number;
  /** Compass azimuth of the view direction (deg) and pitch (deg, + up). */
  azimuth: number;
  pitch: number;
  /** Local solar time (h) that lights this view well. */
  solarTime: number;
}

export interface Landmarks {
  /** Azimuth (rad) of the tallest scarp section in the north-west. */
  scarpAz: number;
  /** Radius of the scarp toe and crest along that azimuth (m). */
  toeR: number;
  crestR: number;
  scarpHeight: number;
  rimR: number;
  summit: { x: number; z: number; h: number };
}

const SW = 225 * DEG;
const at = (r: number, az: number) => ({ x: Math.sin(az) * r, z: -Math.cos(az) * r });

/** Steep run of ground along a ray, searched from the outside in. */
function findScarp(h: HeightFn, az: number) {
  const step = 500;
  const win = 3_000;
  const slope = (r: number) => {
    const a = at(r + win / 2, az);
    const b = at(r - win / 2, az);
    return (h(b.x, b.z) - h(a.x, a.z)) / win;
  };
  let best = { toeR: 300_000, crestR: 288_000, rise: 0 };
  for (let r = 420_000; r > 200_000; r -= step) {
    if (slope(r) < 0.2) continue;
    // Climb inward, bridging benches, until 5 km of ground stays gentle.
    let crest = r;
    let gentle = 0;
    for (let q = r; q > 180_000 && gentle < 5_000; q -= step) {
      if (slope(q) >= 0.2) {
        crest = q;
        gentle = 0;
      } else gentle += step;
    }
    const a = at(r, az);
    const b = at(crest, az);
    const rise = h(b.x, b.z) - h(a.x, a.z);
    if (rise > best.rise) best = { toeR: r, crestR: crest, rise };
    r = crest;
  }
  return best;
}

export function findLandmarks(h: HeightFn): Landmarks {
  let scarpAz = 315 * DEG;
  let s = findScarp(h, scarpAz);
  for (let deg = 300; deg <= 335; deg += 2.5) {
    const c = findScarp(h, deg * DEG);
    // Prefer height, but only a real cliff: the mean face must exceed 20 deg.
    if (c.rise > s.rise && c.rise / (c.toeR - c.crestR) > 0.36) {
      s = c;
      scarpAz = deg * DEG;
    }
  }
  // Highest ground around the caldera complex.
  let summit = { x: 0, z: 0, h: -Infinity };
  const scan = (cx: number, cz: number, half: number, step: number) => {
    for (let z = cz - half; z <= cz + half; z += step)
      for (let x = cx - half; x <= cx + half; x += step) {
        const v = h(x, z);
        if (v > summit.h) summit = { x, z, h: v };
      }
  };
  scan(0, 0, 90_000, 1_000);
  scan(summit.x, summit.z, 1_000, 50);
  // Caldera rim: walking in along SW, the lip of the first drop that is steep
  // locally and also falls > 1.2 km overall (so impact craters do not count).
  let rimR = 40_000;
  for (let r = 60_000; r > 15_000; r -= 100) {
    const a = at(r, SW);
    const b = at(r - 400, SW);
    const deep = at(r - 7_000, SW);
    const here = h(a.x, a.z);
    if (here - h(b.x, b.z) > 400 * 0.27 && here - h(deep.x, deep.z) > 1_200) {
      rimR = r;
      break;
    }
  }
  return { scarpAz, toeR: s.toeR, crestR: s.crestR, scarpHeight: s.rise, rimR, summit };
}

export type PresetId = 'approach' | 'flank' | 'rim';

/**
 * The spot on the caldera lip with the most open view down: smallest maximum
 * elevation angle of the ground ahead, on footing gentler than 14 deg.
 */
function openLip(h: HeightFn, rimR: number): number {
  let best = rimR;
  let lowest = Infinity;
  for (let r = rimR + 400; r > rimR - 900; r -= 8) {
    const a = at(r, SW);
    const b = at(r - 12, SW);
    const eye = h(a.x, a.z) + 1.7;
    if (Math.abs(h(b.x, b.z) - eye + 1.7) > 12 * 0.25) continue;
    let top = -Infinity;
    for (let d = 14; d < 6_000; d *= 1.18) {
      const q = at(r - d, SW);
      top = Math.max(top, (h(q.x, q.z) - eye) / d);
    }
    if (top < lowest) {
      lowest = top;
      best = r;
    }
  }
  return best;
}

export function presetViewpoints(m: Landmarks, h: HeightFn): Record<PresetId, Viewpoint> {
  return {
    approach: { ...at(m.toeR + 18_000, m.scarpAz), azimuth: (m.scarpAz / DEG + 180) % 360, pitch: 4, solarTime: 16.2 },
    // Across the slope and slightly downhill, so the tilt of the ground shows.
    flank: { ...at((m.crestR + m.rimR) / 2, m.scarpAz), azimuth: (m.scarpAz / DEG + 303) % 360, pitch: -1, solarTime: 9.6 },
    rim: { ...at(openLip(h, m.rimR), SW), azimuth: 45, pitch: -7, solarTime: 14.6 },
  };
}
