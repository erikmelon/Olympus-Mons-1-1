import * as THREE from 'three';
import { skyFragment, skyVertex } from '../shaders/sky.glsl';

/** Full-screen sky evaluated along each view ray, drawn behind the terrain. */
export class SkyDome {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(uniforms: Record<string, THREE.IUniform>) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uInvViewProj: { value: new THREE.Matrix4() }, uPixelAngle: { value: 0.001 } },
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        glslVersion: THREE.GLSL3,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10; // after the terrain, so hidden sky costs nothing
  }

  update(camera: THREE.PerspectiveCamera, heightPx: number): void {
    const u = this.mesh.material.uniforms;
    // Rotation only: directions, not positions, and no large translations.
    const m = u.uInvViewProj.value as THREE.Matrix4;
    m.extractRotation(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    u.uPixelAngle.value = (camera.fov * Math.PI) / 180 / heightPx;
  }
}
