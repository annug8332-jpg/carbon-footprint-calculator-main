'use strict';

/**
 * Six tests for the Carbon Footprint Calculator backend.
 * Run with:  npm test
 * Needs a MongoDB to talk to: set TEST_MONGODB_URI (a local mongod or an Atlas URI).
 * Each test creates its own throwaway database and drops it afterwards.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { connect, seedFactors } = require('../src/db');
const { createApp } = require('../src/app');

async function startServer() {
  const uri = process.env.TEST_MONGODB_URI;
  if (!uri) throw new Error('Set TEST_MONGODB_URI to run the tests, e.g. mongodb://127.0.0.1:27017');
  const dbName = `carbon_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const { client, db } = await connect({ uri, dbName });
  await seedFactors(db);
  const app = createApp({ db, jwtSecret: 'test-secret', rateLimit: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  async function register(name, email, password = 'password123') {
    const r = await call('POST', '/api/register', { body: { name, email, password } });
    assert.equal(r.status, 201);
    return r.body.token;
  }

  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.dropDatabase();
    await client.close();
  };
  return { call, register, close };
}

const act = (type, amount, unit) => ({ type, amount, unit });

test('1. 10 km of bus travel at 0.1 kg per km is exactly 1 kg', async () => {
  const s = await startServer();
  try {
    const r = await s.call('POST', '/api/calculate', { body: { activities: [act('bus_km', 10, 'km')] } });
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 1); // exactly 1, not 0.9999999999 or 1.0000000001
    const bus = r.body.rows.find((x) => x.key === 'bus_km');
    assert.equal(bus.factor, 0.1);
    assert.equal(bus.emissions, 1);

    // The classic float trap: 3 km x 0.1 must be exactly 0.3.
    const r2 = await s.call('POST', '/api/calculate', { body: { activities: [act('bus_km', 3, 'km')] } });
    assert.equal(r2.body.total, 0.3);
  } finally {
    await s.close();
  }
});

test('2. register and login work, and wrong passwords are rejected', async () => {
  const s = await startServer();
  try {
    const reg = await s.call('POST', '/api/register', {
      body: { name: 'Aarav', email: 'Aarav@College.edu', password: 'password123' },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.body.token);
    assert.equal(reg.body.user.email, 'aarav@college.edu'); // stored lower-case
    assert.equal(reg.body.user.password_hash, undefined); // never sent back

    const dup = await s.call('POST', '/api/register', {
      body: { name: 'Aarav', email: 'aarav@college.edu', password: 'password123' },
    });
    assert.equal(dup.status, 409);

    const ok = await s.call('POST', '/api/login', { body: { email: 'aarav@college.edu', password: 'password123' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);

    const wrong = await s.call('POST', '/api/login', { body: { email: 'aarav@college.edu', password: 'nope-nope' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
  } finally {
    await s.close();
  }
});

test('3. bad input is rejected with a clear message', async () => {
  const s = await startServer();
  try {
    const token = await s.register('Meera', 'meera@college.edu');
    const cases = [
      [[act('bus_km', -5, 'km')], /cannot be negative/],
      [[act('bus_km', 'abc', 'km')], /must be a number/],
      [[act('teleport_km', 5, 'km')], /Unknown activity type/],
      [[act('bus_km', 5, 'kWh')], /must be measured in km/],
      [[act('bus_km', 1, 'km'), act('bus_km', 2, 'km')], /more than once/],
      [[act('bus_km', 999999999, 'km')], /unrealistically large/],
    ];
    for (const [activities, pattern] of cases) {
      const r = await s.call('POST', '/api/scenarios', { token, body: { label: 'Bad', activities } });
      assert.equal(r.status, 400, JSON.stringify(activities));
      assert.match(r.body.error.message, pattern);
    }

    const noName = await s.call('POST', '/api/scenarios', { token, body: { label: '  ', activities: [] } });
    assert.equal(noName.status, 400);
    const badWeek = await s.call('POST', '/api/scenarios', {
      token,
      body: { label: 'X', week: 'next week', activities: [] },
    });
    assert.equal(badWeek.status, 400);

    // Nothing invalid should have been stored.
    const list = await s.call('GET', '/api/scenarios', { token });
    assert.equal(list.body.length, 0);
  } finally {
    await s.close();
  }
});

test('4. a saved scenario is stored, recalculated and can be read back', async () => {
  const s = await startServer();
  try {
    const token = await s.register('Riya', 'riya@college.edu');
    const created = await s.call('POST', '/api/scenarios', {
      token,
      body: {
        label: 'Current Week',
        week: '2026-W50',
        activities: [act('car_km', 40, 'km'), act('bus_km', 10, 'km'), act('electricity_kwh', 20, 'kWh'), act('meat_meals', 10, 'meals')],
      },
    });
    assert.equal(created.status, 201);
    // 40*0.2 + 10*0.1 + 20*0.5 + 10*2.5 = 8 + 1 + 10 + 25 = 44
    assert.equal(created.body.total, 44);
    assert.equal(created.body.week, '2026-W50');
    assert.equal(created.body.name, 'Current Week');
    assert.equal(created.body.rows.length, 6); // one row per factor, in a fixed order
    assert.equal(created.body.inputs.veg_meals, 0);

    const again = await s.call('GET', `/api/scenarios/${created.body.id}`, { token });
    assert.equal(again.status, 200);
    assert.deepEqual(again.body.rows, created.body.rows);

    const list = await s.call('GET', '/api/scenarios', { token });
    assert.equal(list.body.length, 1);
    assert.equal(typeof list.body[0].id, 'string');

    const del = await s.call('DELETE', `/api/scenarios/${created.body.id}`, { token });
    assert.equal(del.status, 204);
    const gone = await s.call('GET', `/api/scenarios/${created.body.id}`, { token });
    assert.equal(gone.status, 404);
  } finally {
    await s.close();
  }
});

test('5. permissions: users only ever see and change their own scenarios', async () => {
  const s = await startServer();
  try {
    const alice = await s.register('Alice', 'alice@college.edu');
    const bob = await s.register('Bob', 'bob@college.edu');

    const made = await s.call('POST', '/api/scenarios', {
      token: alice,
      body: { label: "Alice's week", activities: [act('car_km', 10, 'km')] },
    });
    const id = made.body.id;

    // Not logged in at all
    assert.equal((await s.call('GET', '/api/scenarios')).status, 401);
    assert.equal((await s.call('POST', '/api/scenarios', { body: { label: 'x', activities: [] } })).status, 401);
    assert.equal((await s.call('GET', '/api/scenarios', { token: 'garbage.token.value' })).status, 401);

    // Bob cannot read, delete, compare or get suggestions for Alice's scenario
    assert.equal((await s.call('GET', `/api/scenarios/${id}`, { token: bob })).status, 404);
    assert.equal((await s.call('DELETE', `/api/scenarios/${id}`, { token: bob })).status, 404);
    assert.equal((await s.call('GET', `/api/compare?baseline=${id}&alternative=${id}`, { token: bob })).status, 404);
    assert.equal((await s.call('POST', '/api/suggestions', { token: bob, body: { scenario_id: id } })).status, 404);

    // Bob's list is empty, Alice's scenario is untouched
    assert.equal((await s.call('GET', '/api/scenarios', { token: bob })).body.length, 0);
    assert.equal((await s.call('GET', `/api/scenarios/${id}`, { token: alice })).status, 200);
  } finally {
    await s.close();
  }
});

test('6. compare shows the saving, and the suggestions feature is a labelled mock', async () => {
  const s = await startServer();
  try {
    const token = await s.register('Kabir', 'kabir@college.edu');
    const current = await s.call('POST', '/api/scenarios', {
      token,
      body: { label: 'Current Week', activities: [act('car_km', 40, 'km'), act('meat_meals', 10, 'meals'), act('electricity_kwh', 20, 'kWh')] },
    });
    const better = await s.call('POST', '/api/scenarios', {
      token,
      body: { label: 'Better Week', activities: [act('bus_km', 40, 'km'), act('meat_meals', 4, 'meals'), act('veg_meals', 6, 'meals'), act('electricity_kwh', 17, 'kWh')] },
    });
    // current: 8 + 25 + 10 = 43      better: 4 + 10 + 3 + 8.5 = 25.5
    assert.equal(current.body.total, 43);
    assert.equal(better.body.total, 25.5);

    const cmp = await s.call('GET', `/api/compare?baseline=${current.body.id}&alternative=${better.body.id}`, { token });
    assert.equal(cmp.status, 200);
    assert.equal(cmp.body.saved_kg, 17.5);
    assert.equal(cmp.body.saved_percent, 40.7);
    assert.equal(cmp.body.by_type.length, 6);

    const tips = await s.call('POST', '/api/suggestions', { token, body: { scenario_id: current.body.id } });
    assert.equal(tips.status, 200);
    assert.equal(tips.body.source, 'mock'); // never pretends to be a live AI
    assert.match(tips.body.label, /mock/i);
    assert.ok(tips.body.suggestions.length >= 1);
    assert.ok(tips.body.suggestions.every((x) => x.title && typeof x.estimated_saving_kg === 'number'));
  } finally {
    await s.close();
  }
});
