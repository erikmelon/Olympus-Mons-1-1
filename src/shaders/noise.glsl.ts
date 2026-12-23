/** GLSL twin of terrain/noise.ts, with analytic derivatives. */
export const NOISE = /* glsl */ `
uint hash2(ivec2 c, uint seed) {
  uint h = (uint(c.x) * 0x27d4eb2du) ^ (uint(c.y) * 0x165667b1u) ^ (seed * 0x9e3779b9u);
  h ^= h >> 15; h *= 0x85ebca6bu;
  h ^= h >> 13; h *= 0xc2b2ae35u;
  h ^= h >> 16;
  return h;
}
vec2 latticeGrad(ivec2 c, uint seed) {
  uint h = hash2(c, seed);
  return vec2(float(h & 0xffffu), float(h >> 16)) / 32767.5 - 1.0;
}
// Returns (value, d/dx, d/dy) at integer cell c plus fraction f.
vec3 noised(ivec2 c, vec2 f, uint seed) {
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = latticeGrad(c, seed);
  vec2 gb = latticeGrad(c + ivec2(1, 0), seed);
  vec2 gc = latticeGrad(c + ivec2(0, 1), seed);
  vec2 gd = latticeGrad(c + ivec2(1, 1), seed);
  float a = dot(ga, f);
  float b = dot(gb, f - vec2(1.0, 0.0));
  float e = dot(gc, f - vec2(0.0, 1.0));
  float d = dot(gd, f - vec2(1.0, 1.0));
  float k = a - b - e + d;
  return vec3(a + u.x * (b - a) + u.y * (e - a) + u.x * u.y * k,
              ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
              + du * (u.yx * k + vec2(b, e) - a));
}
`;
