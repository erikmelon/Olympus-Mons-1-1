import type { MacroClipmap } from './MacroClipmap';
import { microHeight } from './micro';

/** CPU view of the rendered ground: macro spline plus micro displacement. */
export class Ground {
  private readonly s = { h: 0, rock: 0 };
  private readonly macro: MacroClipmap;

  constructor(macro: MacroClipmap) {
    this.macro = macro;
  }

  /** True elevation above datum (m). */
  height(x: number, z: number): number {
    const m = this.macro.sample(x, z, this.s);
    return m.h + microHeight(x, z, m.rock);
  }

  macroHeight(x: number, z: number): number {
    return this.macro.sample(x, z, this.s).h;
  }

  rock(x: number, z: number): number {
    return this.macro.sample(x, z, this.s).rock;
  }

  /** Slope (deg) of the ground averaged over `baseline` metres. */
  slope(x: number, z: number, baseline: number): number {
    const b = baseline / 2;
    const gx = (this.height(x + b, z) - this.height(x - b, z)) / baseline;
    const gz = (this.height(x, z + b) - this.height(x, z - b)) / baseline;
    return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
  }
}
