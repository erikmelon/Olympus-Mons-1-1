import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../planet/floatingOrigin';
import { objectFragment, objectVertex } from '../shaders/objects.glsl';
import type { Ground } from '../terrain/Ground';
import { hash01 } from '../terrain/noise';
import { CASTER_LAYER } from './ShadowCascades';

/**
 * Rock size-frequency distribution of Golombek & Rapp (1997), fitted to the
 * Viking and Pathfinder sites: fraction of ground covered by rocks larger than
 * D is k * exp(-q D), with q = 1.79 + 0.152 / k.
 */
export const ROCK_COVER = 0.05;
const Q = 1.79 + 0.152 / ROCK_COVER;
/** Rocks per m^2 per metre of diameter. */
export const rockDensity = (D: number) => (ROCK_COVER * Q * Math.exp(-Q * D)) / ((Math.PI * D * D) / 4);

interface TierSpec {
  min: number;
  max: number;
  radius: number;
  cell: number;
  detail: number;
  capacity: number;
}
/** Small stones are only needed close by; boulders carry the middle distance. */
const TIERS: TierSpec[] = [
  { min: 0.05, max: 0.15, radius: 22, cell: 4, detail: 1, capacity: 6_000 },
  { min: 0.15, max: 0.5, radius: 80, cell: 11, detail: 1, capacity: 14_000 },
  { min: 0.5, max: 2.5, radius: 320, cell: 40, detail: 2, capacity: 9_000 },
];

interface Cell {
  x: number;
  z: number;
  /** x, z (planet), ground h, normal gx, gz, diameter, yaw, tilt per rock. */
  rocks: Float64Array;
}

/** Angular basalt block of unit diameter: a sphere chopped by random planes. */
function rockGeometry(detail: number, seed: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.62, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const planes = Array.from({ length: 13 }, (_, i) => {
    const u = hash01(i, seed, 1) * 2 - 1;
    const a = hash01(i, seed, 2) * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    return { n: new THREE.Vector3(s * Math.cos(a), u, s * Math.sin(a)), d: 0.33 + 0.17 * hash01(i, seed, 3) };
  });
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (let pass = 0; pass < 2; pass++)
      for (const { n, d } of planes) {
        const over = v.dot(n) - d;
        if (over > 0) v.addScaledVector(n, -over);
      }
    v.multiplyScalar(1 + 0.05 * (hash01(i, seed, 4) - 0.5));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

class Tier {
  readonly mesh: THREE.InstancedMesh;
  readonly cells = new Map<string, Cell>();
  /** Anchor the matrices were built for. */
  baseX = 0;
  baseZ = 0;
  baseElevation = 0;
  readonly spec: TierSpec;
  readonly mean: number;
  readonly index: number;
  private readonly cdf: Float64Array;

  constructor(spec: TierSpec, index: number, material: THREE.Material) {
    this.spec = spec;
    this.index = index;
    this.mesh = new THREE.InstancedMesh(rockGeometry(spec.detail, 40 + index), material, spec.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.layers.enable(CASTER_LAYER);
    const N = 128;
    this.cdf = new Float64Array(N + 1);
    const dD = (spec.max - spec.min) / N;
    for (let i = 1; i <= N; i++) this.cdf[i] = this.cdf[i - 1] + rockDensity(spec.min + (i - 0.5) * dD) * dD;
    this.mean = this.cdf[N] * spec.cell * spec.cell;
  }

  private diameter(u: number): number {
    const c = this.cdf;
    const target = u * c[c.length - 1];
    let i = 1;
    while (i < c.length - 1 && c[i] < target) i++;
    const f = (target - c[i - 1]) / (c[i] - c[i - 1]);
    return this.spec.min + ((i - 1 + f) / (c.length - 1)) * (this.spec.max - this.spec.min);
  }

  build(cx: number, cz: number, ground: Ground): Cell {
    const s = this.spec.cell;
    const seed = 500 + this.index * 20;
    const rock = ground.rock((cx + 0.5) * s, (cz + 0.5) * s);
    const want = this.mean * (0.45 + 1.7 * rock) * (0.5 + hash01(cx, cz, seed));
    const n = Math.floor(want + hash01(cx, cz, seed + 1));
    const rocks = new Float64Array(n * 8);
    for (let i = 0; i < n; i++) {
      const r = (k: number) => hash01(cx * 131 + i, cz, seed + 2 + k);
      const x = (cx + r(0)) * s;
      const z = (cz + r(1)) * s;
      const D = this.diameter(r(2));
      const e = Math.max(D * 0.5, 0.1);
      const h = ground.height(x, z);
      rocks.set([x, z, h, (ground.height(x + e, z) - h) / e, (ground.height(x, z + e) - h) / e, D, r(3) * Math.PI * 2, r(4)], i * 8);
    }
    return { x: cx, z: cz, rocks };
  }
}

export class Rocks {
  readonly group = new THREE.Group();
  /** Bumped when instance transforms change (invalidates shadow maps). */
  version = 0;
  count = 0;
  private readonly tiers: Tier[];

  constructor(uniforms: Record<string, THREE.IUniform>) {
    const material = (radius: number) => new THREE.ShaderMaterial({
      uniforms,
      defines: { IS_ROCK: 1, TIER_RADIUS: radius.toFixed(1) },
      vertexShader: objectVertex,
      fragmentShader: objectFragment,
      glslVersion: THREE.GLSL3,
    });
    this.tiers = TIERS.map((s, i) => new Tier(s, i, material(s.radius)));
    for (const t of this.tiers) this.group.add(t.mesh);
  }

  reset(): void {
    for (const t of this.tiers) t.cells.clear();
  }

  /**
   * Streams cells around the viewer. `budgetMs` bounds generation per frame;
   * `keepOut` clears the spots where the rig stands.
   */
  update(camX: number, camZ: number, altitude: number, origin: FloatingOrigin, ground: Ground, ve: number, keepOut: { x: number; z: number; r: number }[], rebuild: boolean, budgetMs: number): void {
    const start = performance.now();
    this.count = 0;
    for (const t of this.tiers) {
      const { cell, radius, capacity } = t.spec;
      const R = altitude > radius ? 0 : radius;
      let changed = rebuild;
      for (const [k, c] of t.cells) {
        if (Math.hypot((c.x + 0.5) * cell - camX, (c.z + 0.5) * cell - camZ) > R + cell * 1.5) {
          t.cells.delete(k);
          changed = true;
        }
      }
      if (R > 0) {
        const gx = Math.floor(camX / cell);
        const gz = Math.floor(camZ / cell);
        const n = Math.ceil(R / cell);
        // Ring by ring, so the nearest ground fills first.
        for (let ring = 0; ring <= n && performance.now() - start < budgetMs; ring++)
          for (let j = -ring; j <= ring; j++)
            for (let i = -ring; i <= ring; i++) {
              if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
              const key = `${gx + i},${gz + j}`;
              if (t.cells.has(key) || Math.hypot((gx + i + 0.5) * cell - camX, (gz + j + 0.5) * cell - camZ) > R) continue;
              t.cells.set(key, t.build(gx + i, gz + j, ground));
              changed = true;
            }
      }
      if (changed) this.write(t, origin, ve, keepOut, capacity);
      t.mesh.position.set(t.baseX - origin.x, ve * (t.baseElevation - origin.elevation), t.baseZ - origin.z);
      this.count += t.mesh.count;
    }
  }

  private write(t: Tier, origin: FloatingOrigin, ve: number, keepOut: { x: number; z: number; r: number }[], capacity: number): void {
    t.baseX = origin.x;
    t.baseZ = origin.z;
    t.baseElevation = origin.elevation;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yaw = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    let i = 0;
    for (const c of t.cells.values()) {
      for (let o = 0; o < c.rocks.length && i < capacity; o += 8) {
        const [x, z, h, gx, gz, D, a, r] = c.rocks.subarray(o, o + 8);
        if (keepOut.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + D / 2)) continue;
        n.set(-gx * ve, 1, -gz * ve).normalize();
        q.setFromUnitVectors(up, n).multiply(yaw.setFromAxisAngle(up, a));
        const flat = 0.55 + 0.3 * r;
        // D is the visible plan-view diameter; about a quarter is buried.
        pos.set(x - origin.x, ve * (h - origin.elevation), z - origin.z).addScaledVector(n, D * flat * 0.24);
        scale.set(D * 1.12, D * flat, D * (0.78 + 0.25 * r));
        t.mesh.setMatrixAt(i++, m.compose(pos, q, scale));
      }
    }
    t.mesh.count = i;
    t.mesh.instanceMatrix.needsUpdate = true;
    this.version++;
  }
}
