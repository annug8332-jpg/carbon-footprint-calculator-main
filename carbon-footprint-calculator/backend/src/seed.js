'use strict';

/**
 * npm run seed              -> load the sample emission factors
 * npm run seed -- --demo    -> also create a demo student with two scenarios
 *
 * Safe to run more than once. Needs MONGODB_URI in the environment.
 */

const bcrypt = require('bcryptjs');
const { connect, seedFactors } = require('./db');
const { isoWeek } = require('./app');

async function main() {
  const { client, db } = await connect();
  try {
    const count = await seedFactors(db);
    console.log(`Emission factors ready (${count} rows).`);

    if (process.argv.includes('--demo')) {
      const email = 'demo@college.edu';
      const password = 'demo12345';

      if (await db.collection('users').findOne({ email })) {
        console.log(`Demo user already exists (${email}).`);
      } else {
        const now = new Date().toISOString();
        const { insertedId } = await db.collection('users').insertOne({
          name: 'Demo Student',
          email,
          password_hash: bcrypt.hashSync(password, 10),
          created_at: now,
        });
        const week = isoWeek();
        const mk = (label, acts) => ({
          user_id: insertedId,
          label,
          week,
          created_at: now,
          activities: acts.map(([type, amount, unit]) => ({ type, amount, unit })),
        });
        await db.collection('scenarios').insertMany([
          mk('Current Week', [['car_km', 40, 'km'], ['bus_km', 10, 'km'], ['electricity_kwh', 20, 'kWh'], ['meat_meals', 10, 'meals'], ['veg_meals', 8, 'meals']]),
          mk('Better Week', [['bus_km', 40, 'km'], ['cycle_km', 10, 'km'], ['electricity_kwh', 17, 'kWh'], ['meat_meals', 4, 'meals'], ['veg_meals', 14, 'meals']]),
        ]);
        console.log(`Demo user created: ${email} / ${password} (2 scenarios).`);
      }
    }
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
