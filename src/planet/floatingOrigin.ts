/**
 * Floating origin.
 *
 * Planet coordinates are doubles: x = metres east, z = metres south of the
 * caldera centre, elevation = metres above datum. The scene is drawn relative to
 * an anchor that follows the camera, so every float32 the GPU sees near the
 * viewer is small. The vertical axis is rebased too: at 21 km a float32 step is
 * 2 mm, which would be visible jitter at a 1.7 m eye height.
 *
 * Anchors are snapped to CELL so terrain vertex offsets (multiples of 1/32 m)
 * stay exactly representable in float32 out to 500 km, which keeps shared patch
 * edges bit-identical and therefore crack free.
 */
export class FloatingOrigin {
  static readonly CELL = 16;

  x = 0;
  z = 0;
  /** True elevation (m above datum) that maps to scene y = 0. */
  elevation = 0;
  /**
   * Incremented on every rebase so dependents know to re-place themselves.
   * Must never go backwards: they compare it with the last version they saw.
   */
  version = 0;

  /** Rebases if the camera left the anchor cell. Returns true if it moved. */
  follow(camX: number, camZ: number, elevation: number): boolean {
    const c = FloatingOrigin.CELL;
    const movedXZ = Math.abs(camX - this.x) > c || Math.abs(camZ - this.z) > c;
    const movedY = Math.abs(elevation - this.elevation) > 4 * c;
    if (!movedXZ && !movedY && this.version > 0) return false;
    this.x = Math.round(camX / c) * c;
    this.z = Math.round(camZ / c) * c;
    this.elevation = Math.round(elevation / c) * c;
    this.version++;
    return true;
  }
}
