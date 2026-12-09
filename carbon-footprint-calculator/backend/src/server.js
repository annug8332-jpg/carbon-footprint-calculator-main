'use strict';

const { connect, seedFactors, factorCount } = require('./db');
const { createApp } = require('./app');

async function main() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 16) {
    throw new Error('JWT_SECRET must be set to a long random string (16+ characters).');
  }

  const { db } = await connect();
  if ((await factorCount(db)) === 0) {
    const n = await seedFactors(db);
    console.log(`Seeded ${n} sample emission factors.`);
  }

  const app = createApp({ db, jwtSecret });
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Carbon Footprint Calculator API listening on port ${port}`);
  });
}

main().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
