import type { PresetId } from '../terrain/viewpoints';

const PRESETS: { id: PresetId; name: string; note: string }[] = [
  { id: 'approach', name: 'Amazonis Planitia approach', note: '18 km from the basal scarp' },
  { id: 'flank', name: 'Mid-flank', note: 'Halfway up the shield' },
  { id: 'rim', name: 'Olympus Paterae rim', note: 'Edge of the summit caldera' },
];

export function PresetSwitcher({ active, onSelect }: { active: PresetId | null; onSelect: (id: PresetId) => void }) {
  return (
    <nav className="presets" aria-label="Viewpoints">
      {PRESETS.map((p) => (
        <button key={p.id} type="button" aria-current={active === p.id ? 'location' : undefined} onClick={() => onSelect(p.id)}>
          <strong>{p.name}</strong>
          <span>{p.note}</span>
        </button>
      ))}
    </nav>
  );
}
