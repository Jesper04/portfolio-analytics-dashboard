'use strict';

const { loadTransactions } = require('./transactions');
const { getSeries, addDays } = require('./prices');
const { analyse, ACCRUING_BONDS } = require('./analyse');
const NAMES = require('./names');

const BENCHMARK = { symbol: '^SP500TR', fx: 'GBPUSD=X', label: 'S&P 500 total return (£)' };
const FX_SYMBOL = cur => `GBP${cur}=X`; // units of `cur` per £1

const todayIso = () => new Date().toISOString().slice(0, 10);

// Run async jobs with limited concurrency.
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const k = next++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

async function loadMarketData(transactions, today) {
  const warnings = [];
  const start = transactions[0].date;

  // Date range each ticker is held, so closed positions are fetched once and never again.
  const ranges = {};
  const held = {};
  for (const t of transactions) {
    if (!['buy', 'sell', 'split'].includes(t.action) || ACCRUING_BONDS[t.ticker]) continue;
    const r = (ranges[t.ticker] ??= { from: t.date, to: t.date });
    r.to = t.date;
    held[t.ticker] = (held[t.ticker] ?? 0) + (t.action === 'sell' ? -t.quantity : t.quantity);
  }
  const tickers = Object.keys(ranges);

  const safeGet = async (symbol, opts) => {
    try { return await getSeries(symbol, opts); } catch (err) {
      warnings.push(`${symbol}: no price history from Yahoo Finance (${err.message}), so it is valued at its own trade prices while held.`);
      return null;
    }
  };

  const series = await pool(tickers, 4, ticker => {
    const live = Math.abs(held[ticker]) > 1e-9;
    return safeGet(ticker, { from: addDays(ranges[ticker].from, -10), to: live ? today : ranges[ticker].to, live });
  });
  const prices = Object.fromEntries(tickers.map((t, k) => [t, series[k]]).filter(([, s]) => s));

  const currencies = [...new Set(Object.values(prices).map(s => s.currency))]
    .filter(c => c && !['GBP', 'GBp', 'GBX'].includes(c));
  const fxSeries = await pool(currencies, 4, cur =>
    safeGet(FX_SYMBOL(cur), { from: addDays(start, -10), to: today, live: true }));
  const fx = Object.fromEntries(currencies.map((c, k) => [c, fxSeries[k]]).filter(([, s]) => s));

  const [benchmark, benchmarkFx] = await Promise.all([
    safeGet(BENCHMARK.symbol, { from: addDays(start, -10), to: today, live: true }),
    fx.USD ? Promise.resolve(fx.USD) : safeGet(BENCHMARK.fx, { from: addDays(start, -10), to: today, live: true }),
  ]);

  return { market: { prices, fx, benchmark, benchmarkFx }, warnings };
}

// £ change in cash for one transaction (positive = cash in).
function cashEffect(t) {
  switch (t.action) {
    case 'buy':        return -(t.quantity * t.price + t.fees);
    case 'sell':       return t.quantity * t.price - t.fees;
    case 'withdrawal':
    case 'fee':        return -t.price;
    case 'split':      return 0;
    default:           return t.price;
  }
}

const MEMO_MS = 10 * 60 * 1000;
let memo = null;

async function loadPersonal({ refresh = false } = {}) {
  if (!refresh && memo && Date.now() - memo.at < MEMO_MS) return memo.value;
  const transactions = loadTransactions();
  const today = todayIso();
  const { market, warnings } = await loadMarketData(transactions, today);
  const result = analyse({ transactions, today, market });
  const value = {
    view: 'personal',
    title: 'Personal',
    subtitle: 'HL Stocks & Shares ISA',
    benchmarkLabel: BENCHMARK.label,
    ...result,
    holdings: result.holdings.map(h => ({ ...h, name: NAMES[h.ticker] || h.ticker })),
    transactions: transactions.map(t => ({
      date: t.date,
      action: t.action,
      ticker: t.ticker,
      name: NAMES[t.ticker] || '',
      quantity: t.quantity,
      price: ['buy', 'sell'].includes(t.action) ? t.price : null,
      fees: t.fees || null,
      amount: cashEffect(t),
    })).reverse(),
    warnings: [...warnings, ...result.warnings],
  };
  memo = { at: Date.now(), value };
  return value;
}

// Views served at /api/portfolio/:view. Reodor will be added here with its own CSV.
const VIEWS = { personal: loadPersonal };

module.exports = { VIEWS, loadMarketData };
