import { useEffect, useRef, useState } from 'react';
import { World, type Settings, type Telemetry, type WorldStatus } from '../scene/World';
import type { PresetId } from '../terrain/viewpoints';
import { ControlPanel } from './ControlPanel';
import { PresetSwitcher } from './PresetSwitcher';
import { TelemetryPanel } from './TelemetryPanel';

const DEFAULTS: Settings = {
  solarTime: 16.2,
  verticalExaggeration: 1,
  mode: 'walk',
  rig: true,
  frost: false,
  quality: 'medium',
};

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const [settings, setSettings] = useState(DEFAULTS);
  const [status, setStatus] = useState<WorldStatus>({ phase: 'loading', progress: 0, preset: 'approach', source: '' });
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [hud, setHud] = useState(true);

  useEffect(() => {
    let w: World;
    const fail = (e: unknown) => {
      console.error(e);
      setStatus({ phase: 'error', progress: 0, preset: null, source: '', message: e instanceof Error ? e.message : String(e) });
    };
    try {
      w = new World(canvas.current!, DEFAULTS);
    } catch (e) {
      fail(e);
      return;
    }
    world.current = w;
    w.onStatus = setStatus;
    w.onTelemetry = setTelemetry;
    w.onSolarTime = (solarTime) => setSettings((s) => ({ ...s, solarTime }));
    if (import.meta.env.DEV) {
      void import('../dev/verify').then(({ verify }) => Object.assign(window, { world: w, verify: () => verify(w) }));
    }
    w.start('approach').catch(fail);
    return () => w.dispose();
  }, []);

  const change = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    const w = world.current;
    if (!w) return;
    Object.assign(w.settings, patch);
    if (patch.mode) w.controller.setMode(patch.mode);
    if (patch.quality) w.setQuality(patch.quality);
  };
  const goTo = (id: PresetId) => void world.current?.goTo(id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyH') setHud((v) => !v);
      if (e.code === 'Digit1') change({ mode: 'walk' });
      if (e.code === 'Digit2') change({ mode: 'rover' });
      if (e.code === 'Digit3') change({ mode: 'fly' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <main>
      <canvas ref={canvas} tabIndex={0} aria-label="First-person view of Olympus Mons. Drag to look, W A S D to move." />
      {hud && status.phase !== 'error' && (
        <div className="hud">
          <PresetSwitcher active={status.preset} onSelect={goTo} />
          {telemetry && <TelemetryPanel t={telemetry} source={status.source} message={status.message} />}
          <ControlPanel settings={settings} sunElevation={telemetry?.sunElevation ?? 0} onChange={change} />
        </div>
      )}
      <button type="button" className="hud-toggle" aria-pressed={hud} onClick={() => setHud(!hud)}>
        {hud ? 'Hide HUD' : 'Show HUD'} <kbd>H</kbd>
      </button>
      {status.phase === 'loading' && (
        <div className="loading" role="status">
          <span>Building terrain around the viewpoint</span>
          <progress value={status.progress} max={1} />
        </div>
      )}
      {status.phase === 'error' && (
        <div className="loading" role="alert">
          <strong>The 3D view could not start</strong>
          <span>{status.message}</span>
        </div>
      )}
    </main>
  );
}
