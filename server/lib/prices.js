'use strict';

// Daily closes from Yahoo Finance's public chart endpoint (free, no account or key),
// cached as JSON in server/cache/prices so each symbol is downloaded once and then only
// topped up with the latest days.

const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.resolve(__dirname, '..', 'cache', 'prices');
const STALE_MS = 6 * 60 * 60 * 1000; // top up open positions at most every 6 hours
const DAY = 86400;

const toUnix = iso => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000);
const toIso = unix => new Date(unix * 1000).toISOString().slice(0, 10);

function cacheFile(symbol) {
  return path.join(CACHE_DIR, `${symbol.replace(/[^A-Za-z0-9.=_-]/g, '_')}.json`);
}

function readCache(symbol) {
  try { return JSON.parse(fs.readFileSync(cacheFile(symbol), 'utf8')); } catch { return null; }
}

function writeCache(symbol, data) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile(symbol), JSON.stringify(data));
}

async function fetchChart(symbol, fromIso, toIso_) {
  const params = new URLSearchParams({
    period1: String(toUnix(fromIso)),
    period2: String(toUnix(toIso_) + DAY),
    interval: '1d',
    events: 'split',
  });
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${params}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (portfolio dashboard)' } });
  const body = await res.json().catch(() => null);
  const result = body?.chart?.result?.[0];
  if (!res.ok || !result) {
    throw new Error(body?.chart?.error?.description || `HTTP ${res.status}`);
  }
  const closes = result.indicators?.quote?.[0]?.close || [];
  const points = {};
  (result.timestamp || []).forEach((t, i) => {
    if (closes[i] != null) points[toIso(t)] = closes[i];
  });
  const splits = Object.values(result.events?.splits || {}).map(s => ({
    date: toIso(s.date), ratio: s.numerator / s.denominator,
  }));
  return { currency: result.meta?.currency || null, points, splits };
}

// Returns { currency, points: { 'YYYY-MM-DD': close }, splits: [{date, ratio}] }.
// `from`/`to` are the dates the caller needs covered; `live` = still held (keep topping up).
async function getSeries(symbol, { from, to, live }) {
  const cached = readCache(symbol);
  const dates = cached ? Object.keys(cached.points).sort() : [];
  const first = dates[0];
  const last = dates.at(-1);
  const fresh = cached && Date.now() - cached.fetchedAt < STALE_MS;
  const covers = cached && first && first <= addDays(from, 7) && (last >= to || cached.complete);

  if (cached && covers && (!live || fresh)) return cached;

  let fetchFrom = from;
  if (cached && first && first <= addDays(from, 7)) fetchFrom = addDays(last, -7); // top up only
  const got = await fetchChart(symbol, fetchFrom, to);
  const merged = {
    symbol,
    currency: got.currency || cached?.currency,
    points: { ...(cached && fetchFrom !== from ? cached.points : {}), ...got.points },
    splits: dedupeSplits([...(cached?.splits || []), ...got.splits]),
    fetchedAt: Date.now(),
    complete: !live, // a position that's closed won't need newer prices
  };
  writeCache(symbol, merged);
  return merged;
}

function dedupeSplits(splits) {
  const map = new Map(splits.map(s => [s.date, s]));
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function addDays(iso, n) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY * 1000).toISOString().slice(0, 10);
}

module.exports = { getSeries, addDays };
