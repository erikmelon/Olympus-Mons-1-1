import { MARS_RADIUS, SCALE_HEIGHT } from '../planet/constants';

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Uniforms shared by every material in the scene (see scene/uniforms.ts). */
export const COMMON = /* glsl */ `
#define PI 3.141592653589793
const float MARS_R = ${f(MARS_RADIUS)};
const float SCALE_H = ${f(SCALE_HEIGHT)};

uniform vec3 uCam;          // camera, scene space (floating origin)
uniform float uCamElev;     // true camera elevation above datum (m)
uniform float uAnchorElev;  // true elevation of scene y = 0 (m)
uniform float uVE;          // vertical exaggeration
uniform vec3 uSunDir;       // toward the sun, in the camera's local frame
uniform float uExposure;

float curvatureDrop(vec2 fromCam) { return dot(fromCam, fromCam) / (2.0 * MARS_R); }

float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// Extended Reinhard on exposed radiance, then the sRGB transfer curve.
vec3 displayTransform(vec3 c, vec2 px) {
  c *= uExposure;
  c = c * (1.0 + c / 9.0) / (1.0 + c);
  c = mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  return c + (ign(px) - 0.5) / 255.0; // dither: the sky gradient bands otherwise
}
`;
