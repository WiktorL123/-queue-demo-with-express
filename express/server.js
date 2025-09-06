const express = require('express');
const mongoose = require('mongoose');

const env = process.env.NODE_ENV || 'development';
const envFile = `.env_${env}`;
require('dotenv').config({ path: envFile, override: false });

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI;

app.use(express.json());

const CompanyEmailSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    list:  { type: String, required: true, enum: ['white', 'black', 'none'], default: 'none' },
    notes: { type: String, default: null }
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } }
);
const CompanyEmail = mongoose.model('CompanyEmail', CompanyEmailSchema, 'company_emails');

app.get('/', (_req, res) => res.send('Hello World'));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.get('/internal/all', async (req, res) => {
  try {
    const query = {};
    if (req.query.list && ['white', 'black', 'none'].includes(req.query.list)) {
      query.list = req.query.list;
    }
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 1000);
    const items = await CompanyEmail.find(query).sort({ updatedAt: -1 }).limit(limit).lean();
    return res.json({ count: items.length, items });
  } catch (err) {
    console.error('all error:', err);
    return res.status(500).json({ error: 'internal_error', details: err.message });
  }
});

app.post('/internal/validate', async (req, res) => {
  try {
    const emailRaw = req.body?.email;
    if (typeof emailRaw !== 'string' || !emailRaw.trim()) {
      return res.status(400).json({ error: 'email is required' });
    }
    const email = emailRaw.trim().toLowerCase();
    const domain = email.includes('@') ? email.split('@')[1] : null;

    const doc = await CompanyEmail.findOne({ email }).lean();
    return res.json({
      email,
      domain,
      list: doc?.list ?? 'none',  
      notes: doc?.notes ?? null
    });
  } catch (err) {
    console.error('validate error:', err);
    return res.status(500).json({ error: 'internal_error', details: err.message });
  }
});

app.post('/internal/bulk-upsert', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'items (array) is required' });
    }

    const ops = [];
    for (const raw of items) {
      if (!raw || typeof raw.email !== 'string' || !raw.email.trim()) continue;
      const email = raw.email.trim().toLowerCase();
      const list  = ['white', 'black', 'none'].includes(raw.list) ? raw.list : 'none';

      const update = { $set: { email, list, updatedAt: new Date() } };
      if (raw.notes != null) update.$set.notes = String(raw.notes);

      ops.push({
        updateOne: {
          filter: { email },
          update,
          upsert: true
        }
      });
    }

    if (ops.length === 0) {
      return res.status(400).json({ error: 'no valid items' });
    }

    const result = await CompanyEmail.bulkWrite(ops, { ordered: false });
    return res.json({
      ok: true,
      upserted: result.upsertedCount ?? 0,
      modified: result.modifiedCount ?? 0,
      matched:  result.matchedCount ?? 0
    });
  } catch (err) {
    console.error('bulk-upsert error:', err);
    return res.status(500).json({ error: 'internal_error', details: err.message });
  }
});


(async () => {
  try {
    await mongoose.connect(MONGO_URI)
    console.log('mongo connected')
    await CompanyEmail.init();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`APP is listening on port ${PORT}`);
    });
  } catch (err) {
    console.error('Error while connecting:', err.message);
    process.exit(1);
  }
})();
