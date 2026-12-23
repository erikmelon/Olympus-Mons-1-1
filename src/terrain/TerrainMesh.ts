import * as THREE from 'three';
import { MARS_RADIUS } from '../planet/constants';
import type { FloatingOrigin } from '../planet/floatingOrigin';
import { terrainFragment, terrainVertex } from '../shaders/terrain.glsl';
import type { Ground } from './Ground';

/** Edge of the smallest quadtree node (m). */
const NODE0 = 4;
/** 4 m ... 524 km nodes. */
const NODE_LEVELS = 18;
/** A node of size S is used out to RANGE * S. */
const RANGE = 2.5;
/**
 * Draw distance (m). The 21 km summit sees 380 km to the horizon, so a 150 km
 * cut-off would show an edge; this covers every horizon in the scene.
 */
export const DRAW_DISTANCE = 600_000;
const MAX_NODES = 1200;

/**
 * CDLOD quadtree terrain. One instanced grid patch is drawn at every selected
 * node; vertices morph onto the parent grid before a level change, so there are
 * no cracks, skirts or pops. `cells` (32 / 64 / 128) is the quality knob.
 */
export class TerrainMesh {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  nodeCount = 0;
  private readonly nodes = new Float32Array(MAX_NODES * 4);
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private cells = 64;

  constructor(uniforms: Record<string, THREE.IUniform>) {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLodRange: { value: RANGE * NODE0 }, uOctaveFade: { value: new THREE.Vector2(16, 32) } },
      vertexShader: terrainVertex,
      fragmentShader: terrainFragment,
      glslVersion: THREE.GLSL3,
    });
    this.attr = new THREE.InstancedBufferAttribute(this.nodes, 4).setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.setCells(64);
  }

  setCells(cells: 32 | 64 | 128): void {
    this.cells = cells;
    const n = cells + 1;
    const pos = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        pos[(j * n + i) * 3] = i;
        pos[(j * n + i) * 3 + 2] = j;
      }
    const idx = new Uint16Array(cells * cells * 6);
    let o = 0;
    // Narrow strips keep each vertex in the post-transform cache for the next
    // row; plain row order would run this heavy vertex shader twice per vertex.
    const STRIP = 8;
    for (let s = 0; s < cells; s += STRIP)
      for (let j = 0; j < cells; j++)
        for (let i = s; i < s + STRIP; i++) {
          const a = j * n + i;
          idx.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], o);
          o += 6;
        }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setAttribute('iNode', this.attr);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    // An octave needs >= 2 cells per wavelength; cell / distance <= 2 / (RANGE * cells).
    this.mesh.material.uniforms.uOctaveFade.value.set(cells / 4, cells / 2);
  }

  /** Selects nodes for this frame. `altitude` is camera height above ground. */
  update(camera: THREE.PerspectiveCamera, origin: FloatingOrigin, ground: Ground, camX: number, camZ: number, altitude: number, ve: number): void {
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    let count = 0;
    const alt2 = altitude * altitude;
    const minDist = (x: number, z: number, s: number) => {
      const dx = Math.max(x - camX, 0, camX - x - s);
      const dz = Math.max(z - camZ, 0, camZ - z - s);
      return Math.sqrt(dx * dx + dz * dz + alt2);
    };
    const visible = (x: number, z: number, s: number) => {
      const cx = x + s / 2;
      const cz = z + s / 2;
      const d2 = (cx - camX) ** 2 + (cz - camZ) ** 2;
      const h = ve * (ground.macroHeight(cx, cz) - origin.elevation) - d2 / (2 * MARS_RADIUS);
      const relief = ve * Math.min(s * 0.75 + 4, 12_000) + (s * Math.sqrt(d2)) / MARS_RADIUS;
      this.sphere.center.set(cx - origin.x, h, cz - origin.z);
      this.sphere.radius = Math.hypot(s * 0.7072, relief);
      return this.frustum.intersectsSphere(this.sphere);
    };
    const visit = (x: number, z: number, level: number) => {
      const s = NODE0 * 2 ** level;
      const d = minDist(x, z, s);
      if (d > DRAW_DISTANCE || !visible(x, z, s)) return;
      if (level > 0 && d < (RANGE * s) / 2) {
        const c = s / 2;
        visit(x, z, level - 1);
        visit(x + c, z, level - 1);
        visit(x, z + c, level - 1);
        visit(x + c, z + c, level - 1);
        return;
      }
      if (count >= MAX_NODES) return;
      this.nodes.set([x - origin.x, z - origin.z, s / this.cells, level], count * 4);
      count++;
    };
    const S = NODE0 * 2 ** (NODE_LEVELS - 1);
    const rx = Math.floor(camX / S);
    const rz = Math.floor(camZ / S);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) visit((rx + i) * S, (rz + j) * S, NODE_LEVELS - 1);
    this.nodeCount = count;
    this.attr.needsUpdate = true;
    this.mesh.geometry.instanceCount = count;
  }

  /** Test hook: reversing draw order must not change a z-fight-free image. */
  reverseDrawOrder(): void {
    const n = this.nodeCount;
    const c = this.nodes.slice(0, n * 4);
    for (let i = 0; i < n; i++) this.nodes.set(c.subarray((n - 1 - i) * 4, (n - i) * 4), i * 4);
    this.attr.needsUpdate = true;
  }
}
