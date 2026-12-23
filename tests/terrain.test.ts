import { encode } from 'fast-png';
import { writeArrayBuffer } from 'geotiff';
import { describe, expect, it } from 'vitest';
import { DEG, OLYMPUS_LAT, OLYMPUS_LON_E, SUMMIT_ELEVATION, horizonDistance, pressureAt } from '../src/planet/constants';
import { DEFAULT_SIDECAR, decodePngDem, decodeTiffDem, planetToLatLon, sampleDem } from '../src/terrain/dem';
import { CALDERAS, axisToPlanet, sampleOlympus } from '../src/terrain/olympus';
import { findLandmarks, presetViewpoints } from '../src/terrain/viewpoints';

const h = (x: number, z: number) => sampleOlympus(x, z).h;
const smoothH = (x: number, z: number) => sampleOlympus(x, z, 500).h;
const polar = (r: number, azDeg: number) => [Math.sin(azDeg * DEG) * r, -Math.cos(azDeg * DEG) * r] as const;
const marks = findLandmarks(smoothH);
const views = presetViewpoints(marks, h);

describe('analytic edifice', () => {
  it('summit is 21,290 m', () => {
    console.log('landmarks', marks);
    const m = findLandmarks(h);
    console.log('full-res summit', m.summit.h);
    expect(Math.abs(m.summit.h - SUMMIT_ELEVATION)).toBeLessThan(15);
  });

  it('is ~600 km wide with a 6-8 km scarp at 25-40 deg on every side', () => {
    const widths: number[] = [];
    for (let az = 0; az < 360; az += 5) {
      let steep = 0;
      let toe = 0;
      let crest = 0;
      for (let r = 345_000; r > 240_000; r -= 250) {
        const s = (smoothH(...polar(r - 250, az)) - smoothH(...polar(r + 250, az))) / 500;
        if (s > Math.tan(20 * DEG)) {
          if (!toe) toe = r;
          crest = r;
          steep++;
        } else if (toe && crest - r > 3_000) break; // past the crest; ignore craters on the flank
      }
      expect(steep).toBeGreaterThan(8);
      const rise = smoothH(...polar(crest - 1000, az)) - smoothH(...polar(toe + 1500, az));
      const mean = Math.atan(rise / (toe - crest + 2500)) / DEG;
      widths.push(toe);
      expect(rise, `rise at az ${az}`).toBeGreaterThan(5_700);
      expect(rise, `rise at az ${az}`).toBeLessThan(8_600);
      expect(mean, `slope at az ${az}`).toBeGreaterThan(24);
      expect(mean, `slope at az ${az}`).toBeLessThan(40);
    }
    const width = (2 * widths.reduce((a, b) => a + b)) / widths.length;
    console.log('mean width km', width / 1000, 'NW scarp', marks.scarpHeight);
    expect(width).toBeGreaterThan(580_000);
    expect(width).toBeLessThan(620_000);
  });

  it('flank slopes ~5 deg at mid-flank', () => {
    const r = (marks.crestR + marks.rimR) / 2;
    const slopes: number[] = [];
    for (let az = 0; az < 360; az += 4) slopes.push(Math.atan((h(...polar(r - 10_000, az)) - h(...polar(r + 10_000, az))) / 20_000) / DEG);
    const mean = slopes.reduce((a, b) => a + b) / slopes.length;
    const whole = Math.atan((h(...polar(47_000, 315)) - h(...polar(marks.crestR, 315))) / (marks.crestR - 47_000)) / DEG;
    console.log('mid-flank slope', mean, 'crest-to-plateau average', whole);
    expect(mean).toBeGreaterThan(4.5);
    expect(mean).toBeLessThan(6);
  });

  it('caldera complex is 65 x 80 km and 3.2 km deep', () => {
    let min = Infinity;
    const ext = { t: [0, 0], p: [0, 0] };
    for (let t = -50_000; t <= 50_000; t += 250)
      for (let p = -45_000; p <= 45_000; p += 250) {
        const q = axisToPlanet(t, p);
        if (Math.hypot(q.x, q.z) > 47_000) continue; // the outer flank drops below the rim too
        const e = h(q.x, q.z);
        min = Math.min(min, e);
        if (e < 20_950) {
          ext.t = [Math.min(ext.t[0], t), Math.max(ext.t[1], t)];
          ext.p = [Math.min(ext.p[0], p), Math.max(ext.p[1], p)];
        }
      }
    const L = ext.t[1] - ext.t[0];
    const W = ext.p[1] - ext.p[0];
    console.log('caldera', L, W, 'floor', min, 'max depth', marks.summit.h - min);
    expect(CALDERAS).toHaveLength(6);
    expect(Math.abs(L - 80_000)).toBeLessThan(4_000);
    expect(Math.abs(W - 65_000)).toBeLessThan(4_000);
    expect(marks.summit.h - min).toBeGreaterThan(3_000);
    expect(marks.summit.h - min).toBeLessThan(3_450);
  });
});

describe('telemetry physics at the presets', () => {
  it('pressure and horizon', () => {
    const rows = Object.entries(views).map(([id, v]) => {
      const e = h(v.x, v.z);
      return { id, elevation: Math.round(e), pressure: +pressureAt(e).toFixed(1), horizonKm: +(horizonDistance(e + 1.7) / 1000).toFixed(1) };
    });
    console.table(rows);
    expect(rows[0].pressure).toBeGreaterThan(570);
    expect(rows[0].pressure).toBeLessThan(640);
    expect(rows[2].pressure).toBeGreaterThan(30);
    expect(rows[2].pressure).toBeLessThan(72);
    expect(horizonDistance(1.7)).toBeCloseTo(3394.7, 0);
    expect(horizonDistance(21_290) / 1000).toBeCloseTo(380.5, 0);
  });
});

describe('DEM pipeline', () => {
  it('projection keeps true distance from the caldera centre', () => {
    const { lat, lon } = planetToLatLon(200_000, -150_000);
    const a = OLYMPUS_LAT * DEG;
    const c = Math.acos(Math.sin(a) * Math.sin(lat * DEG) + Math.cos(a) * Math.cos(lat * DEG) * Math.cos((lon - OLYMPUS_LON_E) * DEG));
    expect(c * 3_389_500).toBeCloseTo(250_000, 0);
  });

  it('round-trips a 16-bit PNG in the documented encoding', async () => {
    const m = DEFAULT_SIDECAR;
    const ppd = 32;
    const w = (m.east - m.west) * ppd;
    const ht = (m.north - m.south) * ppd;
    const data = new Uint16Array(w * ht);
    const elev = (lat: number, lon: number) => 1000 * Math.sin(lat / 2) + 800 * Math.cos(lon / 3) - 1500;
    for (let j = 0; j < ht; j++) for (let i = 0; i < w; i++) data[j * w + i] = Math.round(elev(m.north - (j + 0.5) / ppd, m.west + (i + 0.5) / ppd)) + 32768;
    const dem = decodePngDem(encode({ width: w, height: ht, data, depth: 16, channels: 1 }));
    for (const [x, z] of [[0, 0], [123_456, -98_765], [-250_000, 140_000]]) {
      const { lat, lon } = planetToLatLon(x, z);
      expect(Math.abs(sampleDem(dem, x, z) - elev(lat, lon))).toBeLessThan(1.5);
    }
    // The same grid as GeoTIFF, bounds taken from its geotransform.
    const f = new Float32Array(data.length);
    for (let i = 0; i < f.length; i++) f[i] = data[i] - 32768;
    const tif = await decodeTiffDem(
      (await writeArrayBuffer(f, {
        width: w,
        height: ht,
        ModelPixelScale: [1 / ppd, 1 / ppd, 0],
        ModelTiepoint: [0, 0, 0, m.west, m.north, 0],
        GeographicTypeGeoKey: 4326,
        GTModelTypeGeoKey: 2,
      })) as ArrayBuffer,
    );
    expect([tif.west, tif.north, tif.width]).toEqual([m.west, m.north, w]);
    expect(sampleDem(tif, 123_456, -98_765)).toBeCloseTo(sampleDem(dem, 123_456, -98_765), 1);
    expect(() => decodePngDem(encode({ width: 2, height: 2, data: new Uint8Array(4), depth: 8, channels: 1 }))).toThrow(/16-bit/);
  });
});
