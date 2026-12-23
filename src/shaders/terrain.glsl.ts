import { ATMOSPHERE } from './atmosphere.glsl';
import { COMMON } from './common.glsl';
import { LIGHTING } from './lighting.glsl';
import { NOISE } from './noise.glsl';
import { MACRO, MICRO } from './terrainField.glsl';

export const terrainVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${COMMON.replace('#define PI 3.141592653589793', '')}
${NOISE}
${MACRO}
${MICRO}
in vec4 iNode;               // origin x, z rel. anchor; cell size; level
uniform float uLodRange;
uniform float uCamAlt;
uniform vec2 uOctaveFade;
out vec2 vP;
out vec3 vPos;

float lodDistance(vec2 p) { return length(vec3(p - uCam.xz, uCamAlt)); }

void main() {
  vec2 p = iNode.xy + position.xz * iNode.z;
  // Morph onto the parent grid, then onto the grandparent's, so an over-split
  // child still meets its coarser neighbour exactly.
  for (int j = 0; j < 2; j++) {
    float range = uLodRange * exp2(iNode.w + float(j));
    float k = clamp((lodDistance(p) / range - 0.75) / 0.23, 0.0, 1.0);
    float c2 = iNode.z * exp2(float(j) + 1.0);
    p -= fract((p - iNode.xy) / c2) * c2 * k;
  }
  vec4 macro = macroField(p);
  float grain;
  vec3 micro = microField(p, lodDistance(p), uOctaveFade.x, uOctaveFade.y, macro.y, DISPLACED, grain);
  vec3 pos = vec3(p.x, uVE * (macro.x + micro.x) - curvatureDrop(p - uCam.xz), p.y);
  vP = p;
  vPos = pos;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const terrainFragment = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${COMMON}
${NOISE}
${MACRO}
${MICRO}
${ATMOSPHERE}
${LIGHTING}
uniform float uFrost;        // 0..1, morning frost amount
uniform vec2 uCaldera;       // caldera centre rel. anchor
uniform vec2 uGravel;        // anchor position modulo 4096 m
in vec2 vP;
in vec3 vPos;
out vec4 outColor;

// Loose gravel: (coverage, normal tilt x, z, shade) for stones about "size" metres across.
vec4 gravel(vec2 p, float size, uint seed, float amount) {
  vec2 a = uGravel + p; // offset wraps every 4096 m
  vec2 q = a / size, c = floor(q);
  vec4 best = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 cell = ivec2(c) + ivec2(i, j);
    uint h = hash2(cell, seed);
    float r = float(h & 1023u) / 1023.0;
    if (r > amount) continue;
    vec2 o = vec2(float((h >> 10) & 1023u), float((h >> 20) & 1023u)) / 1023.0;
    vec2 d = q - (vec2(cell) + 0.2 + 0.6 * o);
    float rad = 0.22 + 0.26 * o.x * o.y + 0.08 * r;
    d *= 1.0 + 0.35 * vec2(o.y, -o.x);
    float k = length(d) / rad;
    if (k < 1.0) best = vec4(1.0 - smoothstep(0.8, 1.0, k), d / rad * (0.4 + 0.9 * k * k), o.x);
  }
  return best;
}

void main() {
  #include <logdepthbuf_fragment>
#ifdef DEBUG_POSITION
  outColor = vec4(vPos, 1.0);
  return;
#endif
  vec2 fromCam = vP - uCam.xz;
  vec2 fx = dFdx(vP), fy = dFdy(vP);
  float a = length(fx), b = length(fy);
  float foot = pow(max(a, b), 0.6) * pow(max(min(a, b), 1e-5), 0.4);

  int level; float blend;
  macroLevel(vP, level, blend);
  vec4 macro = macroAt(vP, level, blend);
  float rock = clamp(macro.y, 0.0, 1.0);
  float grain;
  vec3 micro = microField(vP, foot, 0.25, 0.7, rock, OCTAVES, grain);
  vec2 grad = uVE * (macro.zw + micro.yz) - fromCam / MARS_R;
  // Lag gravel gathers where the dust is thin.
  float thin = clamp(0.25 + 1.1 * rock - 2.2 * micro.x + 0.9 * grain, 0.0, 1.0);
  vec4 g1 = foot < 0.03 ? gravel(vP, 0.075, 311u, 0.10 + 0.55 * thin) * (1.0 - smoothstep(0.012, 0.03, foot)) : vec4(0.0);
  vec4 g2 = foot < 0.012 ? gravel(vP, 0.028, 312u, 0.12 + 0.75 * thin) * (1.0 - smoothstep(0.005, 0.012, foot)) : vec4(0.0);
  vec4 gr = g1.x > 0.0 ? g1 : g2;

  // Cliff faces: beds, chutes and buttresses finer than the height texels.
  float slope = length(macro.zw);
  float cliff = smoothstep(0.35, 0.65, slope);
  float bedding = 0.0, streaks = 0.0;
  if (cliff > 0.0) {
    float z0 = uAnchorElev + macro.x;
    float dz = foot * slope;
    vec2 rel = vP - uCaldera;
    float side = dot(rel, rel) > 2.25e10 ? atan(rel.x, rel.y) * 300000.0 : rel.x + rel.y;
    vec2 q1 = vec2(z0 / 26.0, side / 2600.0), q2 = vec2(z0 / 95.0, side / 9000.0);
    vec2 q3 = vec2(side / 420.0, z0 / 2600.0), q4 = vec2(side / 130.0, z0 / 1100.0);
    vec3 b1 = noised(ivec2(floor(q1)), fract(q1), 81u) * (1.0 - smoothstep(6.0, 16.0, dz));
    vec3 b2 = noised(ivec2(floor(q2)), fract(q2), 82u) * (1.0 - smoothstep(25.0, 60.0, dz));
    vec3 c3 = noised(ivec2(floor(q3)), fract(q3), 83u) * (1.0 - smoothstep(110.0, 260.0, foot));
    vec3 c4 = noised(ivec2(floor(q4)), fract(q4), 84u) * (1.0 - smoothstep(35.0, 80.0, foot));
    bedding = 0.45 * b1.x + 0.35 * b2.x;
    streaks = 0.55 * c3.x + 0.35 * c4.x;
    vec2 downhill = macro.zw / slope;
    vec2 along = vec2(-downhill.y, downhill.x) * (dot(rel, vec2(1.0)) < 0.0 || dot(rel, rel) > 2.25e10 ? 1.0 : -1.0);
    grad += uVE * cliff * (along * (0.30 * c3.y + 0.34 * c4.y) + downhill * slope * (0.5 * b1.y + 0.4 * b2.y));
  }
  grad -= gr.x * gr.yz;
  vec3 n = normalize(vec3(-grad.x, 1.0, -grad.y));
  float elev = uAnchorElev + macro.x + micro.x;

  // ---- albedo: bright dust over dark basalt
  float steep = smoothstep(0.42, 0.75, slope + 0.35 * micro.x * rock * exp(-foot * 0.02));
  float bare = clamp(0.75 * smoothstep(0.35, 0.95, rock) + 0.55 * steep, 0.0, 1.0);
  vec3 dust = vec3(0.355, 0.172, 0.074);
  vec3 basalt = vec3(0.155, 0.098, 0.070);
  vec3 albedo = mix(dust, basalt, 0.8 * bare);
  albedo *= 1.0 + 0.30 * grain * (0.5 + rock);
  // Dark lag surfaces versus bright drifts at metre to decametre scale.
  albedo = mix(albedo, albedo * vec3(0.66, 0.68, 0.74), smoothstep(0.35, 0.95, thin) * (0.55 + 0.45 * smoothstep(4.0, 0.02, foot)));
  albedo = mix(albedo, mix(basalt * 0.75, dust * 0.8, gr.w), 0.85 * gr.x);
  albedo *= 1.0 + cliff * (bedding + streaks);

  vec3 toPoint = vPos - uCam;
  vec3 v = -normalize(toPoint);
  vec2 vis = sunVisibilityAt(vP, level, blend);
  float occl = objectShadow(vPos, n);

  // ---- transient water-ice frost on caldera floors not yet warmed by the sun
  float ice = 0.0;
  if (uFrost > 0.0) {
    float inside = 1.0 - smoothstep(43000.0, 46000.0, distance(vP, uCaldera));
    float deep = 1.0 - smoothstep(19700.0, 20700.0, elev);
    ice = uFrost * inside * deep * (1.0 - smoothstep(0.0, 0.6, vis.g)) * (1.0 - 0.8 * smoothstep(0.35, 0.6, slope));
    ice *= clamp(0.8 + 0.6 * grain, 0.35, 1.0);
    albedo = mix(albedo, vec3(0.62, 0.66, 0.72), 0.62 * ice);
  }

  vec3 c = shade(albedo, n, v, elev, fromCam, vis.r * occl);
  if (ice > 0.0) {
    vec3 beam, sky;
    sunlight(elev, uSunDir.y, beam, sky);
    float nh = max(dot(n, normalize(v + uSunDir)), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    c += ice * (beam * vis.r * occl * 0.25 * pow(nh, 60.0) + sky * fres * 0.3);
  }
  c = applyAir(c, toPoint, elev);
  outColor = vec4(displayTransform(c, gl_FragCoord.xy), 1.0);
}
`;
