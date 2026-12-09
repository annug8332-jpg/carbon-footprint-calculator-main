'use strict';

const { MongoClient } = require('mongodb');
const { DEFAULT_FACTORS } = require('./catalog');

const DEFAULT_DB_NAME = 'carbon_footprint';

/**
 * Connect to MongoDB and make sure the indexes exist.
 * Returns { client, db }.
 *
 * Collections (same shape as before, just documents instead of rows):
 *   users      { _id, name, email (unique), password_hash, created_at }
 *   scenarios  { _id, user_id, label, week, created_at, activities: [{type, amount, unit}] }
 *   factors    { _id, type (unique), kg_co2e_per_unit, source, version, order }
 *
 * Activities live inside their scenario document, so a scenario and its
 * activities are always saved (or deleted) together in one atomic write.
 */
async function connect({ uri = process.env.MONGODB_URI, dbName = process.env.MONGODB_DB || DEFAULT_DB_NAME } = {}) {
  if (!uri) throw new Error('MONGODB_URI is not set. Add your MongoDB Atlas connection string to the environment.');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const db = client.db(dbName);
  await initIndexes(db);
  return { client, db };
}

async function initIndexes(db) {
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('scenarios').createIndex({ user_id: 1 });
  await db.collection('factors').createIndex({ type: 1 }, { unique: true });
}

/** Insert or update the sample factors. Safe to run any number of times. */
async function seedFactors(db) {
  const ops = DEFAULT_FACTORS.map((f, i) => ({
    updateOne: {
      filter: { type: f.type },
      update: {
        $set: { kg_co2e_per_unit: f.kg_co2e_per_unit, source: f.source, version: f.version, order: i },
      },
      upsert: true,
    },
  }));
  await db.collection('factors').bulkWrite(ops);
  return DEFAULT_FACTORS.length;
}

async function factorCount(db) {
  return db.collection('factors').countDocuments();
}

module.exports = { connect, initIndexes, seedFactors, factorCount, DEFAULT_DB_NAME };
