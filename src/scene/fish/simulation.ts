import { FishSchool } from '../../sim/school';
import { FoodPool } from '../../sim/food';
import { createRandom } from '../../sim/random';
import { effectiveSpecies } from '../../sim/customization';
import type { TankCustomization } from '../../sim/customization';
import { SPECIES } from '../../sim/species';

/** The single running aquarium simulation, shared by the fish view, tank clicks and camera. */
export const simulation = {
  school: new FishSchool(SPECIES, createRandom(2024)),
  food: new FoodPool(createRandom(7)),
};

/** Rebuilds the fish school cleanly when the visitor changes species counts. */
export const rebuildSchool = (customization: TankCustomization) => {
  simulation.school = new FishSchool(effectiveSpecies(customization), createRandom(2024));
};
