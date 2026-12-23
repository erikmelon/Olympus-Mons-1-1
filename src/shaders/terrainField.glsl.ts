import { OCTAVES, DISPLACED, RIPPLE_AMPLITUDE, RIPPLE_DIR, RIPPLE_WAVELENGTH, amplitude, isRidged, wavelength } from '../terrain/micro';
import { BLEND_END, BLEND_START, LEVELS, SIZE } from '../terrain/macroLayout';

const f = (n: number) => {
  const s = n.toPrecision(9).replace(/0+$/, '');
  return /[.e]/.test(s) ? (s.endsWith('.') ? `${s}0` : s) : `${s}.0`;
};
const arr = (fn: (i: number) => string, type: string) => `${type}[${OCTAVES}](${Array.from({ length: OCTAVES }, (_, i) => fn(i)).join(', ')})`;

/** Macro clipmap lookup: bicubic B-spline over float32 heights. */
export const MACRO = /* glsl */ `
#define LEVELS ${LEVELS}
#define SIZE ${SIZE}
uniform sampler2DArray uMacro;          // R: height - ref (m), G: rock exposure
uniform vec4 uMacroXf[LEVELS];          // origin x, z rel. anchor; 1/spacing; ref - anchor elevation

float levelHalf(int k) { return 0.5 * float(SIZE) / uMacroXf[k].z; }

// Level choice depends on camera distance only, so a recentred level swaps in
// without any visible change. Edge fade covers levels that lag behind.
void macroLevel(vec2 p, out int k, out float w) {
  float d = distance(p, uCam.xz);
  k = LEVELS - 1; w = 0.0;
  // Finer levels than this cannot cover distance d, so skip straight past them.
  int first = max(0, int(ceil(log2(max(d / (levelHalf(0) * ${f(BLEND_END)}), 0.01)))));
  for (int i = first; i < LEVELS - 1; i++) {
    float hf = levelHalf(i);
    vec2 c = abs((p - uMacroXf[i].xy) * uMacroXf[i].z / float(SIZE) - 0.5) * 2.0;
    float t = max(smoothstep(${f(BLEND_START)}, ${f(BLEND_END)}, d / hf), smoothstep(0.93, 0.98, max(c.x, c.y)));
    if (t < 1.0) { k = i; w = t; return; }
  }
}

// Unrolled by hand: indexing vec4 with a loop variable is emulated on D3D.
#define MACRO_ROW(J, W, D) { \\
  vec2 a = texelFetch(uMacro, ivec3(i + ivec2(-1, J), k), 0).rg; \\
  vec2 b = texelFetch(uMacro, ivec3(i + ivec2(0, J), k), 0).rg; \\
  vec2 c = texelFetch(uMacro, ivec3(i + ivec2(1, J), k), 0).rg; \\
  vec2 d = texelFetch(uMacro, ivec3(i + ivec2(2, J), k), 0).rg; \\
  vec4 hs = vec4(a.r, b.r, c.r, d.r); \\
  float row = dot(wx, hs); \\
  r += vec4(W * row, W * dot(wx, vec4(a.g, b.g, c.g, d.g)), W * dot(dx, hs) * xf.z, D * row * xf.z); }

// (height rel. anchor, rock, dh/dx, dh/dz) from one level.
vec4 macroSpline(vec2 p, int k) {
  vec4 xf = uMacroXf[k];
  vec2 tc = clamp((p - xf.xy) * xf.z, vec2(1.0), vec2(float(SIZE) - 2.001));
  ivec2 i = ivec2(floor(tc));
  vec2 t = tc - vec2(i), t2 = t * t, t3 = t2 * t;
  vec2 w0 = (1.0 - 3.0 * t + 3.0 * t2 - t3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * t2 + 3.0 * t3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * t + 3.0 * t2 - 3.0 * t3) / 6.0;
  vec2 w3 = t3 / 6.0;
  vec2 d0 = -0.5 * (1.0 - t) * (1.0 - t);
  vec2 d1 = 1.5 * t2 - 2.0 * t;
  vec2 d2 = -1.5 * t2 + t + 0.5;
  vec2 d3 = 0.5 * t2;
  vec4 wx = vec4(w0.x, w1.x, w2.x, w3.x), dx = vec4(d0.x, d1.x, d2.x, d3.x);
  vec4 wy = vec4(w0.y, w1.y, w2.y, w3.y), dy = vec4(d0.y, d1.y, d2.y, d3.y);
  vec4 r = vec4(0.0);
  MACRO_ROW(-1, wy.x, dy.x)
  MACRO_ROW(0, wy.y, dy.y)
  MACRO_ROW(1, wy.z, dy.z)
  MACRO_ROW(2, wy.w, dy.w)
  r.x += xf.w;
  return r;
}

vec4 macroAt(vec2 p, int k, float w) {
  vec4 a = macroSpline(p, k);
  return w > 0.0 ? mix(a, macroSpline(p, k + 1), w) : a;
}
vec4 macroField(vec2 p) {
  int k; float w;
  macroLevel(p, k, w);
  return macroAt(p, k, w);
}
`;

/** Micro terrain. Needs COMMON and NOISE. */
export const MICRO = /* glsl */ `
#define OCTAVES ${OCTAVES}
#define DISPLACED ${DISPLACED}
uniform ivec2 uOctCell[OCTAVES];
uniform vec2 uOctFrac[OCTAVES];
uniform vec2 uOctRot[OCTAVES];
uniform float uRipplePhase;
const float OCT_LAMBDA[OCTAVES] = ${arr((i) => f(wavelength(i)), 'float')};
const float OCT_AMP[OCTAVES] = ${arr((i) => f(amplitude(i)), 'float')};
const bool OCT_RIDGED[OCTAVES] = ${arr((i) => String(isRidged(i)), 'bool')};
const vec2 RIPPLE_DIR = vec2(${f(RIPPLE_DIR[0])}, ${f(RIPPLE_DIR[1])});

// (height, d/dx, d/dz). Octave i fades out as metric / wavelength goes a -> b:
// metric is camera distance for vertices and pixel footprint for fragments.
vec3 microField(vec2 p, float metric, float a, float b, float rock, int count, out float grain) {
  vec3 sum = vec3(0.0);
  float n1 = 0.0; vec3 n3 = vec3(0.0);
  grain = 0.0;
  for (int i = 0; i < count; i++) {
    float w = 1.0 - smoothstep(a, b, metric / OCT_LAMBDA[i]);
    if (w <= 0.0) break; // wavelengths only get shorter from here
    vec2 cs = uOctRot[i];
    vec2 q = uOctFrac[i] + vec2(cs.x * p.x + cs.y * p.y, -cs.y * p.x + cs.x * p.y);
    vec2 c = floor(q);
    vec3 n = noised(uOctCell[i] + ivec2(c), q - c, uint(100 + i));
    n.yz = vec2(cs.x * n.y - cs.y * n.z, cs.y * n.y + cs.x * n.z);
    if (i == 1) n1 = n.x;
    if (i == 3) n3 = n;
    if (i >= 5) grain += w * n.x;
    if (OCT_RIDGED[i]) {
      float s = sqrt(n.x * n.x + 0.004);
      n = vec3(0.3 - s, -n.yz * n.x / s);
    }
    sum += w * OCT_AMP[i] * n;
  }
  sum *= 0.55 + 1.75 * rock * rock;
  float wr = (1.0 - smoothstep(a, b, metric / ${f(RIPPLE_WAVELENGTH)})) * smoothstep(-0.05, 0.25, n1) * (1.0 - smoothstep(0.3, 0.6, rock));
  if (wr > 0.0) {
    float ph = 2.0 * PI * (uRipplePhase + dot(RIPPLE_DIR, p) / ${f(RIPPLE_WAVELENGTH)} + 1.4 * n3.x);
    vec2 g = 2.0 * PI * (RIPPLE_DIR / ${f(RIPPLE_WAVELENGTH)} + 1.4 * n3.yz);
    sum += ${f(RIPPLE_AMPLITUDE)} * wr * vec3(sin(ph), cos(ph) * g);
  }
  return sum;
}
`;
