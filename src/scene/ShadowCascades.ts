import * as THREE from 'three';
import type { SharedUniforms } from './uniforms';

export const CASTER_LAYER = 1;
const RES = 2048;
const HALF = [11, 90];
/** Snap steps divide the 16 m origin cell, so a rebase cannot shift shadows. */
const SNAP = [1, 8];
const DEPTH = 300;

/** Two sun-aligned depth maps for rocks and the reference rig. */
export class ShadowCascades {
  private readonly targets: THREE.WebGLRenderTarget[];
  private readonly cams: THREE.OrthographicCamera[];
  private readonly material = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private readonly u: SharedUniforms;
  private key = ['', ''];

  constructor(u: SharedUniforms) {
    this.u = u;
    this.targets = HALF.map(() => {
      const t = new THREE.WebGLRenderTarget(RES, RES, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      t.depthTexture = new THREE.DepthTexture(RES, RES, THREE.UnsignedIntType);
      t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter;
      return t;
    });
    this.cams = HALF.map((h) => {
      const c = new THREE.OrthographicCamera(-h, h, h, -h, 0, 2 * DEPTH);
      c.layers.set(CASTER_LAYER);
      return c;
    });
    u.uShadow0.value = this.targets[0].depthTexture;
    u.uShadow1.value = this.targets[1].depthTexture;
  }

  /** `version` changes whenever casters move (rebase, streaming, exaggeration). */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, version: string): void {
    const sun = this.u.uSunDir.value;
    const cam = this.u.uCam.value;
    HALF.forEach((_, i) => {
      // Maps are re-rendered only when the viewer crosses a snap step.
      const q = SNAP[i];
      const cx = Math.round(cam.x / q) * q;
      const cy = Math.round(cam.y / q) * q;
      const cz = Math.round(cam.z / q) * q;
      const key = `${version}|${cx},${cy},${cz}|${sun.x.toFixed(5)},${sun.y.toFixed(5)}`;
      if (key === this.key[i]) return;
      this.key[i] = key;
      const c = this.cams[i];
      const s = sun.y > 0.01 ? sun : new THREE.Vector3(sun.x, 0.01, sun.z).normalize();
      c.position.set(cx, cy, cz).addScaledVector(s, DEPTH);
      c.up.set(0, 0, 1);
      c.lookAt(cx, cy, cz);
      c.updateMatrixWorld();
      const m = i === 0 ? this.u.uShadowMat0.value : this.u.uShadowMat1.value;
      m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(c.projectionMatrix)
        .multiply(c.matrixWorldInverse);
      renderer.setRenderTarget(this.targets[i]);
      renderer.clear();
      scene.overrideMaterial = this.material;
      renderer.render(scene, c);
      scene.overrideMaterial = null;
      renderer.setRenderTarget(null);
    });
  }
}
