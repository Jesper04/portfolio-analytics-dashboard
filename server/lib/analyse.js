'use strict';

// Values the portfolio every calendar day from the first transaction to `today`, then
// derives holdings, time-weighted and money-weighted returns and the benchmark.
// Pure function: all market data is passed in, so it is testable without the network.

const { xirr, annualise, yearsBetween } = require('./returns');

// Bonds with no free quote: value moves linearly from purchase price to par at maturity.
const ACCRUING_BONDS = {
  TR27: { name: 'Treasury 4.25% 07/12/2027', maturity: '2027-12-07', par: 1 },
};

const DAY_MS = 86400000;
const addDay = iso => new Date(Date.parse(`${iso}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

// Last value on or before a date. Yahoo closes are split-adjusted, so multiply back by
// later splits to get the price that applied to the shares actually held at the time.
function makeLookup(series) {
  if (!series || !series.points) return null;
  const dates = Object.keys(series.points).sort();
  if (!dates.length) return null;
  const splits = series.splits || [];
  const values = dates.map(d => splits.reduce((v, s) => (s.date > d ? v * s.ratio : v), series.points[d]));
  return {
    currency: series.currency,
    first: dates[0],
    at(date) {
      let lo = 0, hi = dates.length - 1, idx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (dates[mid] <= date) { idx = mid; lo = mid + 1; } else hi = mid - 1;
      }
      return idx === -1 ? null : values[idx];
    },
  };
}

function analyse({ transactions, today, market, debug = false }) {
  const txs = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
  if (!txs.length) throw new Error('No transactions');
  const start = txs[0].date;
  const warnings = [];

  const fx = Object.fromEntries(Object.entries(market.fx || {}).map(([c, s]) => [c, makeLookup(s)]));
  const lookups = Object.fromEntries(Object.entries(market.prices || {}).map(([t, s]) => [t, makeLookup(s)]));
  const bench = makeLookup(market.benchmark);
  const benchFx = makeLookup(market.benchmarkFx);

  // Native price -> £ using the FX rate (units of currency per £1) on that day.
  function toGbp(value, currency, date) {
    if (value == null) return null;
    if (currency === 'GBP') return value;
    if (currency === 'GBp' || currency === 'GBX') return value / 100;
    const rate = fx[currency]?.at(date);
    return rate ? value / rate : null;
  }

  const lastTrade = {}; // ticker -> £ price of the latest trade, fallback when no quote
  const firstBuy = {};
  function marketPrice(ticker, date) {
    const lk = lookups[ticker];
    return lk ? toGbp(lk.at(date), lk.currency, date) : null;
  }
  function priceGbp(ticker, date) {
    const bond = ACCRUING_BONDS[ticker];
    if (bond && firstBuy[ticker]) {
      const { date: d0, price: p0 } = firstBuy[ticker];
      const total = Date.parse(bond.maturity) - Date.parse(d0);
      const done = Math.min(1, Math.max(0, (Date.parse(date) - Date.parse(d0)) / total));
      return p0 + (bond.par - p0) * done;
    }
    return marketPrice(ticker, date) ?? lastTrade[ticker] ?? null;
  }

  // ── Daily valuation ────────────────────────────────────
  const qty = {};
  const pool = {}; // average-cost pool per ticker, fees included
  let cash = 0;
  let netInvested = 0;
  let prevValue = 0;
  let index = 1;
  let prevHoldings = 0;
  let hIndex = 1;      // holdings-only TWR (excludes cash, interest and platform fees)
  let shadowUnits = 0; // the same deposits/withdrawals invested in the benchmark
  const shadowFlows = [];
  const externalFlows = []; // investor view for IRR
  const daily = [];
  const income = {}; // per year: dividends, interest, fees, dealing charges
  const tradeChecks = [];
  let i = 0;

  const benchGbpAt = d => {
    const b = bench?.at(d);
    const r = benchFx?.at(d);
    return b && r ? b / r : null;
  };

  for (let d = start; d <= today; d = addDay(d)) {
    let flow = 0;
    let hFlow = 0; // money into the holdings sleeve: purchases in, sales and dividends out
    for (; i < txs.length && txs[i].date === d; i++) {
      const t = txs[i];
      const y = d.slice(0, 4);
      const inc = (income[y] ??= {
        dividends: 0, interest: 0, fees: 0, dealing: 0, deposits: 0, withdrawals: 0,
        purchases: 0, proceeds: 0, realised: 0,
      });
      switch (t.action) {
        case 'deposit':    cash += t.price; flow += t.price; netInvested += t.price; inc.deposits += t.price;
          externalFlows.push({ date: d, amount: -t.price }); shadowTrade(d, t.price); break;
        case 'withdrawal': cash -= t.price; flow -= t.price; netInvested -= t.price; inc.withdrawals += t.price;
          externalFlows.push({ date: d, amount: t.price }); shadowTrade(d, -t.price); break;
        case 'dividend':   cash += t.price; inc.dividends += t.price; hFlow -= t.price; break;
        case 'interest':   cash += t.price; inc.interest += t.price; break;
        case 'fee':        cash -= t.price; inc.fees += t.price; break;
        case 'split':      qty[t.ticker] = (qty[t.ticker] ?? 0) + t.quantity; break;
        case 'buy': {
          cash -= t.quantity * t.price + t.fees;
          hFlow += t.quantity * t.price + t.fees; // dealing charges are a cost of the holdings
          inc.dealing += t.fees;
          inc.purchases += t.quantity * t.price + t.fees;
          const p = (pool[t.ticker] ??= { qty: 0, cost: 0 });
          p.qty += t.quantity; p.cost += t.quantity * t.price + t.fees;
          qty[t.ticker] = (qty[t.ticker] ?? 0) + t.quantity;
          lastTrade[t.ticker] = t.price;
          firstBuy[t.ticker] ??= { date: d, price: t.price };
          checkTrade(t);
          break;
        }
        case 'sell': {
          cash += t.quantity * t.price - t.fees;
          hFlow -= t.quantity * t.price - t.fees;
          inc.dealing += t.fees;
          const proceeds = t.quantity * t.price - t.fees;
          const p = (pool[t.ticker] ??= { qty: 0, cost: 0 });
          const held = qty[t.ticker] ?? 0;
          let costOut = held ? p.cost * (t.quantity / held) : 0;
          qty[t.ticker] = held - t.quantity;
          if (Math.abs(qty[t.ticker]) < 1e-9) { qty[t.ticker] = 0; costOut = p.cost; }
          p.cost -= costOut;
          inc.proceeds += proceeds;
          inc.realised += proceeds - costOut; // average-cost pool, dealing charges included
          lastTrade[t.ticker] = t.price;
          checkTrade(t);
          break;
        }
      }
    }

    let holdingsValue = 0;
    let holdingsCost = 0;
    for (const [ticker, q] of Object.entries(qty)) {
      if (!q) continue;
      const p = priceGbp(ticker, d);
      if (p != null) holdingsValue += q * p;
      holdingsCost += pool[ticker]?.cost ?? 0;
    }
    const value = cash + holdingsValue;
    // Valuation uses closing prices, so flows count at the end of the day: the day's
    // return is earned only by money that was already in the account.
    if (prevValue > 0) index *= (value - flow) / prevValue;
    // Same rule for the holdings sleeve; days that start with no holdings are skipped.
    if (prevHoldings > 0) hIndex *= (holdingsValue - hFlow) / prevHoldings;
    const b = benchGbpAt(d);
    const shadowValue = b != null ? shadowUnits * b : null;
    daily.push({
      date: d, value, cash, holdingsValue, holdingsCost, netInvested, index, hIndex, benchGbp: b, shadowValue,
      hStart: prevHoldings, hFlow, hReturn: prevHoldings > 0 ? (holdingsValue - hFlow) / prevHoldings - 1 : null,
    });
    prevValue = value;
    prevHoldings = holdingsValue;
  }

  // Buy (or sell) benchmark units with an external flow, at that day's £ level.
  function shadowTrade(date, amount) {
    const b = benchGbpAt(date);
    if (b == null) { warnings.push(`No S&P 500 level for ${date}; that flow is left out of the comparison.`); return; }
    shadowUnits += amount / b;
    shadowFlows.push({ date, amount: -amount });
  }

  function checkTrade(t) {
    if (ACCRUING_BONDS[t.ticker]) return;
    const m = marketPrice(t.ticker, t.date);
    if (m == null) return;
    tradeChecks.push({ date: t.date, ticker: t.ticker, action: t.action, paid: t.price, market: m, diff: m / t.price - 1 });
  }

  // ── Benchmark rebased to the first day ─────────────────
  const b0 = daily.find(r => r.benchGbp != null)?.benchGbp;
  for (const r of daily) r.benchIndex = b0 && r.benchGbp != null ? r.benchGbp / b0 : null;

  const last = daily.at(-1);
  const first = daily[0];
  const years = yearsBetween(start, today);

  // ── Returns per calendar year (TWR, chained daily) ─────
  const byYear = [];
  let prevEnd = { index: 1, hIndex: 1, benchIndex: 1, date: start, value: 0 };
  for (const y of [...new Set(daily.map(r => r.date.slice(0, 4)))]) {
    const rows = daily.filter(r => r.date.startsWith(y));
    const end = rows.at(-1);
    const partial = rows[0].date !== `${y}-01-01` || end.date !== `${y}-12-31`;
    byYear.push({
      year: y,
      from: y === start.slice(0, 4) ? start : `${y}-01-01`,
      to: end.date,
      partial,
      twr: end.index / prevEnd.index - 1,
      holdingsTwr: end.hIndex / prevEnd.hIndex - 1,
      benchmark: end.benchIndex != null && prevEnd.benchIndex ? end.benchIndex / prevEnd.benchIndex - 1 : null,
      startValue: prevEnd.value,
      endValue: end.value,
      ...roundAll(income[y] || {}),
    });
    prevEnd = end;
  }

  // ── Financial statements per year ──────────────────────
  // Income statement, balance sheet and cash-flow statement, built only from the ledger
  // and the daily valuation. Each statement carries a check that should be 0.
  const statements = [];
  let open = { holdingsValue: 0, holdingsCost: 0, cash: 0, netInvested: 0, value: 0 };
  for (const y of byYear) {
    const inc = income[y.year] || {};
    const rows = daily.filter(r => r.date.startsWith(y.year));
    const end = rows.at(-1);
    const n = k => inc[k] ?? 0;
    const unrealisedOpen = open.holdingsValue - open.holdingsCost;
    const unrealisedEnd = end.holdingsValue - end.holdingsCost;
    const realisedIncome = n('dividends') + n('interest') + n('realised');
    const netRealised = realisedIncome - n('fees');
    const totalReturn = netRealised + (unrealisedEnd - unrealisedOpen);
    const operating = n('dividends') + n('interest') - n('fees');
    const investing = n('proceeds') - n('purchases');
    const financing = n('deposits') - n('withdrawals');
    const avgNetAssets = rows.reduce((s, r) => s + r.value, 0) / rows.length;
    statements.push(roundAll({
      year: y.year, from: y.from, to: y.to, partial: y.partial,
      // Income statement
      dividends: n('dividends'),
      interest: n('interest'),
      realisedGains: n('realised'),
      totalRealisedIncome: realisedIncome,
      platformFees: -n('fees'),
      netRealisedProfit: netRealised,
      unrealisedChange: unrealisedEnd - unrealisedOpen,
      totalReturn,
      checkIncome: totalReturn - (end.value - open.value - financing),
      // Balance sheet
      investments: end.holdingsValue,
      cash: end.cash,
      totalAssets: end.value,
      capitalPaidIn: end.netInvested,
      retainedReturns: end.value - end.netInvested,
      totalEquity: end.value,
      // Cash-flow statement
      operating,
      purchases: -n('purchases'),
      proceeds: n('proceeds'),
      investing,
      deposits: n('deposits'),
      withdrawals: -n('withdrawals'),
      financing,
      netCashChange: operating + investing + financing,
      openingCash: open.cash,
      closingCash: open.cash + operating + investing + financing,
      checkCash: open.cash + operating + investing + financing - end.cash,
      // Notes
      investmentsAtCost: end.holdingsCost,
      unrealisedAtEnd: unrealisedEnd,
      dealingCharges: n('dealing'),
      averageNetAssets: avgNetAssets,
    }, ['year', 'from', 'to', 'partial']));
    const s = statements.at(-1);
    s.ongoingCharges = avgNetAssets ? n('fees') / avgNetAssets : null;
    s.holdingsCount = countHeldAt(end.date);
    open = end;
  }
  for (const s of statements) {
    if (Math.abs(s.checkIncome) > 0.05 || Math.abs(s.checkCash) > 0.05) {
      warnings.push(`Financial statements ${s.year} don't balance (income ${s.checkIncome}, cash ${s.checkCash}).`);
    }
  }

  function countHeldAt(date) {
    const held = {};
    for (const t of txs) {
      if (t.date > date) break;
      if (t.action === 'buy' || t.action === 'split') held[t.ticker] = (held[t.ticker] ?? 0) + t.quantity;
      if (t.action === 'sell') held[t.ticker] = (held[t.ticker] ?? 0) - t.quantity;
    }
    return Object.values(held).filter(q => Math.abs(q) > 1e-9).length;
  }

  // ── Since inception ────────────────────────────────────
  const twrCum = last.index - 1;
  const benchCum = last.benchIndex != null ? last.benchIndex - 1 : null;
  const irr = xirr([...externalFlows, { date: today, amount: last.value }]);
  const hCum = last.hIndex - 1;
  const sameFlows = last.shadowValue != null ? {
    value: last.shadowValue,
    gain: last.shadowValue - last.netInvested,
    irr: xirr([...shadowFlows, { date: today, amount: last.shadowValue }]),
    difference: last.value - last.shadowValue,
  } : null;

  // ── Holdings now ───────────────────────────────────────
  const holdings = Object.entries(qty)
    .filter(([, q]) => q)
    .map(([ticker, q]) => {
      const price = priceGbp(ticker, today);
      const lk = lookups[ticker];
      const value = price != null ? q * price : null;
      const cost = pool[ticker]?.cost ?? null;
      const source = ACCRUING_BONDS[ticker] ? 'accrual' : marketPrice(ticker, today) != null ? 'market' : 'last trade';
      if (source === 'last trade') warnings.push(`${ticker}: no market price, valued at the last trade price.`);
      return {
        ticker,
        quantity: q,
        price,
        nativePrice: lk ? lk.at(today) : null,
        currency: lk?.currency ?? 'GBP',
        priceSource: source,
        value,
        cost,
        gain: value != null && cost != null ? value - cost : null,
        gainPct: value != null && cost ? value / cost - 1 : null,
      };
    })
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  holdings.forEach(h => { h.weight = h.value != null && last.value ? h.value / last.value : null; });

  const offTrades = tradeChecks.filter(c => Math.abs(c.diff) > 0.15);
  offTrades.forEach(c => warnings.push(
    `${c.ticker} ${c.action} on ${c.date}: paid £${c.paid.toFixed(2)}, market close £${c.market.toFixed(2)} (${(c.diff * 100).toFixed(0)}%).`));
  if (!bench) warnings.push('No benchmark data.');

  return {
    asOf: today,
    startDate: start,
    years,
    summary: {
      totalValue: last.value,
      holdingsValue: last.holdingsValue,
      cash: last.cash,
      netInvested: last.netInvested,
      totalGain: last.value - last.netInvested,
      unrealisedGain: holdings.reduce((s, h) => s + (h.gain ?? 0), 0),
      twr: { cumulative: twrCum, annualised: annualise(twrCum, years) },
      holdingsTwr: { cumulative: hCum, annualised: annualise(hCum, years) },
      irr,
      sameFlows,
      benchmark: { cumulative: benchCum, annualised: annualise(benchCum, years) },
    },
    holdings,
    byYear,
    statements,
    series: daily.map(r => ({
      date: r.date,
      portfolio: round(r.index * 100, 3),
      holdings: round(r.hIndex * 100, 3),
      benchmark: r.benchIndex != null ? round(r.benchIndex * 100, 3) : null,
      value: round(r.value, 2),
      invested: round(r.netInvested, 2),
      sameFlows: r.shadowValue != null ? round(r.shadowValue, 2) : null,
    })),
    tradeChecks: { count: tradeChecks.length, offBy15pct: offTrades.length, medianAbsDiff: median(tradeChecks.map(c => Math.abs(c.diff))) },
    warnings,
    ...(debug ? { daily } : {}),
  };
}

function round(n, dp) { return Math.round(n * 10 ** dp) / 10 ** dp; }
function roundAll(o, keep = []) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, keep.includes(k) ? v : round(v, 2)]));
}
function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

module.exports = { analyse, makeLookup, ACCRUING_BONDS };
