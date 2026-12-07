export const variant = 'ember-odds';
export const statsOptions = {};

export function startingStats(settings) {
  if (Object.keys(settings).length) throw new Error('Starting stats are available in Ember Lite');
  return {};
}
