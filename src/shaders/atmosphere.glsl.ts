import {
  BETA_DUST, BETA_GAS, CONRATH_NU, BETA_HAZE, DUST_ALBEDO, DUST_DOWN, DUST_FORWARD, G_BROAD, G_FORWARD, Z_MIN, Z_TOP,
} from '../atmosphere/model';
import { SOLAR_IRRADIANCE_REL, SUN_ANGULAR_DIAMETER_DEG } from '../planet/constants';

const e = (n: number) => n.toExponential(6);
const v3 = (a: readonly number[]) => `vec3(${a.map(e).join(', ')})`;

/** Single scattering through dust, CO2 and haze, with a diffuse source term. */
export const ATMOSPHERE = /* glsl */ `
uniform sampler2D uColumns;
const float BETA_D = ${e(BETA_DUST)};
const vec3 BETA_G = ${v3(BETA_GAS)};
const vec3 BETA_H = ${v3(BETA_HAZE)};
const vec3 DUST_W = ${v3(DUST_ALBEDO)};
const vec3 DUST_FWD = ${v3(DUST_FORWARD)};
const vec3 DUST_DOWN = ${v3(DUST_DOWN)};
const float CONRATH_NU = ${e(CONRATH_NU)};
const float SUN_E = ${e(SOLAR_IRRADIANCE_REL)};
const float SUN_RADIUS = ${e((SUN_ANGULAR_DIAMETER_DEG / 2) * (Math.PI / 180))};
const float Z_MIN = ${e(Z_MIN)};
const float Z_TOP = ${e(Z_TOP)};
const vec3 GROUND_MEAN = vec3(0.29, 0.145, 0.065);

vec3 densities(float z) {
  float q = z / SCALE_H;
  return vec3(exp(-q + CONRATH_NU * (1.0 - exp(min(q, 8.0)))), exp(-q), exp(-z / 26000.0));
}
vec3 columns(float z, float mu) {
  vec2 uv = vec2(0.5 + 0.5 * sign(mu) * sqrt(abs(mu)), sqrt(clamp((z - Z_MIN) / (Z_TOP - Z_MIN), 0.0, 1.0)));
  uv = (uv * vec2(255.0, 63.0) + 0.5) / vec2(256.0, 64.0);
  return exp(texture(uColumns, uv).rgb);
}
float softMu(float mu) { return 0.5 * (mu + sqrt(mu * mu + 0.006)); }

// Beam and sky irradiance (per unit cos) reaching altitude z.
void sunlight(float z, float mu, out vec3 beam, out vec3 sky) {
  vec3 c = columns(z, mu);
  vec3 tr = BETA_G * c.y + BETA_H * c.z;
  beam = SUN_E * exp(-BETA_D * c.x - tr);
  sky = SUN_E * softMu(mu) * (exp(-BETA_D * c.x * (1.0 - DUST_DOWN) - 0.5 * tr) - beam / SUN_E);
}

float hg(float g, float mu) {
  float k = 1.0 + g * g - 2.0 * g * mu;
  return (1.0 - g * g) / (4.0 * PI * k * sqrt(k));
}

/**
 * Light scattered into a path of length L that leaves the camera (altitude za)
 * along horizontal direction h and ends at altitude zb, sagging by curvature.
 */
vec3 inscatter(float za, float zb, float L, vec2 h, float muView, int steps, out vec3 T) {
  vec3 phaseD = mix(vec3(hg(${e(G_BROAD)}, muView)), vec3(hg(${e(G_FORWARD)}, muView)), DUST_FWD) * DUST_W;
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + muView * muView);
  float phaseH = hg(0.3, muView);
  vec3 sum = vec3(0.0);
  T = vec3(1.0);
  float prev = 0.0;
  float sagK = dot(h, h) * L * L / (2.0 * MARS_R);
  for (int i = 1; i <= steps; i++) {
    float s = float(i) / float(steps);
    s *= s;
    float m = 0.5 * (s + prev);
    float ds = (s - prev) * L;
    prev = s;
    float z = max(mix(za, zb, m) - m * (1.0 - m) * sagK, Z_MIN);
    vec3 rho = densities(z);
    vec3 bg = BETA_G * rho.y, bh = BETA_H * rho.z;
    float bd = BETA_D * rho.x;
    vec3 ext = bd + bg + bh;
    vec2 off = h * (m * L) / MARS_R;
    float mu = dot(uSunDir, normalize(vec3(off.x, 1.0, off.y)));
    vec3 c = columns(z, mu);
    vec3 tr = BETA_G * c.y + BETA_H * c.z;
    // Forward-scattered light stays in the beam: scale dust extinction down.
    vec3 sun = SUN_E * exp(-BETA_D * c.x * (1.0 - DUST_W * DUST_FWD * ${e(G_FORWARD * G_FORWARD)}) - tr);
    vec3 beam = SUN_E * exp(-BETA_D * c.x - tr);
    vec3 diffuse = softMu(mu) * (SUN_E * exp(-BETA_D * c.x * (1.0 - DUST_DOWN) - 0.5 * tr) - beam);
    vec3 up = GROUND_MEAN * (diffuse + beam * max(mu, 0.0));
    vec3 src = sun * (bd * phaseD + bg * phaseR + bh * phaseH) + (diffuse * DUST_W * DUST_W + 1.6 * up) * (bd * DUST_W + bg + bh) / (4.0 * PI);
    vec3 st = exp(-ext * ds);
    sum += T * src * (1.0 - st) / max(ext, vec3(1e-12));
    T *= st;
  }
  return sum;
}

/** Aerial perspective between the camera and a surface point. */
vec3 applyAir(vec3 radiance, vec3 toPoint, float elev) {
  float L = length(toPoint);
  vec3 v = toPoint / L;
  vec3 T;
  // The air is uniform over short paths: one step there, up to five far away.
  int steps = L < 1500.0 ? 1 : L < 9000.0 ? 2 : L < 45000.0 ? 4 : 5;
  vec3 s = inscatter(uCamElev, elev, L, v.xz, dot(v, uSunDir), steps, T);
  return radiance * T + s;
}
`;
