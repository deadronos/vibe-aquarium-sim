import { useEffect } from 'react';
import { MAX_STOCK, effectiveSpecies, totalFishCount } from '../sim/customization';
import type { SpeciesId } from '../sim/customization';
import { PLANTS, ROCKS } from '../sim/aquascape';
import { useAquarium } from '../state/store';

const NUDGE = 0.03;

const itemLabel = (item: string) => {
  if (item === 'wood') return 'Driftwood';
  if (item.startsWith('rock:')) return `Rock ${Number(item.slice(5)) + 1}`;
  if (item.startsWith('plant:')) return `Plant ${Number(item.slice(6)) + 1}`;
  return item;
};

const LAYOUT_ITEMS = [
  'wood',
  ...ROCKS.map((_, i) => `rock:${i}`),
  ...PLANTS.slice(0, -1).map((_, i) => `plant:${i}`),
];

/**
 * Compact tank customisation drawer: adjust fish counts per species (respecting the stocking
 * cap) and toggle aquascape edit mode to drag or nudge rocks, driftwood and plants.
 */
export const Customizer = ({ onClose }: { onClose: () => void }) => {
  const customization = useAquarium((s) => s.customization);
  const editMode = useAquarium((s) => s.editMode);
  const selectedItem = useAquarium((s) => s.selectedItem);
  const setSpeciesCount = useAquarium((s) => s.setSpeciesCount);
  const setEditMode = useAquarium((s) => s.setEditMode);
  const setSelectedItem = useAquarium((s) => s.setSelectedItem);
  const setRockOffset = useAquarium((s) => s.setRockOffset);
  const setPlantOffset = useAquarium((s) => s.setPlantOffset);
  const setWoodOffset = useAquarium((s) => s.setWoodOffset);
  const resetCustomization = useAquarium((s) => s.resetCustomization);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const total = totalFishCount(customization);
  const species = effectiveSpecies(customization);

  const stepSpecies = (id: SpeciesId, delta: number) => {
    setSpeciesCount(id, customization.fishCounts[id] + delta);
  };

  const nudge = (dx: number, dz: number) => {
    if (!selectedItem) return;
    if (selectedItem === 'wood') {
      const [ox, oz] = customization.woodOffset;
      setWoodOffset(ox + dx, oz + dz);
    } else if (selectedItem.startsWith('rock:')) {
      const idx = Number(selectedItem.slice(5));
      const [ox, oz] = customization.rockOffsets[idx] ?? [0, 0];
      setRockOffset(idx, ox + dx, oz + dz);
    } else if (selectedItem.startsWith('plant:')) {
      const idx = Number(selectedItem.slice(6));
      const [ox, oz] = customization.plantOffsets[idx] ?? [0, 0];
      setPlantOffset(idx, ox + dx, oz + dz);
    }
  };

  return (
    <aside className="hud__customizer" role="dialog" aria-label="Customise tank">
      <div className="hud__customizer-head">
        <h2>Customise tank</h2>
        <button className="button" onClick={onClose} aria-label="Close customiser">
          Done
        </button>
      </div>

      <section className="hud__customizer-section">
        <div className="hud__customizer-label">
          <span>Fish school</span>
          <span className="hud__customizer-meta">
            {total} / {MAX_STOCK}
          </span>
        </div>
        {species.map((sp) => (
          <div key={sp.id} className="hud__customizer-row">
            <span>{sp.label}</span>
            <div className="hud__stepper">
              <button
                className="button"
                aria-label={`Remove ${sp.label}`}
                disabled={sp.count <= 0 || total <= 1}
                onClick={() => stepSpecies(sp.id, -1)}
              >
                −
              </button>
              <span className="hud__stepper-val">{sp.count}</span>
              <button
                className="button"
                aria-label={`Add ${sp.label}`}
                disabled={total >= MAX_STOCK}
                onClick={() => stepSpecies(sp.id, 1)}
              >
                +
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="hud__customizer-section">
        <div className="hud__customizer-label">
          <span>Aquascape layout</span>
          <button
            className={`button hud__chip ${editMode ? 'is-active' : ''}`}
            aria-pressed={editMode}
            onClick={() => setEditMode(!editMode)}
          >
            {editMode ? 'Editing' : 'Edit layout'}
          </button>
        </div>
        {editMode && (
          <>
            <p className="hud__customizer-help">
              Drag rocks, driftwood or green plant markers inside the tank, or select and nudge:
            </p>
            <div className="hud__customizer-items">
              {LAYOUT_ITEMS.map((item) => (
                <button
                  key={item}
                  className={`button hud__chip ${selectedItem === item ? 'is-active' : ''}`}
                  onClick={() => setSelectedItem(item)}
                >
                  {itemLabel(item)}
                </button>
              ))}
            </div>
            {selectedItem && (
              <div className="hud__nudge">
                <button className="button" onClick={() => nudge(-NUDGE, 0)} aria-label="Move left">
                  ←
                </button>
                <button className="button" onClick={() => nudge(0, -NUDGE)} aria-label="Move back">
                  ↑
                </button>
                <button
                  className="button"
                  onClick={() => nudge(0, NUDGE)}
                  aria-label="Move forward"
                >
                  ↓
                </button>
                <button className="button" onClick={() => nudge(NUDGE, 0)} aria-label="Move right">
                  →
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <button className="button" onClick={resetCustomization}>
        Reset defaults
      </button>
    </aside>
  );
};
