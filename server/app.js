'use strict';

const express = require('express');
const { VIEWS } = require('./lib/portfolio');

const app = express();

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// GET /api/portfolio/personal   (?refresh=1 re-reads the CSV and tops up prices)
app.get('/api/portfolio/:view', async (req, res, next) => {
  const load = VIEWS[req.params.view];
  if (!load) return res.status(404).json({ error: `Unknown view "${req.params.view}"` });
  try {
    res.json(await load({ refresh: req.query.refresh === '1' }));
  } catch (err) {
    next(err);
  }
});

app.use((err, _req, res, _next) => {
  console.error('[ERROR]', err.stack || err);
  if (res.headersSent) return;
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

module.exports = app;
