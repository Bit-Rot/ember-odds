import {encounters as legacyEncounters, foes as legacyFoes} from './legacy-encounters.mjs';
import {eldritchEncounters, eldritchFoes} from './eldritch-catalogue.mjs';

export {encounterPools as legacyEncounterPools} from './legacy-encounters.mjs';

// Existing combat saves and fixed engine fixtures can still resolve retired IDs.
export const foes = {...legacyFoes, ...eldritchFoes};
export const encounters = {...legacyEncounters, ...eldritchEncounters};

export function enemyHealth(key,hp) {
  return Object.hasOwn(eldritchFoes,key) ? hp : Math.round(hp * 1.3);
}

const tiers = ['easy','hard','elite','boss'];
export const encounterPools = [1,2,3].map(act => Object.fromEntries(tiers.map(tier => [
  tier, Object.keys(eldritchEncounters).filter(key => {
    const encounter = eldritchEncounters[key];
    return encounter.act === act && encounter.tier === tier;
  }),
])));
