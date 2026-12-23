import { decode } from 'fast-png';
import { fromArrayBuffer } from 'geotiff';
import { DEG, MARS_RADIUS, OLYMPUS_LAT, OLYMPUS_LON_E } from '../planet/constants';

/** A north-up, equirectangular (degrees) elevation grid in metres above datum. */
export interface Dem {
  width: number;
  height: number;
  /** Pixel-edge bounds, planetocentric degrees, east-positive longitude. */
  west: number;
  east: number;
  south: number;
  north: number;
  data: Float32Array;
  source: string;
}

/** Contents of the optional `mola_olympus.json` sidecar. */
export interface DemSidecar {
  west?: number;
  east?: number;
  south?: number;
  north?: number;
  /** elevation (m) = sample * scale + offset */
  scale?: number;
  offset?: number;
}

/** Defaults match `npm run dem`: 24x18 deg around the caldera, h + 32768. */
export const DEFAULT_SIDECAR: Required<DemSidecar> = {
  west: 214,
  east: 238,
  south: 10,
  north: 28,
  scale: 1,
  offset: -32768,
};

export function decodePngDem(bytes: Uint8Array, meta: DemSidecar = {}, source = 'PNG'): Dem {
  const png = decode(bytes);
  if (png.depth !== 16) {
    throw new Error(`${source} is ${png.depth}-bit. A 16-bit grayscale PNG is required; 8 bits would quantise the relief into ~90 m steps.`);
  }
  const m = { ...DEFAULT_SIDECAR, ...meta };
  const data = new Float32Array(png.width * png.height);
  for (let i = 0; i < data.length; i++) data[i] = png.data[i * png.channels] * m.scale + m.offset;
  return { width: png.width, height: png.height, west: m.west, east: m.east, south: m.south, north: m.north, data, source };
}

export async function decodeTiffDem(buffer: ArrayBuffer, meta: DemSidecar = {}, source = 'GeoTIFF'): Promise<Dem> {
  const image = await (await fromArrayBuffer(buffer)).getImage();
  const raster = (await image.readRasters({ interleave: true, samples: [0] })) as unknown as ArrayLike<number>;
  let bounds: Partial<DemSidecar> = {};
  try {
    const [west, south, east, north] = image.getBoundingBox();
    if (Math.abs(west) <= 360 && Math.abs(north) <= 90) bounds = { west, south, east, north };
  } catch {
    // No geotransform: the sidecar or the defaults supply the bounds.
  }
  const m = { ...DEFAULT_SIDECAR, scale: 1, offset: 0, ...bounds, ...meta };
  const data = new Float32Array(raster.length);
  for (let i = 0; i < data.length; i++) data[i] = raster[i] * m.scale + m.offset;
  return { width: image.getWidth(), height: image.getHeight(), west: m.west, east: m.east, south: m.south, north: m.north, data, source };
}

async function fetchBinary(url: string): Promise<ArrayBuffer | null> {
  const res = await fetch(url).catch(() => null);
  // Dev servers answer unknown paths with index.html and status 200.
  if (!res?.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return null;
  return res.arrayBuffer();
}

/** Loads public/mola_olympus.{png,tif}. Resolves to null if neither exists. */
export async function loadDem(base = import.meta.env.BASE_URL): Promise<Dem | null> {
  const [png, tif, side] = await Promise.all([
    fetchBinary(`${base}mola_olympus.png`),
    fetchBinary(`${base}mola_olympus.tif`),
    fetchBinary(`${base}mola_olympus.json`),
  ]);
  if (!png && !tif) return null;
  const meta: DemSidecar = side ? JSON.parse(new TextDecoder().decode(side)) : {};
  if (png) return decodePngDem(new Uint8Array(png), meta, 'mola_olympus.png');
  return decodeTiffDem(tif!, meta, 'mola_olympus.tif');
}

const SIN0 = Math.sin(OLYMPUS_LAT * DEG);
const COS0 = Math.cos(OLYMPUS_LAT * DEG);

/** Inverse azimuthal-equidistant projection about the caldera centre. */
export function planetToLatLon(x: number, z: number): { lat: number; lon: number } {
  const rho = Math.hypot(x, z);
  if (rho < 1e-6) return { lat: OLYMPUS_LAT, lon: OLYMPUS_LON_E };
  const c = rho / MARS_RADIUS;
  const sc = Math.sin(c);
  const cc = Math.cos(c);
  const north = -z;
  return {
    lat: Math.asin(cc * SIN0 + (north * sc * COS0) / rho) / DEG,
    lon: OLYMPUS_LON_E + Math.atan2(x * sc, rho * COS0 * cc - north * SIN0 * sc) / DEG,
  };
}

const cr = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** Catmull-Rom sample of the DEM; edges are clamped. */
export function sampleDem(dem: Dem, x: number, z: number): number {
  const { lat, lon } = planetToLatLon(x, z);
  const { width: w, height: h, data } = dem;
  const u = ((lon - dem.west) / (dem.east - dem.west)) * w - 0.5;
  const v = ((dem.north - lat) / (dem.north - dem.south)) * h - 0.5;
  const uc = Math.min(Math.max(u, 0), w - 1);
  const vc = Math.min(Math.max(v, 0), h - 1);
  const iu = Math.floor(uc);
  const iv = Math.floor(vc);
  const fu = uc - iu;
  const fv = vc - iv;
  const row = (j: number) => {
    const o = Math.min(Math.max(iv + j, 0), h - 1) * w;
    const c = (i: number) => data[o + Math.min(Math.max(iu + i, 0), w - 1)];
    return cr(c(-1), c(0), c(1), c(2), fu);
  };
  return cr(row(-1), row(0), row(1), row(2), fv);
}
