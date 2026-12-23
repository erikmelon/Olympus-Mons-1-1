import { ATMOSPHERE } from './atmosphere.glsl';
import { COMMON } from './common.glsl';
import { LIGHTING } from './lighting.glsl';
import { MACRO } from './terrainField.glsl';

/** Rocks and the reference rig: same light, shadows and air as the terrain. */
export const objectVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uCam;
out vec3 vPos;
out vec3 vNormalS;
out vec3 vObj;
out vec3 vTint;
void main() {
  mat4 m = modelMatrix;
  vTint = vec3(1.0);
#ifdef USE_INSTANCING
  m = modelMatrix * instanceMatrix;
  // Multipliers are whole numbers per 16 m, so the hash survives a rebase.
  vTint = vec3(fract(instanceMatrix[3].x * 7.125 + instanceMatrix[3].z * 3.75));
#endif
#ifdef USE_COLOR
  vTint = color;
#endif
  vec3 local = position;
#ifdef TIER_RADIUS
  float keep = TIER_RADIUS * (0.4 + 0.55 * fract(vTint.x * 57.31));
  local *= 1.0 - smoothstep(keep * 0.85, keep, distance(m[3].xz, uCam.xz));
#endif
  vec4 w = m * vec4(local, 1.0);
  vec2 d = w.xz - uCam.xz;
  w.y -= dot(d, d) / (2.0 * 3389500.0);
  vPos = w.xyz;
  vObj = position * length(m[0].xyz);
  mat3 r = mat3(m);
  vNormalS = r * (normal / vec3(dot(r[0], r[0]), dot(r[1], r[1]), dot(r[2], r[2])));
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;

export const objectFragment = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${COMMON}
${MACRO}
${ATMOSPHERE}
${LIGHTING}
in vec3 vPos;
in vec3 vNormalS;
in vec3 vObj;
in vec3 vTint;
out vec4 outColor;

float h31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Gas-bubble pits (vesicles), a few mm to 2 cm across.
float vesicles(vec3 p, float size) {
  vec3 q = p / size, c = floor(q);
  float m = 1.0;
  for (int k = 0; k < 2; k++) for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec3 g = c + vec3(i, j, k) + step(0.5, q - c) - 1.0;
    float r = h31(g + 17.0);
    if (r < 0.45) continue;
    vec3 o = g + 0.25 + 0.5 * vec3(h31(g), h31(g + 5.1), h31(g + 9.7));
    m = min(m, smoothstep(0.12, 0.34, length(q - o) / (0.6 + r * 0.6)));
  }
  return m;
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 toPoint = vPos - uCam;
  vec3 v = -normalize(toPoint);
  vec3 face = normalize(cross(dFdx(vPos), dFdy(vPos)));
  float elev = uAnchorElev + vPos.y / uVE;
  float foot = length(fwidth(vPos));
#ifdef IS_ROCK
  vec3 n = normalize(mix(normalize(vNormalS), face, 0.65));
  vec3 basalt = mix(vec3(0.085, 0.062, 0.050), vec3(0.165, 0.108, 0.078), vTint.x);
  float pits = foot < 0.012 ? mix(vesicles(vObj, 0.022) * mix(1.0, vesicles(vObj + 3.3, 0.009), 1.0 - smoothstep(0.001, 0.005, foot)), 1.0, smoothstep(0.004, 0.012, foot)) : 1.0;
  float dusty = smoothstep(0.55, 0.95, n.y + 0.25 * (h31(floor(vObj * 90.0)) - 0.5) * (1.0 - smoothstep(0.003, 0.01, foot)));
  vec3 albedo = mix(basalt * mix(0.35, 1.0, pits), vec3(0.36, 0.195, 0.10), 0.75 * dusty);
#else
  vec3 n = normalize(vNormalS);
  vec3 albedo = vTint;
#endif
  if (dot(n, v) < 0.0) n = normalize(n - 1.02 * dot(n, v) * v);
  float vis = sunVisibility(vPos.xz).r * objectShadow(vPos, face);
  vec3 c = shade(albedo, n, v, elev, toPoint.xz, vis);
  outColor = vec4(displayTransform(applyAir(c, toPoint, elev), gl_FragCoord.xy), 1.0);
}
`;
