import { useId, type CSSProperties } from 'react';
import type { MoveMode } from '../scene/FirstPersonController';
import type { Quality, Settings } from '../scene/World';

function clock(h: number): string {
  const m = Math.round(h * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function Slider(p: { label: string; min: number; max: number; step: number; value: number; text: string; onChange: (v: number) => void }) {
  const id = useId();
  const style = { '--progress': `${((p.value - p.min) / (p.max - p.min)) * 100}%` } as CSSProperties;
  return (
    <div className="slider">
      <label htmlFor={id}>{p.label}</label>
      <output htmlFor={id}>{p.text}</output>
      <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} style={style} aria-valuetext={p.text} onChange={(e) => p.onChange(e.target.valueAsNumber)} />
    </div>
  );
}

function Choice<T extends string>(p: { legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend>{p.legend}</legend>
      {p.options.map(([v, label]) => (
        <label key={v}>
          <input type="radio" name={name} value={v} checked={p.value === v} onChange={() => p.onChange(v)} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function ControlPanel({ settings: s, sunElevation, onChange }: { settings: Settings; sunElevation: number; onChange: (p: Partial<Settings>) => void }) {
  return (
    <section className="panel controls" aria-label="Controls">
      <Slider
        label="Local solar time"
        min={0}
        max={24}
        step={0.05}
        value={s.solarTime}
        text={`${clock(s.solarTime)}, sun ${sunElevation.toFixed(1).replace('-', '−')}°`}
        onChange={(solarTime) => onChange({ solarTime })}
      />
      <Slider
        label="Vertical exaggeration"
        min={1}
        max={5}
        step={0.1}
        value={s.verticalExaggeration}
        text={s.verticalExaggeration === 1 ? '1.0× (true scale)' : `${s.verticalExaggeration.toFixed(1)}×`}
        onChange={(verticalExaggeration) => onChange({ verticalExaggeration })}
      />
      <Choice<MoveMode>
        legend="Move"
        value={s.mode}
        options={[['walk', 'Walk 1.4 m/s'], ['rover', 'Rover 8 m/s'], ['fly', 'Fly 500 m/s']]}
        onChange={(mode) => onChange({ mode })}
      />
      <Choice<Quality>
        legend="Terrain detail"
        value={s.quality}
        options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]}
        onChange={(quality) => onChange({ quality })}
      />
      <label className="check">
        <input type="checkbox" checked={s.rig} onChange={(e) => onChange({ rig: e.target.checked })} />
        Scale rig: 1.8 m astronaut, 3 × 2 m rover
      </label>
      <label className="check">
        <input type="checkbox" checked={s.frost} onChange={(e) => onChange({ frost: e.target.checked })} />
        Morning frost in the caldera (before 11:30)
      </label>
      <p>Drag to look, scroll to zoom, WASD to move. In fly mode, E climbs and Q descends.</p>
    </section>
  );
}
