import * as THREE from 'three';
import { SkyDome } from '../atmosphere/SkyDome';
import { SunVisibility } from '../atmosphere/SunVisibility';
import { exposureFor, sunDirection } from '../atmosphere/model';
import { DEG, horizonDistance, pressureAt } from '../planet/constants';
import { FloatingOrigin } from '../planet/floatingOrigin';
import { Ground } from '../terrain/Ground';
import { MacroClipmap } from '../terrain/MacroClipmap';
import { DRAW_DISTANCE, TerrainMesh } from '../terrain/TerrainMesh';
import { loadDem, planetToLatLon } from '../terrain/dem';
import { sampleTerrain } from '../terrain/heightSource';
import { MicroUniforms } from '../terrain/micro';
import { findLandmarks, presetViewpoints, type Landmarks, type PresetId, type Viewpoint } from '../terrain/viewpoints';
import { FirstPersonController, type MoveMode } from './FirstPersonController';
import { Rocks } from './Rocks';
import { ScaleRig } from './ScaleRig';
import { ShadowCascades } from './ShadowCascades';
import { createSharedUniforms, type SharedUniforms } from './uniforms';

export interface Settings {
  solarTime: number;
  verticalExaggeration: number;
  mode: MoveMode;
  rig: boolean;
  frost: boolean;
  quality: Quality;
}
export type Quality = 'low' | 'medium' | 'high';
const CELLS = { low: 32, medium: 64, high: 128 } as const;

export interface Telemetry {
  elevation: number;
  altitude: number;
  pressure: number;
  summitKm: number;
  /** Horizon for this eye height over level ground (km). */
  horizonLevelKm: number;
  /** Horizon of the datum sphere (km); null below datum. */
  horizonDatumKm: number | null;
  slopeRegional: number;
  slopeLocal: number;
  sunElevation: number;
  heading: number;
  fov: number;
  /** Null until enough frames have been timed. */
  fps: number | null;
}

export interface WorldStatus {
  phase: 'loading' | 'ready' | 'error';
  progress: number;
  preset: PresetId | null;
  source: string;
  message?: string;
}

const wrap = (v: number, m: number) => ((v % m) + m) % m;

/** Owns the renderer and wires terrain, sky, rocks and controls together. */
export class World {
  settings: Settings;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, DRAW_DISTANCE * 1.1);
  readonly controller: FirstPersonController;
  readonly origin = new FloatingOrigin();
  landmarks!: Landmarks;
  ground!: Ground;
  terrain!: TerrainMesh;
  onStatus: (s: WorldStatus) => void = () => {};
  onTelemetry: (t: Telemetry) => void = () => {};
  /** Presets suggest a time of day; the UI mirrors it. */
  onSolarTime: (t: number) => void = () => {};

  private views!: Record<PresetId, Viewpoint>;
  private macro!: MacroClipmap;
  private micro = new MicroUniforms();
  private u!: SharedUniforms;
  private readonly sunPrev = { value: new THREE.Vector3() };
  readonly scene = new THREE.Scene();
  private sky!: SkyDome;
  private sun!: SunVisibility;
  private rocks!: Rocks;
  private rig!: ScaleRig;
  private shadows!: ShadowCascades;
  private readonly canvas: HTMLCanvasElement;
  private status: WorldStatus = { phase: 'loading', progress: 0, preset: null, source: '' };
  private raf = 0;
  private last = 0;
  private lastTelemetry = 0;
  private frameMs = 16;
  /** Frames averaged into frameMs since the last load; it starts as a guess. */
  private framesTimed = 0;
  private slowFor = 0;
  private trial: { ms: number; scale: number; until: number } | null = null;
  private holdUntil = 0;
  private scale = 1;
  private applied = { ve: 0, rig: false, sun: '', origin: -1, macro: 0 };
  private macroVersion = 0;
  private disposed = false;
  private paused = false;

  constructor(canvas: HTMLCanvasElement, settings: Settings) {
    this.canvas = canvas;
    this.settings = { ...settings };
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.NoToneMapping; // shaders encode sRGB themselves
    this.renderer.setClearColor(0x000000);
    this.controller = new FirstPersonController(canvas);
    this.controller.setMode(settings.mode);
  }

  private setStatus(s: Partial<WorldStatus>): void {
    this.status = { ...this.status, ...s };
    if (!this.disposed) this.onStatus(this.status);
  }

  async start(preset: PresetId): Promise<void> {
    if (!this.renderer.extensions.has('OES_texture_float_linear')) {
      throw new Error('This GPU cannot filter 32-bit float textures (OES_texture_float_linear), which the terrain needs.');
    }
    const dem = await loadDem().catch((e: unknown) => {
      console.error(e);
      this.setStatus({ message: `Heightmap ignored: ${e instanceof Error ? e.message : String(e)}` });
      return null;
    });
    if (this.disposed) return;
    this.setStatus({ source: dem ? `Heightmap (${dem.source}, ${dem.width}×${dem.height})` : 'Analytic MOLA-profile model' });
    const s = { h: 0, rock: 0 };
    this.landmarks = findLandmarks((x, z) => sampleTerrain(dem, x, z, 500, s).h);
    this.views = presetViewpoints(this.landmarks, (x, z) => sampleTerrain(dem, x, z, 16, s).h);

    this.macro = new MacroClipmap(dem);
    this.ground = new Ground(this.macro);
    this.u = createSharedUniforms(this.macro, this.micro);
    // The visibility pass renders into uSunVis, so it must not also bind it.
    const { uSunVis: _omit, uShadow0: _a, uShadow1: _b, ...marchUniforms } = this.u;
    this.sun = new SunVisibility(marchUniforms, this.sunPrev);
    this.u.uSunVis.value = this.sun.target.texture;
    this.shadows = new ShadowCascades(this.u);
    this.terrain = new TerrainMesh(this.u);
    this.sky = new SkyDome(this.u);
    this.rocks = new Rocks(this.u);
    this.rig = new ScaleRig(this.u);
    this.scene.add(this.terrain.mesh, this.sky.mesh, this.rocks.group, this.rig.group);
    this.scene.matrixWorldAutoUpdate = true;
    this.macro.onLevel = (k) => {
      this.sun.invalidate(k);
      this.macroVersion++;
    };
    this.setQuality(this.settings.quality);
    await this.goTo(preset);
    if (this.disposed) return;
    this.last = performance.now();
    this.loop(this.last);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.controller.dispose();
    this.macro?.dispose();
    this.renderer.dispose();
  }

  setQuality(q: Quality): void {
    this.settings.quality = q;
    this.terrain?.setCells(CELLS[q]);
  }

  async goTo(id: PresetId): Promise<void> {
    const v = this.views[id];
    this.setStatus({ phase: 'loading', progress: 0, preset: id });
    if (!(await this.macro.travel(v.x, v.z, (progress) => this.setStatus({ progress }))) || this.disposed) return;
    this.controller.stand(v.x, v.z, v.azimuth, v.pitch);
    this.rig.place(v.x, v.z, v.azimuth);
    this.rocks.reset();
    this.frameMs = 16; // loading hitches must not lower the resolution
    this.framesTimed = 0;
    this.slowFor = 0;
    this.trial = null;
    this.settings.solarTime = v.solarTime;
    this.onSolarTime(v.solarTime);
    this.step(0);
    this.sun.update(this.renderer, Infinity);
    this.setStatus({ phase: 'ready', progress: 1 });
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.paused) return;
    const dt = Math.min((now - this.last) / 1000, 0.25);
    this.adapt(now - this.last);
    this.last = now;
    this.controller.update(dt, this.ground);
    this.macro.follow(this.controller.x, this.controller.z);
    this.render();
    if (now - this.lastTelemetry > 100) {
      this.lastTelemetry = now;
      this.onTelemetry(this.telemetry());
    }
  };

  /** Lowers render resolution when frames run long, restores it when idle. */
  private adapt(ms: number): void {
    if (ms > 250 || document.hidden || this.status.phase !== 'ready') return;
    // Plain mean at first, so the starting guess leaves no trace.
    this.frameMs += (ms - this.frameMs) * Math.max(0.08, 1 / ++this.framesTimed);
    this.slowFor = this.frameMs > 30 ? this.slowFor + 1 : this.frameMs < 19 ? this.slowFor - 1 : 0;
    const now = this.last;
    if (this.trial && now > this.trial.until) {
      // Hardly faster at lower resolution: the cap is elsewhere (vsync, throttling),
      // so take the pixels back and leave the scale alone for a while.
      if (this.frameMs > this.trial.ms * 0.85) {
        this.scale = this.trial.scale;
        this.holdUntil = now + 20_000;
      }
      this.trial = null;
      this.slowFor = 0;
    } else if (!this.trial && now > this.holdUntil && this.slowFor > 25 && this.scale > 0.5) {
      this.trial = { ms: this.frameMs, scale: this.scale, until: now + 1_500 };
      this.scale = Math.max(0.5, this.scale * 0.8);
      this.slowFor = 0;
    } else if (this.slowFor < -180 && this.scale < 1) {
      this.scale = Math.min(1, this.scale * 1.12);
      this.slowFor = 0;
    }
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * this.scale;
    const w = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(w, h, false);
    }
  }

  /** Brings every anchor-relative quantity up to date for the current camera. */
  private step(rockBudgetMs: number): void {
    const { controller: c, ground, origin, settings, u } = this;
    const ve = settings.verticalExaggeration;
    const g = ground.height(c.x, c.z);
    origin.follow(c.x, c.z, g);
    const rebased = origin.version !== this.applied.origin;
    if (rebased) {
      this.applied.origin = origin.version;
      this.micro.setAnchor(origin.x, origin.z);
      u.uRipplePhase.value = this.micro.ripplePhase;
      u.uAnchorElev.value = origin.elevation;
      u.uCaldera.value.set(-origin.x, -origin.z);
      u.uGravel.value.set(wrap(origin.x, 4096), wrap(origin.z, 4096));
    }
    this.macro.updateTransforms(origin);

    // Camera near the scene origin; only the ground is exaggerated, not the eye.
    const cam = this.camera;
    cam.position.set(c.x - origin.x, ve * (g - origin.elevation) + c.altitude, c.z - origin.z);
    const cp = Math.cos(c.pitch);
    cam.up.set(0, 1, 0);
    cam.lookAt(cam.position.x + Math.sin(c.yaw) * cp, cam.position.y + Math.sin(c.pitch), cam.position.z - Math.cos(c.yaw) * cp);
    cam.fov = c.fov;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    u.uCam.value.copy(cam.position);
    u.uCamElev.value = g + c.altitude;
    u.uCamAlt.value = c.altitude;
    u.uVE.value = ve;

    // Sun, exposure, long-range shadows.
    const { lat } = planetToLatLon(c.x, c.z);
    const sunKey = `${settings.solarTime.toFixed(3)}|${lat.toFixed(1)}|${ve}|${settings.frost}`;
    if (sunKey !== this.applied.sun) {
      this.applied.sun = sunKey;
      u.uSunDir.value.copy(sunDirection(lat, settings.solarTime));
      // Frost survives where the sun arrived less than ~40 minutes ago.
      this.sunPrev.value.copy(settings.frost ? sunDirection(lat, settings.solarTime - 0.7) : u.uSunDir.value);
      this.sun.invalidate();
    }
    const t = settings.solarTime;
    u.uFrost.value = settings.frost ? Math.min(1, Math.max(0, (t - 3) / 1.5)) * Math.min(1, Math.max(0, (11.5 - t) / 2.5)) : 0;
    // Eyes and cameras stop down when they face the glare around the sun.
    const sun = u.uSunDir.value;
    const facing = Math.max(0, Math.sin(c.yaw) * cp * sun.x + Math.sin(c.pitch) * sun.y - Math.cos(c.yaw) * cp * sun.z);
    u.uExposure.value = exposureFor(g + c.altitude, sun.y) / (1 + 1.1 * facing ** 5);

    // Rig, then rocks (which keep clear of it).
    const rigChanged = settings.rig !== this.applied.rig;
    const veChanged = ve !== this.applied.ve;
    const macroChanged = this.macroVersion !== this.applied.macro;
    this.rig.group.visible = settings.rig;
    if (settings.rig && (rebased || rigChanged || veChanged || macroChanged)) this.rig.update(origin, ground, ve);
    this.applied = { ...this.applied, rig: settings.rig, ve, macro: this.macroVersion };
    if (rockBudgetMs > 0) this.rocks.update(c.x, c.z, c.altitude, origin, ground, ve, this.rig.footprints, veChanged || rigChanged, rockBudgetMs);
  }

  /** Draws one frame for the current state. */
  render(): void {
    this.resize();
    this.prepareFrame();
    this.renderer.render(this.scene, this.camera);
  }

  /** Updates everything a frame needs, optionally for an off-screen size. */
  prepareFrame(width = this.canvas.width, height = this.canvas.height): void {
    this.camera.aspect = width / height;
    this.step(6);
    const { controller: c, renderer } = this;
    this.sun.update(renderer, 3);
    this.shadows.update(renderer, this.scene, `${this.rocks.version}|${this.origin.version}|${this.settings.rig}|${this.settings.verticalExaggeration}`);
    this.terrain.update(this.camera, this.origin, this.ground, c.x, c.z, c.altitude, this.settings.verticalExaggeration);
    this.sky.update(this.camera, height);
  }

  /** Test hook: stops the frame loop; returns a function that resumes it. */
  pause(): () => void {
    this.paused = true;
    return () => (this.paused = false);
  }

  /** Test hook: finish all deferred work so a frame is fully converged. */
  settle(): void {
    for (let i = 0; i < 60; i++) this.step(50);
    this.sun.update(this.renderer, Infinity);
  }

  telemetry(): Telemetry {
    const c = this.controller;
    const g = this.ground.height(c.x, c.z);
    const eye = g + c.altitude;
    const s = this.landmarks.summit;
    return {
      elevation: g,
      altitude: c.altitude,
      pressure: pressureAt(eye),
      summitKm: Math.hypot(c.x - s.x, c.z - s.z) / 1000,
      horizonLevelKm: horizonDistance(c.altitude) / 1000,
      horizonDatumKm: eye > 0 ? horizonDistance(eye) / 1000 : null,
      slopeRegional: this.ground.slope(c.x, c.z, 2_000),
      slopeLocal: this.ground.slope(c.x, c.z, 1),
      sunElevation: Math.asin(this.u.uSunDir.value.y) / DEG,
      heading: ((c.yaw / DEG) % 360 + 360) % 360,
      fov: c.fov,
      fps: this.framesTimed >= 20 ? 1000 / this.frameMs : null,
    };
  }

}
