'use strict';

const { toScaled, mul, toNumber } = require('./decimal');
const { metaFor } = require('./catalog');

/**
 * factors:  rows from the `factors` table, in id order
 * amounts:  { [type]: number } (missing types count as 0)
 *
 * Returns rows in exactly the shape the frontend expects, plus the exact total.
 */
function computeRows(factors, amounts) {
  let total = 0n;
  const rows = factors.map((f) => {
    const meta = metaFor(f.type);
    const quantity = toScaled(amounts[f.type] || 0);
    const emissions = mul(quantity, toScaled(f.kg_co2e_per_unit));
    total += emissions;
    return {
      key: f.type,
      label: meta.label,
      category: meta.category,
      unit: meta.unit,
      factor: f.kg_co2e_per_unit,
      source: f.source,
      version: f.version,
      quantity: toNumber(quantity),
      emissions: toNumber(emissions),
    };
  });
  return { rows, total: toNumber(total), totalScaled: total };
}

module.exports = { computeRows };
