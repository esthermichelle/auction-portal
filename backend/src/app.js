const express = require('express');
const cors = require('cors');
const { pool } = require('./db/pool');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/test', async (_req, res, next) => {
  try { const { rows } = await pool.query('SELECT now() AS db_time'); res.json({ ok: true, ...rows[0] }); }
  catch (e) { next(e); }
});

app.use('/api/auth',       require('./modules/auth/auth.routes'));
app.use('/api/users',      require('./modules/users/users.routes'));
app.use('/api/items',      require('./modules/items/items.routes'));
app.use('/api/sessions',   require('./modules/sessions/sessions.routes'));
app.use('/api/bids',       require('./modules/bids/bids.routes'));
app.use('/api/payments',   require('./modules/payments/payments.routes'));
app.use('/api/settlement', require('./modules/settlement/settlement.routes'));

app.use(errorHandler);
module.exports = app;
