#!/usr/bin/env node
/**
 * Converts a NASA MOLA MEGDR 128 px/deg tile (raw .img) into the 16-bit PNG and
 * JSON sidecar that the app loads from public/.
 *
 *   npm run dem -- path/to/megt44n180hb.img
 *   npm run dem -- tile.img --west 214 --east 238 --south 10 --north 28
 *
 * Format, from the PDS label: 5632 lines x 11520 samples, signed 16-bit
 * big-endian metres above the areoid, simple cylindrical, east longitude.
 */
import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode } from 'fast-png';

const PPD = 128;
const LINES = 5632;
const SAMPLES = 11520;

const args = process.argv.slice(2);
const opt = { west: 214, east: 238, south: 10, north: 28, out: join(dirname(fileURLToPath(import.meta.url)), '..', 'public') };
let input = '';
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) {
    const k = args[i].slice(2);
    if (!(k in opt)) fail(`Unknown option --${k}`);
    opt[k] = k === 'out' ? args[++i] : Number(args[++i]);
  } else input = args[i];
}
function fail(m) {
  console.error(m);
  process.exit(1);
}
if (!input) fail('Usage: npm run dem -- megt44n180hb.img [--west 214 --east 238 --south 10 --north 28]');

const name = /megt(\d\d)([ns])(\d\d\d)h/i.exec(basename(input));
if (!name) fail('Expected a 128 px/deg topography tile named like megt44n180hb.img.');
const top = Number(name[1]) * (name[2].toLowerCase() === 'n' ? 1 : -1);
const left = Number(name[3]);
if (statSync(input).size !== LINES * SAMPLES * 2) fail(`Expected ${LINES * SAMPLES * 2} bytes; this is not a complete 128 px/deg tile.`);
if (opt.west < left || opt.east > left + SAMPLES / PPD || opt.north > top || opt.south < top - LINES / PPD) {
  fail(`Crop is outside this tile (${left}-${left + 90} E, ${top - 44}-${top} N).`);
}

const x0 = Math.round((opt.west - left) * PPD);
const y0 = Math.round((top - opt.north) * PPD);
const width = Math.round((opt.east - opt.west) * PPD);
const height = Math.round((opt.north - opt.south) * PPD);
const data = new Uint16Array(width * height);
const row = Buffer.alloc(width * 2);
const fd = openSync(input, 'r');
let min = Infinity;
let max = -Infinity;
for (let j = 0; j < height; j++) {
  readSync(fd, row, 0, row.length, ((y0 + j) * SAMPLES + x0) * 2);
  for (let i = 0; i < width; i++) {
    const h = row.readInt16BE(i * 2);
    min = Math.min(min, h);
    max = Math.max(max, h);
    data[j * width + i] = h + 32768;
  }
}
closeSync(fd);

mkdirSync(opt.out, { recursive: true });
writeFileSync(join(opt.out, 'mola_olympus.png'), encode({ width, height, data, depth: 16, channels: 1 }));
const { west, east, south, north } = opt;
writeFileSync(join(opt.out, 'mola_olympus.json'), `${JSON.stringify({ west, east, south, north, scale: 1, offset: -32768 }, null, 2)}\n`);
console.log(`${width}x${height}, ${min} to ${max} m -> ${join(opt.out, 'mola_olympus.png')}`);
if (max < 20_000) console.warn('Highest sample is below 20 km: is Olympus Mons (18.3 N, 226.8 E) inside this crop?');
