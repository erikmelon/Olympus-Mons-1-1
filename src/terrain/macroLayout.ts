/** Macro clipmap layout, shared by worker, CPU sampler and shaders. */
export const LEVELS = 8;
export const SIZE = 1024;
/** Texel spacing of the finest level (m); each level doubles it. */
export const BASE_SPACING = 16;
/** Cross-fade to the next level, as a fraction of the level's half extent. */
export const BLEND_START = 0.72;
export const BLEND_END = 0.86;
/** Recentre once the camera is this far off centre (fraction of half extent). */
export const RECENTRE = 0.06;

export const levelSpacing = (k: number) => BASE_SPACING * 2 ** k;
export const levelHalfExtent = (k: number) => (levelSpacing(k) * SIZE) / 2;
