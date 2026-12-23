import * as THREE from 'three';
import { createColumnLut } from '../atmosphere/model';
import { MicroUniforms } from '../terrain/micro';
import type { MacroClipmap } from '../terrain/MacroClipmap';

/** One set of uniform objects shared by reference across every material. */
export function createSharedUniforms(macro: MacroClipmap, micro: MicroUniforms) {
  return {
    uCam: { value: new THREE.Vector3() },
    uCamElev: { value: 0 },
    uCamAlt: { value: 0 },
    uAnchorElev: { value: 0 },
    uVE: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uExposure: { value: 1 },
    uMacro: { value: macro.texture },
    uMacroXf: { value: macro.xf },
    uOctCell: { value: micro.cell },
    uOctFrac: { value: micro.frac },
    uOctRot: { value: micro.rot },
    uRipplePhase: { value: 0 },
    uColumns: { value: createColumnLut() },
    uSunVis: { value: null as THREE.Texture | null },
    uShadow0: { value: null as THREE.Texture | null },
    uShadow1: { value: null as THREE.Texture | null },
    uShadowMat0: { value: new THREE.Matrix4() },
    uShadowMat1: { value: new THREE.Matrix4() },
    uFrost: { value: 0 },
    uCaldera: { value: new THREE.Vector2() },
    uGravel: { value: new THREE.Vector2() },
  };
}
export type SharedUniforms = ReturnType<typeof createSharedUniforms>;
