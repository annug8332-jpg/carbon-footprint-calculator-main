'use strict';

const { toScaled, mul, toNumber } = require('./decimal');

/**
 * LABELLED MOCK of the assistive feature.
 *
 * This does NOT call any AI API. It applies a few fixed rules to the user's
 * numbers and always reports `source: "mock"`, so the app never pretends to be
 * a live AI. To swap in a real API later, replace this function and change the
 * `source` value.
 */
function buildSuggestions(rows) {
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  const q = (key) => (byKey[key] ? byKey[key].quantity : 0);
  const f = (key) => (byKey[key] ? byKey[key].factor : 0);
  const saving = (qty, perUnit) => toNumber(mul(toScaled(qty), toScaled(perUnit)));
  const out = [];

  if (q('car_km') > 0 && f('car_km') > f('bus_km')) {
    out.push({
      title: 'Take the bus instead of the car',
      detail: `Moving your ${q('car_km')} km of car travel onto the bus cuts emissions every week.`,
      estimated_saving_kg: saving(q('car_km'), f('car_km') - f('bus_km')),
    });
  }

  if (q('meat_meals') > 0 && f('meat_meals') > f('veg_meals')) {
    const swap = Math.ceil(q('meat_meals') / 2);
    out.push({
      title: 'Swap some meat meals for vegetarian ones',
      detail: `Replacing ${swap} of your ${q('meat_meals')} meat meals with vegetarian options lowers your diet footprint.`,
      estimated_saving_kg: saving(swap, f('meat_meals') - f('veg_meals')),
    });
  }

  if (q('electricity_kwh') > 0) {
    out.push({
      title: 'Trim electricity use by about 15%',
      detail: 'Switch off idle chargers, fans and lights, and use daylight where you can.',
      estimated_saving_kg: saving(q('electricity_kwh') * 0.15, f('electricity_kwh')),
    });
  }

  if (q('bus_km') > 0 && f('bus_km') > f('cycle_km')) {
    const shift = q('bus_km') * 0.2;
    out.push({
      title: 'Cycle or walk the shortest bus trips',
      detail: 'Covering about a fifth of your bus distance on foot or by bike removes those emissions entirely.',
      estimated_saving_kg: saving(shift, f('bus_km') - f('cycle_km')),
    });
  }

  out.sort((a, b) => b.estimated_saving_kg - a.estimated_saving_kg);

  if (out.length === 0) {
    return [
      {
        title: 'Your week is already low-carbon',
        detail: 'Nothing obvious to change here. Keep it up, and try logging a fuller week to find savings.',
        estimated_saving_kg: 0,
      },
    ];
  }
  return out.slice(0, 3);
}

module.exports = { buildSuggestions };
