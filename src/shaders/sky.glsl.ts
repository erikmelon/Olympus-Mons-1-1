import { ATMOSPHERE } from './atmosphere.glsl';
import { COMMON } from './common.glsl';

export const skyVertex = /* glsl */ `
uniform mat4 uInvViewProj;
out vec3 vDir;
void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec4 a = uInvViewProj * vec4(position.xy, 0.5, 1.0);
  vDir = a.xyz / a.w;
}
`;

export const skyFragment = /* glsl */ `
${COMMON}
${ATMOSPHERE}
uniform float uPixelAngle;
in vec3 vDir;
out vec4 outColor;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 d = normalize(vDir);
  float h2 = max(1.0 - d.y * d.y, 1e-6);
  // Path in the paraxial frame used by the terrain: z(t) = z0 + t*dy + t^2*h2/2R.
  float k = h2 / (2.0 * MARS_R);
  float zb = Z_TOP;
  float L = (-d.y + sqrt(d.y * d.y + 4.0 * k * (Z_TOP - uCamElev))) / (2.0 * k);
  float floorZ = -3000.0;
  float disc = d.y * d.y - 4.0 * k * (uCamElev - floorZ);
  bool ground = d.y < 0.0 && disc > 0.0;
  if (ground) { L = (-d.y - sqrt(disc)) / (2.0 * k); zb = floorZ; }

  float mu = dot(d, uSunDir);
  vec3 T;
  vec3 c = inscatter(uCamElev, zb, L, d.xz, mu, 18, T);

  if (ground) {
    vec2 off = d.xz * L / MARS_R;
    float m = dot(uSunDir, normalize(vec3(off.x, 1.0, off.y)));
    vec3 beam, sky;
    sunlight(floorZ, m, beam, sky);
    c += T * GROUND_MEAN / PI * (beam * max(m, 0.0) + sky);
  } else {
    // Solar disc, 0.35 deg across, with limb darkening.
    float ang = 2.0 * asin(min(0.5 * length(d - uSunDir), 1.0));
    float edge = 1.0 - smoothstep(SUN_RADIUS - 0.5 * uPixelAngle, SUN_RADIUS + 0.5 * uPixelAngle, ang);
    if (edge > 0.0) {
      float limb = 0.4 + 0.6 * sqrt(max(1.0 - pow(ang / SUN_RADIUS, 2.0), 0.0));
      c += T * edge * limb * SUN_E / (PI * SUN_RADIUS * SUN_RADIUS);
    }
    // Stars, only once the sun is well down.
    float night = 1.0 - smoothstep(-0.25, -0.08, uSunDir.y);
    if (night > 0.0) {
      vec3 q = d * 260.0;
      vec3 cell = floor(q);
      float r = hash13(cell);
      if (r > 0.9975) c += T * night * 0.0016 * pow((r - 0.9975) * 400.0, 4.0) * exp(-14.0 * dot(fract(q) - 0.5, fract(q) - 0.5));
    }
  }
  outColor = vec4(displayTransform(c, gl_FragCoord.xy), 1.0);
}
`;
