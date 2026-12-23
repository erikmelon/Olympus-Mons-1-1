import * as THREE from 'three';
import { COMMON } from '../shaders/common.glsl';
import { MACRO } from '../shaders/terrainField.glsl';
import { LEVELS, SIZE } from '../terrain/macroLayout';

const fragment = /* glsl */ `
${COMMON}
${MACRO}
uniform int uLevel;
uniform vec3 uSunPrev;
out vec4 outColor;
const float SUN_R = 0.003054; // angular radius of the sun (rad)

float height(vec2 p, int k0, float step_) {
  int k = max(k0, int(ceil(log2(max(step_ * 0.1 * uMacroXf[0].z, 1.0)))));
  for (int i = 0; i < LEVELS; i++) {
    int j = min(k + i, LEVELS - 1);
    vec2 uv = ((p - uMacroXf[j].xy) * uMacroXf[j].z + 0.5) / float(SIZE);
    vec2 c = abs(uv - 0.5);
    if (max(c.x, c.y) < 0.497 || j == LEVELS - 1) return textureLod(uMacro, vec3(uv, float(j)), 0.0).r + uMacroXf[j].w;
  }
  return 0.0;
}

// Fraction of the solar disc above the terrain horizon seen from p.
float visible(vec2 p, float h0, vec3 sun) {
  vec3 up = normalize(vec3((p - uCam.xz).x / MARS_R, 1.0, (p - uCam.xz).y / MARS_R));
  float s = dot(sun, up);
  vec2 dir = normalize((sun - up * s).xz + 1e-6);
  float tanEl = s / sqrt(max(1.0 - s * s, 1e-6));
  float t = 1.5 / uMacroXf[uLevel].z;
  float clear = tanEl;
  float top = uVE * (22500.0 - uAnchorElev);
  for (int i = 0; i < 60; i++) {
    float drop = t * t / (2.0 * MARS_R);
    float ray = h0 + t * tanEl;
    if (ray + drop > top || clear < -SUN_R) break;
    clear = min(clear, (ray + drop - uVE * height(p + dir * t, uLevel, t)) / t);
    t *= 1.155;
  }
  return smoothstep(-SUN_R, SUN_R, clear);
}

void main() {
  vec2 p = uMacroXf[uLevel].xy + (gl_FragCoord.xy - 0.5) / uMacroXf[uLevel].z;
  float h0 = uVE * (texelFetch(uMacro, ivec3(ivec2(gl_FragCoord.xy), uLevel), 0).r + uMacroXf[uLevel].w) + 0.5;
  outColor = vec4(visible(p, h0, uSunDir), uSunPrev.y == uSunDir.y ? 1.0 : visible(p, h0, uSunPrev), 0.0, 1.0);
}
`;

/** Each level is refreshed in tiles so dragging the time slider stays smooth. */
const TILES = 4;

/**
 * Long-range terrain shadows. For every macro texel the sun ray is marched over
 * the height clipmap (with planetary curvature) and the smallest angular
 * clearance is compared to the 0.35 deg solar disc, which gives penumbrae of the
 * right width at any distance. Results are cached until the sun or terrain moves.
 */
export class SunVisibility {
  readonly target: THREE.WebGLArrayRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly material: THREE.ShaderMaterial;
  /** Dirty tiles in refresh order, encoded level * TILES^2 + tile. */
  private dirty: number[] = [];

  constructor(uniforms: Record<string, THREE.IUniform>, sunPrev: THREE.IUniform<THREE.Vector3>) {
    this.target = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, LEVELS, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLevel: { value: 0 }, uSunPrev: sunPrev },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: fragment,
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const quad = new THREE.Mesh(tri, this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  invalidate(level?: number): void {
    const add = (k: number) => {
      for (let t = 0; t < TILES * TILES; t++) {
        const id = k * TILES * TILES + t;
        if (!this.dirty.includes(id)) this.dirty.push(id);
      }
    };
    if (level !== undefined) add(level);
    else for (let k = 0; k < LEVELS; k++) add(k);
  }

  get pending(): number {
    return this.dirty.length;
  }

  /** Renders up to `budget` tiles. */
  update(renderer: THREE.WebGLRenderer, budget: number): void {
    if (!this.dirty.length) return;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const s = SIZE / TILES;
    for (let n = 0; n < budget && this.dirty.length; n++) {
      const id = this.dirty.shift()!;
      const level = Math.floor(id / (TILES * TILES));
      const tile = id % (TILES * TILES);
      this.material.uniforms.uLevel.value = level;
      this.target.scissorTest = true;
      this.target.scissor.set((tile % TILES) * s, Math.floor(tile / TILES) * s, s, s);
      renderer.setRenderTarget(this.target, level);
      renderer.render(this.scene, this.camera);
    }
    renderer.setRenderTarget(null);
    renderer.autoClear = autoClear;
  }
}
