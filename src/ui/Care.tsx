import { useEffect, useMemo, useState } from 'react';
import { daylight } from '../scene/daylight';
import { simulation } from '../scene/fish/simulation';
import { ALGAE_VISIBLE, algaeLevel, fishNames } from '../sim/care';
import { hungerSlump } from '../sim/school';
import { SPECIES } from '../sim/species';
import { useAquarium } from '../state/store';

/** Species label for each school index; species are contiguous in the school. */
const SPECIES_OF = SPECIES.flatMap((s) => Array.from({ length: s.count }, () => s.label));

const describeMood = (index: number): string => {
  const { school } = simulation;
  if (index < 0 || index >= school.count) return 'Cruising';
  if (hungerSlump(school.hunger[index]!) > 0.35) return 'Hungry';
  if (daylight.fishActivity < 0.45) return 'Resting';
  if (school.effort[index]! > 0.72) return 'Darting';
  return 'Cruising';
};

/**
 * The tank's small care and atmosphere chips: tap/wipe the glass, toggle rain, and capture a photo.
 * They sit above the control bar so the phone bar keeps its two rows.
 */
export const CareActions = () => {
  const dirty = useAquarium((s) => algaeLevel(s.care, s.careNow) >= ALGAE_VISIBLE);
  const weather = useAquarium((s) => s.weather);
  const showCat = useAquarium((s) => s.showCat);
  const showCleaners = useAquarium((s) => s.showCleaners);
  const requestTap = useAquarium((s) => s.requestTap);
  const wipeGlass = useAquarium((s) => s.wipeGlass);
  const toggleWeather = useAquarium((s) => s.toggleWeather);
  const toggleCat = useAquarium((s) => s.toggleCat);
  const toggleCleaners = useAquarium((s) => s.toggleCleaners);
  const requestSnapshot = useAquarium((s) => s.requestSnapshot);
  return (
    <div className="hud__care" role="group" aria-label="Tank care">
      <button className="button hud__chip" onClick={requestTap} title="Tap the glass (T)">
        Tap the glass
      </button>
      {dirty && (
        <button className="button hud__chip" onClick={wipeGlass} title="Wipe the glass (W)">
          Wipe the glass
        </button>
      )}
      <button
        className={`button hud__chip ${weather === 'rain' ? 'is-active' : ''}`}
        onClick={toggleWeather}
        aria-pressed={weather === 'rain'}
        title="Toggle cozy rain on the window (R)"
      >
        {weather === 'rain' ? 'Rain on' : 'Rain'}
      </button>
      <button
        className={`button hud__chip ${showCat ? 'is-active' : ''}`}
        onClick={toggleCat}
        aria-pressed={showCat}
        title="Show or hide the visiting cat"
      >
        {showCat ? 'Cat on' : 'Cat off'}
      </button>
      <button
        className={`button hud__chip ${showCleaners ? 'is-active' : ''}`}
        onClick={toggleCleaners}
        aria-pressed={showCleaners}
        title="Show or hide the snails and shrimp"
      >
        {showCleaners ? 'Cleaners on' : 'Cleaners off'}
      </button>
      <button
        className="button hud__chip"
        onClick={requestSnapshot}
        title="Save a PNG snapshot of the aquarium (P)"
      >
        Snapshot
      </button>
    </div>
  );
};

/** In Follow mode: interactive fish card showing who the camera is on, mood, and prev/next controls. */
export const FishName = () => {
  const followed = useAquarium((s) => (s.viewpoint === 'follow' ? s.followedFish : null));
  const hovered = useAquarium((s) => (s.viewpoint === 'follow' ? s.hoveredFish : null));
  const nameSeed = useAquarium((s) => s.care.nameSeed);
  const cycleFollowedFish = useAquarium((s) => s.cycleFollowedFish);
  const names = useMemo(
    () => fishNames({ version: 1, since: 0, wipedAt: 0, nameSeed }, SPECIES_OF.length),
    [nameSeed]
  );
  const index = hovered ?? followed;
  const [, setMoodTick] = useState(0);

  useEffect(() => {
    if (index === null) return;
    const timer = window.setInterval(() => setMoodTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [index]);

  if (index === null) return null;
  const mood = describeMood(index);
  const isHoverPreview = hovered !== null && hovered !== followed;
  const text = `${names[index]} the ${SPECIES_OF[index]!.toLowerCase()}`;
  return (
    <div className="hud__fish-name" role="status">
      <button
        className="hud__fish-step"
        onClick={() => cycleFollowedFish(-1)}
        aria-label="Previous fish"
        title="Previous fish ([)"
      >
        ‹
      </button>
      <span className="hud__fish-info">
        <span>{isHoverPreview ? text : `Following ${text}`}</span>
        <span className="hud__fish-mood">{mood}</span>
      </span>
      <button
        className="hud__fish-step"
        onClick={() => cycleFollowedFish(1)}
        aria-label="Next fish"
        title="Next fish (])"
      >
        ›
      </button>
    </div>
  );
};
