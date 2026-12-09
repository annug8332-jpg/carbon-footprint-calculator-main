'use strict';

/**
 * Default (sample) emission factors. These are EXAMPLE numbers for a student
 * project, not official figures. They are copied into the `factors` table by
 * the seed step, and the Methodology page reads them back through the API.
 *
 * `label`, `category` and `unit` are display details kept in code, so the
 * `factors` table matches the brief exactly:
 *   factors(id, type, kg_co2e_per_unit, source, version)
 */
const DEFAULT_FACTORS = [
  {
    type: 'car_km',
    label: 'Car Travel',
    category: 'Transport',
    unit: 'km',
    kg_co2e_per_unit: 0.2,
    source: 'Sample Campus Transport Dataset (Passenger Car Average)',
    version: 'v2024.1',
  },
  {
    type: 'bus_km',
    label: 'Bus Travel',
    category: 'Transport',
    unit: 'km',
    kg_co2e_per_unit: 0.1,
    source: 'Sample Transit Emission Factors (10 km @ 0.1 kg/km = 1 kg)',
    version: 'v2024.1',
  },
  {
    type: 'cycle_km',
    label: 'Cycle / Walk',
    category: 'Transport',
    unit: 'km',
    kg_co2e_per_unit: 0,
    source: 'Zero Direct Tailpipe Emissions Standard',
    version: 'v2024.1',
  },
  {
    type: 'electricity_kwh',
    label: 'Electricity Used',
    category: 'Energy',
    unit: 'kWh',
    kg_co2e_per_unit: 0.5,
    source: 'Sample Grid Electricity Factor',
    version: 'v2024.1',
  },
  {
    type: 'meat_meals',
    label: 'Meat Meals',
    category: 'Diet',
    unit: 'meals',
    kg_co2e_per_unit: 2.5,
    source: 'Sample Dietary Lifecycle Assessment',
    version: 'v2024.1',
  },
  {
    type: 'veg_meals',
    label: 'Vegetarian Meals',
    category: 'Diet',
    unit: 'meals',
    kg_co2e_per_unit: 0.5,
    source: 'Sample Dietary Lifecycle Assessment',
    version: 'v2024.1',
  },
];

/** type -> { label, category, unit } */
const META = Object.fromEntries(
  DEFAULT_FACTORS.map((f) => [f.type, { label: f.label, category: f.category, unit: f.unit }])
);

function metaFor(type) {
  return META[type] || { label: type, category: 'Other', unit: 'unit' };
}

module.exports = { DEFAULT_FACTORS, metaFor };
