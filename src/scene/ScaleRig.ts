import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../planet/floatingOrigin';
import { objectFragment, objectVertex } from '../shaders/objects.glsl';
import type { Ground } from '../terrain/Ground';
import { CASTER_LAYER } from './ShadowCascades';

type RGB = [number, number, number];
const SUIT: RGB = [0.62, 0.6, 0.56];
const TRIM: RGB = [0.1, 0.1, 0.11];
const VISOR: RGB = [0.24, 0.13, 0.03];
const PANEL: RGB = [0.5, 0.49, 0.47];
const WHEEL: RGB = [0.2, 0.2, 0.21];

function part(g: THREE.BufferGeometry, color: RGB, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g;
  o.deleteAttribute('uv');
  o.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const n = o.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(color, i * 3);
  o.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return o;
}
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const cyl = (r: number, h: number, r2 = r) => new THREE.CylinderGeometry(r2, r, h, 20);
const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 6, 14);
const ball = (r: number) => new THREE.SphereGeometry(r, 24, 16);

/** Suited astronaut, 1.80 m from boot sole to helmet crown, facing +z. */
export function astronautGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    p.push(part(box(0.13, 0.09, 0.3), TRIM, s * 0.13, 0.045, 0.03));
    p.push(part(cap(0.085, 0.26), SUIT, s * 0.13, 0.3, 0));
    p.push(part(cap(0.1, 0.24), SUIT, s * 0.12, 0.67, 0));
    p.push(part(cap(0.068, 0.2), SUIT, s * 0.32, 1.2, 0.0, 0, 0, s * 0.18));
    p.push(part(cap(0.06, 0.2), SUIT, s * 0.36, 0.95, 0.06, -0.35, 0, s * 0.05));
    p.push(part(ball(0.065), TRIM, s * 0.365, 0.78, 0.12));
  }
  p.push(part(cap(0.19, 0.26), SUIT, 0, 1.13, 0));
  p.push(part(cyl(0.2, 0.05), TRIM, 0, 0.88, 0));
  p.push(part(box(0.4, 0.62, 0.2), PANEL, 0, 1.2, -0.25)); // life support
  p.push(part(box(0.2, 0.12, 0.07), TRIM, 0, 1.2, 0.2));
  p.push(part(cyl(0.15, 0.05), PANEL, 0, 1.48, 0));
  p.push(part(ball(0.155), SUIT, 0, 1.645, 0));
  p.push(part(new THREE.SphereGeometry(0.16, 24, 12, Math.PI * 0.2, Math.PI * 0.6, Math.PI * 0.32, Math.PI * 0.36), VISOR, 0, 1.64, 0.004));
  return mergeGeometries(p);
}

/** Six-wheeled rover, 3.0 m long (z) x 2.0 m wide (x), mast to 2.1 m. */
export function roverGeometry(): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const R = 0.26;
  for (const s of [-1, 1]) {
    for (const z of [-1.5 + R, 0, 1.5 - R]) {
      p.push(part(cyl(R, 0.3), WHEEL, s * 0.85, R, z, 0, 0, Math.PI / 2));
      p.push(part(cyl(0.09, 0.31), PANEL, s * 0.845, R, z, 0, 0, Math.PI / 2));
      p.push(part(box(0.06, 0.5, 0.06), PANEL, s * 0.66, 0.5, z));
    }
    p.push(part(box(0.06, 0.07, 1.3), PANEL, s * 0.66, 0.74, 0.6));
    p.push(part(box(0.06, 0.07, 1.3), PANEL, s * 0.66, 0.66, -0.6));
  }
  p.push(part(box(1.16, 0.36, 1.7), SUIT, 0, 0.92, -0.05));
  p.push(part(box(1.24, 0.04, 1.8), PANEL, 0, 1.12, -0.05));
  p.push(part(cyl(0.17, 0.62), TRIM, 0, 1.12, -1.12, -0.6)); // RTG
  for (let i = 0; i < 6; i++) p.push(part(box(0.5, 0.56, 0.012), PANEL, 0, 1.12, -1.12, -0.6, (i * Math.PI) / 6));
  p.push(part(cyl(0.045, 0.86), SUIT, 0.38, 1.54, 0.66)); // mast
  p.push(part(box(0.44, 0.18, 0.24), SUIT, 0.38, 2.01, 0.68));
  p.push(part(cyl(0.06, 0.03), TRIM, 0.28, 2.01, 0.81, Math.PI / 2));
  p.push(part(cyl(0.035, 0.03), TRIM, 0.48, 2.01, 0.81, Math.PI / 2));
  p.push(part(cyl(0.02, 0.18, 0.02), TRIM, -0.4, 1.22, -0.5));
  p.push(part(cyl(0.05, 0.03, 0.22), SUIT, -0.4, 1.33, -0.5, 0.5));
  p.push(part(cap(0.05, 0.55), PANEL, -0.3, 0.86, 1.08, 1.25)); // stowed arm
  p.push(part(cyl(0.12, 0.2), TRIM, -0.3, 0.72, 1.36));
  return mergeGeometries(p);
}

interface Item {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  yaw: number;
  /** Half track and half wheelbase used to seat the item on the ground. */
  foot: [number, number];
}

export class ScaleRig {
  readonly group = new THREE.Group();
  private readonly items: Item[];

  constructor(uniforms: Record<string, THREE.IUniform>) {
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexColors: true,
      vertexShader: objectVertex,
      fragmentShader: objectFragment,
      glslVersion: THREE.GLSL3,
      side: THREE.DoubleSide,
    });
    const make = (g: THREE.BufferGeometry, foot: [number, number]): Item => {
      const mesh = new THREE.Mesh(g, material);
      mesh.layers.enable(CASTER_LAYER);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return { mesh, x: 0, z: 0, yaw: 0, foot };
    };
    this.items = [make(astronautGeometry(), [0.13, 0.1]), make(roverGeometry(), [0.85, 1.2])];
  }

  /** Stands the pair ahead of a viewpoint: astronaut at 8 m, rover at 12 m. */
  place(x: number, z: number, azimuthDeg: number): void {
    const a = (azimuthDeg * Math.PI) / 180;
    const put = (i: number, fwd: number, right: number, yaw: number) => {
      this.items[i].x = x + Math.sin(a) * fwd + Math.cos(a) * right;
      this.items[i].z = z - Math.cos(a) * fwd + Math.sin(a) * right;
      this.items[i].yaw = -a + yaw;
    };
    put(0, 8, -2.6, 0.5);
    put(1, 12, 1.2, Math.PI + 0.85);
  }

  get footprints(): { x: number; z: number; r: number }[] {
    return this.group.visible ? this.items.map((i) => ({ x: i.x, z: i.z, r: Math.max(...i.foot) + 0.5 })) : [];
  }

  update(origin: FloatingOrigin, ground: Ground, ve: number): void {
    const up = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    for (const it of this.items) {
      const e = Math.max(...it.foot);
      const h = (dx: number, dz: number) => ve * (ground.height(it.x + dx, it.z + dz) - origin.elevation);
      const xp = h(e, 0), xm = h(-e, 0), zp = h(0, e), zm = h(0, -e);
      up.set((xm - xp) / (2 * e), 1, (zm - zp) / (2 * e));
      if (it.foot[1] < 0.5) up.set(0, 1, 0); // people stand upright on a slope
      q.setFromUnitVectors(Y, up.normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(Y, it.yaw));
      const y = (xp + xm + zp + zm) / 4 - 0.01;
      it.mesh.matrix.compose(new THREE.Vector3(it.x - origin.x, y, it.z - origin.z), q, new THREE.Vector3(1, 1, 1));
      it.mesh.matrixWorldNeedsUpdate = true;
    }
  }
}
