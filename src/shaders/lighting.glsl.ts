/** Sun shadows and surface response, shared by terrain, rocks and the rig. */
export const LIGHTING = /* glsl */ `
uniform sampler2DArray uSunVis;       // R: sun visibility now, G: ~40 min earlier
uniform sampler2D uShadow0;
uniform sampler2D uShadow1;
uniform mat4 uShadowMat0;
uniform mat4 uShadowMat1;

vec2 sunVisibilityAt(vec2 p, int k, float w) {
  vec2 uv = ((p - uMacroXf[k].xy) * uMacroXf[k].z + 0.5) / float(SIZE);
  vec2 a = texture(uSunVis, vec3(uv, float(k))).rg;
  if (w <= 0.0) return a;
  uv = ((p - uMacroXf[k + 1].xy) * uMacroXf[k + 1].z + 0.5) / float(SIZE);
  return mix(a, texture(uSunVis, vec3(uv, float(k + 1))).rg, w);
}

vec2 sunVisibility(vec2 p) {
  int k; float w;
  macroLevel(p, k, w);
  return sunVisibilityAt(p, k, w);
}

float cascade(sampler2D map, vec3 c, float bias) {
  vec2 texel = 1.0 / vec2(textureSize(map, 0));
  float lit = 0.0;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 q = c.xy + (vec2(i, j) - 0.5) * texel;
    lit += step(c.z - bias, texture(map, q).r);
  }
  return lit * 0.25;
}
// Cast shadows of rocks and the rig: 1 cm texels near, 9 cm out to 90 m.
float objectShadow(vec3 pos, vec3 n) {
  vec3 q = pos + n * 0.012;
  vec3 c = (uShadowMat0 * vec4(q, 1.0)).xyz;
  if (all(lessThan(abs(c.xy - 0.5), vec2(0.49)))) return cascade(uShadow0, c, 0.00002);
  c = (uShadowMat1 * vec4(pos + n * 0.08, 1.0)).xyz;
  if (all(lessThan(abs(c.xy - 0.5), vec2(0.49)))) return cascade(uShadow1, c, 0.0001);
  return 1.0;
}

// Lunar-Lambert (McEwen 1991): dusty regolith is flatter than Lambert.
vec3 shade(vec3 albedo, vec3 n, vec3 v, float elev, vec2 fromCam, float vis) {
  vec3 up = normalize(vec3(fromCam.x / MARS_R, 1.0, fromCam.y / MARS_R));
  float mu = dot(uSunDir, up);
  vec3 beam, sky;
  sunlight(elev, mu, beam, sky);
  float m0 = max(dot(n, uSunDir), 0.0);
  float mv = max(dot(n, v), 0.0);
  float brdf = mix(m0, 2.0 * m0 / max(m0 + mv, 1e-3), 0.3);
  vec3 direct = beam * brdf * vis;
  float hemi = 0.5 + 0.5 * dot(n, up);
  // Light bounced off surrounding ground keeps airless-looking shadows readable.
  vec3 bounce = GROUND_MEAN * (sky + beam * max(mu, 0.0)) * (0.10 + 0.9 * (1.0 - hemi));
  return albedo / PI * (direct + sky * hemi + bounce);
}
`;
