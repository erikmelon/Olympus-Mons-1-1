import * as THREE from 'three';
import { curvatureDrop } from '../planet/constants';
import type { World } from '../scene/World';

/**
 * Dev-only rendering checks, run from the console with `await verify()`.
 *  heights   GPU-displaced ground versus the CPU height under the same point
 *  zFight    pixels that change when the terrain draw order is reversed
 *  jitter    pixels that change when the floating origin is re-anchored 16 m away
 */
export async function verify(world: World, width = 960, height = 600) {
  const { renderer, camera } = world;
  const resume = world.pause();
  world.settle();
  const out: Record<string, unknown> = {};

  const shoot = (rt: THREE.WebGLRenderTarget, prepare?: () => void) => {
    world.prepareFrame(width, height);
    prepare?.();
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(world.scene, camera);
    renderer.setRenderTarget(null);
  };

  // ---- heights
  const ft = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType });
  const mat = world.terrain.mesh.material;
  mat.defines = { DEBUG_POSITION: 1 };
  mat.needsUpdate = true;
  const others = world.scene.children.filter((c) => c !== world.terrain.mesh);
  shoot(ft, () => others.forEach((c) => (c.visible = false)));
  others.forEach((c) => (c.visible = true));
  const px = new Float32Array(width * height * 4);
  await renderer.readRenderTargetPixelsAsync(ft, 0, 0, width, height, px);
  mat.defines = {};
  mat.needsUpdate = true;
  const { origin, ground, controller: c } = world;
  const ve = world.settings.verticalExaggeration;
  const bins: Record<string, number[]> = { '0-4 m': [], '4-10 m': [], '10-30 m': [], '30-100 m': [] };
  for (let i = 0; i < px.length; i += 4 * 7) {
    if (px[i] === 0 && px[i + 1] === 0 && px[i + 2] === 0) continue; // cleared: sky
    const x = px[i] + origin.x;
    const z = px[i + 2] + origin.z;
    const d = Math.hypot(x - c.x, z - c.z);
    const cpu = ve * (ground.height(x, z) - origin.elevation) - curvatureDrop(d);
    const key = d < 4 ? '0-4 m' : d < 10 ? '4-10 m' : d < 30 ? '10-30 m' : d < 100 ? '30-100 m' : '';
    if (key) bins[key].push(px[i + 1] - cpu);
  }
  out.heightErrorCm = Object.fromEntries(
    Object.entries(bins).map(([k, v]) => {
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      const max = v.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
      return [k, { n: v.length, mean: +(mean * 100).toFixed(2), max: +(max * 100).toFixed(2) }];
    }),
  );
  ft.dispose();

  // ---- image differences
  const rt = new THREE.WebGLRenderTarget(width, height);
  const grab = async (prepare?: () => void) => {
    shoot(rt, prepare);
    const b = new Uint8Array(width * height * 4);
    await renderer.readRenderTargetPixelsAsync(rt, 0, 0, width, height, b);
    return b;
  };
  const diff = (a: Uint8Array, b: Uint8Array) => {
    let changed = 0;
    let max = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      if (d > 8) changed++;
      max = Math.max(max, d);
    }
    return { changedPixels: changed, share: `${((400 * changed) / a.length).toFixed(4)} %`, maxDelta: max };
  };
  const base = await grab();
  out.repeat = diff(base, await grab()); // control: must be zero
  out.zFight = diff(base, await grab(() => world.terrain.reverseDrawOrder()));
  origin.x += c.x > origin.x ? 16 : -16;
  origin.z += c.z > origin.z ? 16 : -16;
  origin.elevation += 16;
  origin.version++;
  out.jitter = diff(base, await grab());
  rt.dispose();
  resume();
  console.log(out);
  return out;
}
