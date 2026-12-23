/** Planetary constants. 1 scene unit = 1 metre everywhere. */

/** Mars mean radius (m). */
export const MARS_RADIUS = 3_389_500;

/** Summit elevation above the MOLA areoid datum (m). */
export const SUMMIT_ELEVATION = 21_290;

/** Elevation of the Amazonis-side plain at the foot of the NW scarp (m). */
export const NW_PLAIN_ELEVATION = -2_500;

/** Atmospheric pressure scale height (m). */
export const SCALE_HEIGHT = 10_800;

/**
 * Surface pressure at the NW plain (Pa).
 *
 * The brief asks for ~600 Pa at the base, 30-72 Pa at the summit and
 * H = 10.8 km. Those three agree only if 600 Pa is anchored at the *base plain*
 * (-2.5 km), not at the datum: 600 * exp(-23790 / 10800) = 66 Pa. Anchoring at
 * the datum would give 84 Pa on the summit.
 */
export const BASE_PRESSURE = 600;

/** Mars semi-major axis (AU), solar irradiance relative to Earth. */
export const MARS_AU = 1.52;
export const SOLAR_IRRADIANCE_REL = 1 / (MARS_AU * MARS_AU); // 0.433

/** Solar angular diameter seen from Mars (degrees). */
export const SUN_ANGULAR_DIAMETER_DEG = 0.35;

/**
 * Caldera-complex centre, planetocentric degrees; origin of (x, z). Measured
 * from MOLA MEGDR as the centroid of the summit depression. The mountain as a
 * whole is centred about 40 km further west-north-west.
 */
export const OLYMPUS_LAT = 18.34;
export const OLYMPUS_LON_E = 226.82;

/** Standing human eye height (m). */
export const EYE_HEIGHT = 1.7;

export const DEG = Math.PI / 180;

/** Barometric formula, isothermal, P in Pa for elevation in m above datum. */
export function pressureAt(elevation: number): number {
  return BASE_PRESSURE * Math.exp(-(elevation - NW_PLAIN_ELEVATION) / SCALE_HEIGHT);
}

/** Exact line-of-sight distance to the horizon of a sphere, h m above it. */
export function horizonDistance(heightAboveSurface: number): number {
  const h = Math.max(0, heightAboveSurface);
  return Math.sqrt(2 * MARS_RADIUS * h + h * h);
}

/** Paraxial spherical horizon drop (m) at horizontal distance d (m). */
export function curvatureDrop(d: number): number {
  return (d * d) / (2 * MARS_RADIUS);
}
