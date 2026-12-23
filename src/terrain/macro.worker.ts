import type { Dem } from './dem';
import { sampleTerrain } from './heightSource';
import type { TerrainSample } from './olympus';

/** Fills one clipmap level. Heights are stored relative to `ref` in float32. */
export interface MacroJob {
  id: number;
  level: number;
  size: number;
  spacing: number;
  /** Planet coordinates of texel (0, 0) in m (doubles). */
  x0: number;
  z0: number;
  /** Reference elevation at which float32 precision is best. */
  refX: number;
  refZ: number;
}
export interface MacroResult extends MacroJob {
  ref: number;
  data: Float32Array;
}
export type WorkerIn = { type: 'dem'; dem: Dem } | { type: 'job'; job: MacroJob };

let dem: Dem | null = null;

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  if (e.data.type === 'dem') {
    dem = e.data.dem;
    return;
  }
  const job = e.data.job;
  const { size, spacing, x0, z0 } = job;
  const s: TerrainSample = { h: 0, rock: 0 };
  const ref = Math.round(sampleTerrain(dem, job.refX, job.refZ, spacing, s).h);
  const data = new Float32Array(size * size * 2);
  let o = 0;
  for (let j = 0; j < size; j++) {
    const z = z0 + j * spacing;
    for (let i = 0; i < size; i++) {
      sampleTerrain(dem, x0 + i * spacing, z, spacing, s);
      data[o++] = s.h - ref;
      data[o++] = s.rock;
    }
  }
  const result: MacroResult = { ...job, ref, data };
  self.postMessage(result, { transfer: [data.buffer] });
};
