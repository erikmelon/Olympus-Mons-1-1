import type { Telemetry } from '../scene/World';

const n = (v: number, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
const compass = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

function Row({ label, value, unit, note }: { label: string; value: string; unit: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <b>{value}</b> {unit}
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}

export function TelemetryPanel({ t, source, message }: { t: Telemetry; source: string; message?: string }) {
  return (
    <section className="panel telemetry" aria-label="Telemetry">
      <dl>
        <Row label="Elevation" value={n(t.elevation, 1)} unit="m" note={t.altitude > 2 ? `eye ${n(t.altitude)} m up` : 'above datum'} />
        <Row label="Pressure" value={n(t.pressure, 1)} unit="Pa" />
        <Row label="To summit" value={n(t.summitKm, 1)} unit="km" />
        <Row
          label="Horizon"
          value={n(t.horizonLevelKm, 1)}
          unit="km"
          note={t.horizonDatumKm === null ? 'on level ground' : `level; ${n(t.horizonDatumKm)} km over datum`}
        />
        <Row label="Slope" value={n(t.slopeRegional, 1)} unit="°" note={`per 2 km; ${n(t.slopeLocal, 1)}° underfoot`} />
        <Row label="Sun" value={n(t.sunElevation, 1)} unit="°" note="elevation" />
        <Row label="Facing" value={n(t.heading)} unit={`° ${compass(t.heading)}`} note={`${n(t.fov)}° lens`} />
      </dl>
      <p>
        {source}
        {t.fps !== null && ` · ${n(t.fps)} fps`}
      </p>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
