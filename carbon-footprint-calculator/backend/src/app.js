'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const { toScaled, mul, format, toNumber } = require('./decimal');
const { computeRows } = require('./calc');
const { buildSuggestions } = require('./suggestions');
const { metaFor } = require('./catalog');
const { ObjectId } = require('mongodb');

const MAX_AMOUNT = 100000;
const MAX_SCENARIOS_PER_USER = 200;
const WEEK_PATTERN = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

// ---------- small helpers ----------

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (message, code = 'VALIDATION_ERROR') => new ApiError(400, code, message);

/** ISO week label such as "2026-W50" (the default for a new scenario). */
function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Tiny in-memory limiter, only used on login/register. */
function makeLimiter({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const recent = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      return next(new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Please wait a few minutes and try again.'));
    }
    recent.push(now);
    hits.set(req.ip, recent);
    next();
  };
}

// ---------- the app ----------

function createApp({ db, jwtSecret, rateLimit = true }) {
  if (!jwtSecret) throw new Error('jwtSecret is required');

  const app = express();
  app.disable('x-powered-by');
  // Render (and Vercel in front of it) sit between the browser and this server; trusting their
  // forwarded headers lets the login rate limit see the real visitor IP. Override with TRUST_PROXY.
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 2));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  // --- data access (MongoDB) ---
  const users = db.collection('users');
  const scenarios = db.collection('scenarios');
  const factorsCol = db.collection('factors');

  const getFactors = async () => {
    const list = await factorsCol.find().sort({ order: 1, _id: 1 }).toArray();
    return list.map((f) => ({ ...f, id: String(f._id) }));
  };
  const dummyHash = bcrypt.hashSync('not-a-real-password', 10);

  /** Turn a string from the URL/body into an ObjectId, or null if it is not a valid id. */
  const toObjectId = (value) => (typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value) ? new ObjectId(value) : null);

  /** Every scenario lookup includes user_id, so one user can never read another's data. */
  const findOwnedScenario = async (idValue, userId) => {
    const _id = toObjectId(String(idValue ?? ''));
    return _id ? scenarios.findOne({ _id, user_id: userId }) : null;
  };

  // --- validation ---

  async function validateActivities(raw) {
    if (!Array.isArray(raw)) throw bad('"activities" must be a list of {type, amount, unit}.');
    const factors = await getFactors();
    const byType = Object.fromEntries(factors.map((f) => [f.type, f]));
    if (raw.length > factors.length) throw bad('Too many activities in one scenario.');

    const seen = new Set();
    const cleaned = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw bad('Each activity must be an object like {"type":"bus_km","amount":10,"unit":"km"}.');
      }
      const factor = byType[item.type];
      if (typeof item.type !== 'string' || !factor) {
        throw bad(`Unknown activity type "${String(item.type).slice(0, 40)}".`);
      }
      const meta = metaFor(factor.type);
      if (seen.has(factor.type)) throw bad(`${meta.label} appears more than once.`);
      seen.add(factor.type);

      const amount = item.amount;
      const isNumeric =
        (typeof amount === 'number' && Number.isFinite(amount)) ||
        (typeof amount === 'string' && amount.trim() !== '' && Number.isFinite(Number(amount)));
      if (!isNumeric) throw bad(`Amount for ${meta.label} must be a number.`);
      const n = Number(amount);
      if (n < 0) throw bad(`Amount for ${meta.label} cannot be negative.`);
      if (n > MAX_AMOUNT) throw bad(`Amount for ${meta.label} is unrealistically large (max ${MAX_AMOUNT}).`);

      if (item.unit !== undefined && String(item.unit).toLowerCase() !== meta.unit.toLowerCase()) {
        throw bad(`${meta.label} must be measured in ${meta.unit}.`);
      }
      // Keep at most six decimals, same as the frontend.
      cleaned.push({ type: factor.type, amount: Number(n.toFixed(6)), unit: meta.unit });
    }
    return cleaned;
  }

  function validateLabel(body) {
    const label = String(body.label ?? body.name ?? '').trim();
    if (!label) throw bad('Please enter a scenario name.');
    if (label.length > 80) throw bad('Scenario name must be 80 characters or fewer.');
    return label;
  }

  // --- building the JSON the frontend expects ---

  function scenarioView(row, factors) {
    const amounts = Object.fromEntries((row.activities || []).map((a) => [a.type, a.amount]));
    const { rows, total } = computeRows(factors, amounts);
    const inputs = Object.fromEntries(rows.map((r) => [r.key, r.quantity]));
    return {
      id: String(row._id), // string, because the frontend compares ids with <option> values
      name: row.label,
      label: row.label,
      week: row.week,
      created_at: row.created_at,
      inputs,
      total,
      rows,
    };
  }

  async function ownedScenario(req) {
    const row = await findOwnedScenario(req.params.id, req.user._id);
    // 404 (not 403) so other people's ids are not even confirmed to exist.
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Scenario not found.');
    return row;
  }

  // --- auth ---

  const signToken = (user) => jwt.sign({ sub: String(user._id) }, jwtSecret, { expiresIn: '7d' });
  const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email });

  async function requireAuth(req, res, next) {
    const header = req.get('Authorization') || '';
    const match = /^Bearer (.+)$/.exec(header);
    if (!match) return next(new ApiError(401, 'UNAUTHENTICATED', 'Please log in first.'));
    try {
      const payload = jwt.verify(match[1], jwtSecret);
      const _id = toObjectId(payload.sub);
      const user = _id && (await users.findOne({ _id }, { projection: { name: 1, email: 1 } }));
      if (!user) throw new Error('no such user');
      req.user = user;
      next();
    } catch (e) {
      next(new ApiError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again.'));
    }
  }

  const authLimiter = rateLimit ? makeLimiter({ windowMs: 15 * 60 * 1000, max: 40 }) : (req, res, next) => next();

  // ---------- routes ----------

  app.get('/', (req, res) => res.json({ ok: true, service: 'carbon-footprint-calculator-api' }));
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.post('/api/register', authLimiter, async (req, res, next) => {
    try {
      const body = req.body || {};
      const name = String(body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');

      if (!name || !email || !password) throw bad('Please fill in all registration fields.');
      if (name.length > 80) throw bad('Name must be 80 characters or fewer.');
      if (email.length < 3 || email.length > 120) throw bad('Email or username must be 3 to 120 characters.');
      if (password.length < 8) throw bad('Password must be at least 8 characters.');
      if (password.length > 200) throw bad('Password is too long.');
      const exists = () => new ApiError(409, 'ACCOUNT_EXISTS', 'An account with this email/username already exists. Please log in.');
      if (await users.findOne({ email }, { projection: { _id: 1 } })) throw exists();

      const hash = await bcrypt.hash(password, 10);
      const user = { name, email, password_hash: hash, created_at: new Date().toISOString() };
      try {
        const { insertedId } = await users.insertOne(user);
        user._id = insertedId;
      } catch (err) {
        if (err && err.code === 11000) throw exists(); // two sign-ups raced; the unique index caught it
        throw err;
      }
      res.status(201).json({ token: signToken(user), user: publicUser(user) });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/login', authLimiter, async (req, res, next) => {
    try {
      const body = req.body || {};
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      if (!email || !password) throw bad('Please enter both email/username and password.');

      const user = await users.findOne({ email });
      // Always run a bcrypt compare so timing does not reveal which emails exist.
      const ok = await bcrypt.compare(password, user ? user.password_hash : dummyHash);
      if (!user || !ok) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials. If you have not created an account yet, switch to Register.');
      }
      res.json({ token: signToken(user), user: publicUser(user) });
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  // Public: the Methodology page and the form both need the factor table.
  app.get('/api/factors', async (req, res, next) => {
    try {
      const factors = await getFactors();
      res.json(
        factors.map((f) => {
        const meta = metaFor(f.type);
        return {
          id: f.id,
          key: f.type,
          type: f.type,
          label: meta.label,
          category: meta.category,
          unit: meta.unit,
          factor: f.kg_co2e_per_unit,
          kg_co2e_per_unit: f.kg_co2e_per_unit,
          source: f.source,
          version: f.version,
        };
      })
      );
    } catch (e) {
      next(e);
    }
  });

  // Public preview: nothing is saved.
  app.post('/api/calculate', async (req, res, next) => {
    try {
      const activities = await validateActivities((req.body || {}).activities);
      const amounts = Object.fromEntries(activities.map((a) => [a.type, a.amount]));
      const { rows, total } = computeRows(await getFactors(), amounts);
      res.json({ total, total_kg: total, rows });
    } catch (e) {
      next(e);
    }
  });

  // --- scenarios (all require login and only ever touch the caller's own rows) ---

  app.get('/api/scenarios', requireAuth, async (req, res, next) => {
    try {
      const [rows, factors] = await Promise.all([
        scenarios.find({ user_id: req.user._id }).sort({ _id: 1 }).toArray(),
        getFactors(),
      ]);
      res.json(rows.map((row) => scenarioView(row, factors)));
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/scenarios', requireAuth, async (req, res, next) => {
    try {
      const body = req.body || {};
      const label = validateLabel(body);
      const week = body.week === undefined ? isoWeek() : String(body.week);
      if (!WEEK_PATTERN.test(week)) throw bad('Week must look like "2026-W50".');
      const activities = await validateActivities(body.activities);
      if ((await scenarios.countDocuments({ user_id: req.user._id })) >= MAX_SCENARIOS_PER_USER) {
        throw bad(`You can keep up to ${MAX_SCENARIOS_PER_USER} scenarios. Delete some first.`, 'LIMIT_REACHED');
      }

      // The activities are embedded in the scenario document, so this one insert is atomic.
      const doc = { user_id: req.user._id, label, week, created_at: new Date().toISOString(), activities };
      const { insertedId } = await scenarios.insertOne(doc);
      doc._id = insertedId;
      res.status(201).json(scenarioView(doc, await getFactors()));
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/scenarios/:id', requireAuth, async (req, res, next) => {
    try {
      res.json(scenarioView(await ownedScenario(req), await getFactors()));
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/scenarios/:id', requireAuth, async (req, res, next) => {
    try {
      const row = await ownedScenario(req);
      await scenarios.deleteOne({ _id: row._id, user_id: req.user._id });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // --- compare two of the caller's scenarios ---

  app.get('/api/compare', requireAuth, async (req, res, next) => {
    try {
      const factors = await getFactors();
      const find = async (value, which) => {
        const row = await findOwnedScenario(value, req.user._id);
        if (!row) throw new ApiError(404, 'NOT_FOUND', `${which} scenario not found.`);
        return scenarioView(row, factors);
      };
      const base = await find(req.query.baseline, 'Baseline');
      const alt = await find(req.query.alternative, 'Alternative');

      const baseTotal = toScaled(base.total);
      const altTotal = toScaled(alt.total);
      const saved = baseTotal - altTotal;
      const savedPercent = baseTotal > 0n ? Math.round((toNumber(saved) / base.total) * 10000) / 100 : 0;

      const by_type = base.rows.map((b, i) => {
        const a = alt.rows[i];
        return {
          type: b.key,
          label: b.label,
          baseline_quantity: b.quantity,
          baseline_kg: b.emissions,
          alternative_quantity: a.quantity,
          alternative_kg: a.emissions,
          saved_kg: toNumber(toScaled(b.emissions) - toScaled(a.emissions)),
        };
      });

      res.json({
        baseline: { id: base.id, name: base.name, total_kg: base.total },
        alternative: { id: alt.id, name: alt.name, total_kg: alt.total },
        saved_kg: toNumber(saved),
        saved_percent: savedPercent,
        by_type,
      });
    } catch (e) {
      next(e);
    }
  });

  // --- assistive feature: LABELLED MOCK, no external API ---

  app.post('/api/suggestions', requireAuth, async (req, res, next) => {
    try {
      const row = await findOwnedScenario((req.body || {}).scenario_id, req.user._id);
      if (!row) throw new ApiError(404, 'NOT_FOUND', 'Scenario not found.');
      const view = scenarioView(row, await getFactors());
      res.json({
        source: 'mock',
        label: 'Mock suggestions: simple fixed rules, not a live AI API.',
        scenario_id: view.id,
        suggestions: buildSuggestions(view.rows),
      });
    } catch (e) {
      next(e);
    }
  });

  // ---------- errors ----------

  app.use('/api', (req, res, next) => next(new ApiError(404, 'NOT_FOUND', 'No such API route.')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON.' } });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request body is too large.' } });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Something went wrong on the server.' } });
  });

  return app;
}

module.exports = { createApp, isoWeek };
