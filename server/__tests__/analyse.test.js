'use strict';

const { analyse, makeLookup } = require('../lib/analyse');
const { xirr, annualise } = require('../lib/returns');
const { parseTransactions } = require('../lib/transactions');

const tx = (date, action, extra = {}) => ({ date, action, ticker: '', quantity: null, price: null, currency: 'GBP', fees: 0, ...extra });

describe('xirr', () => {
  test('one year, 10% growth', () => {
    expect(xirr([{ date: '2024-01-01', amount: -100 }, { date: '2025-01-01', amount: 110 }])).toBeCloseTo(0.10, 2);
  });
  test('two deposits', () => {
    const r = xirr([
      { date: '2023-01-01', amount: -1000 },
      { date: '2024-01-01', amount: -1000 },
      { date: '2025-01-01', amount: 2310 },
    ]);
    // 1000*(1+r)^2 + 1000*(1+r) = 2310  ->  r = 10%
    expect(r).toBeCloseTo(0.10, 2);
  });
  test('annualise skips periods under a year', () => {
    expect(annualise(0.21, 2)).toBeCloseTo(0.1, 6);
    expect(annualise(0.05, 0.5)).toBeNull();
  });
});

describe('makeLookup', () => {
  test('forward-fills and undoes later splits', () => {
    const lk = makeLookup({
      currency: 'USD',
      points: { '2024-01-02': 10, '2024-01-05': 12, '2024-02-01': 100 },
      splits: [{ date: '2024-01-15', ratio: 10 }],
    });
    expect(lk.at('2024-01-01')).toBeNull();
    expect(lk.at('2024-01-03')).toBe(100); // 10 adjusted -> 100 actually traded
    expect(lk.at('2024-01-10')).toBe(120);
    expect(lk.at('2024-02-03')).toBe(100);
  });
});

describe('analyse', () => {
  // Stock priced in GBP: 100 -> 110 -> 121. A second deposit mid-way must not
  // change the time-weighted return.
  const market = {
    prices: { ABC: { currency: 'GBP', points: { '2024-01-01': 100, '2024-01-02': 110, '2024-01-03': 121 }, splits: [] } },
    fx: {},
    benchmark: { currency: 'USD', points: { '2024-01-01': 50, '2024-01-03': 55 }, splits: [] },
    benchmarkFx: { currency: 'USD', points: { '2024-01-01': 1.25, '2024-01-03': 1.25 }, splits: [] },
  };
  const transactions = [
    tx('2024-01-01', 'deposit', { price: 1000 }),
    tx('2024-01-01', 'buy', { ticker: 'ABC', quantity: 10, price: 100 }),
    tx('2024-01-02', 'deposit', { price: 5000 }),
  ];
  const r = analyse({ transactions, today: '2024-01-03', market });

  test('values cash plus holdings', () => {
    expect(r.summary.totalValue).toBeCloseTo(5000 + 10 * 121);
    expect(r.summary.cash).toBeCloseTo(5000);
    expect(r.holdings[0]).toMatchObject({ ticker: 'ABC', quantity: 10, cost: 1000 });
    expect(r.holdings[0].gain).toBeCloseTo(210);
  });

  test('uninvested cash dilutes the whole-account TWR', () => {
    // Day 2: (6100 - 5000 deposit) / 1000 = +10%. Day 3: the 5000 sits in cash, 6210 / 6100.
    expect(r.summary.twr.cumulative).toBeCloseTo(1.1 * (6210 / 6100) - 1, 6);
  });

  test('TWR is not distorted by the size or timing of deposits', () => {
    // The second deposit is invested at once, so the account tracks the stock: +21%.
    const invested = analyse({
      transactions: [...transactions, tx('2024-01-02', 'buy', { ticker: 'ABC', quantity: 5000 / 110, price: 110 })],
      today: '2024-01-03', market,
    });
    expect(invested.summary.twr.cumulative).toBeCloseTo(0.21, 6);
  });

  test('holdings-only TWR ignores the uninvested cash', () => {
    // The shares rose 100 -> 121 while the second deposit sat in cash.
    expect(r.summary.holdingsTwr.cumulative).toBeCloseTo(0.21, 6);
    expect(r.byYear[0].holdingsTwr).toBeCloseTo(0.21, 6);
    expect(r.series.at(-1).holdings).toBeCloseTo(121, 3);
  });

  test('holdings-only TWR: sales and dividends leave the sleeve, purchases enter it', () => {
    const more = analyse({
      transactions: [
        ...transactions,
        tx('2024-01-02', 'sell', { ticker: 'ABC', quantity: 5, price: 110 }),
        tx('2024-01-03', 'dividend', { ticker: 'ABC', price: 50 }),
      ],
      today: '2024-01-03', market,
    });
    // Day 2: (550 + 550 sold) / 1000 = +10%. Day 3: (605 + 50 dividend) / 550 = +19.09%.
    expect(more.summary.holdingsTwr.cumulative).toBeCloseTo(1.1 * (655 / 550) - 1, 6);
  });

  test('same cash flows into the S&P 500', () => {
    // £ level = USD level / 1.25: 40 on days 1-2 (forward-filled), 44 on day 3.
    // 1000/40 + 5000/40 = 150 units, worth 150 * 44 = 6600 today.
    expect(r.summary.sameFlows.value).toBeCloseTo(6600, 6);
    expect(r.summary.sameFlows.difference).toBeCloseTo(6210 - 6600, 6);
    expect(r.series.at(-1).sameFlows).toBeCloseTo(6600, 2);
  });

  test('benchmark is converted to GBP and rebased', () => {
    expect(r.summary.benchmark.cumulative).toBeCloseTo(0.10, 6);
    expect(r.series[0]).toMatchObject({ portfolio: 100, benchmark: 100 });
  });

  test('fees and dealing charges lower the return; they are not flows', () => {
    const withFee = analyse({
      transactions: [...transactions, tx('2024-01-03', 'fee', { price: 100 })],
      today: '2024-01-03', market,
    });
    expect(withFee.summary.twr.cumulative).toBeLessThan(r.summary.twr.cumulative);
    expect(withFee.summary.netInvested).toBe(6000);
  });

  test('financial statements: realised gain at average cost, and every statement balances', () => {
    const fs = analyse({
      transactions: [
        ...transactions,
        tx('2024-01-02', 'buy', { ticker: 'ABC', quantity: 10, price: 110, fees: 10 }),
        tx('2024-01-03', 'sell', { ticker: 'ABC', quantity: 5, price: 121, fees: 5 }),
        tx('2024-01-03', 'dividend', { ticker: 'ABC', price: 20 }),
        tx('2024-01-03', 'interest', { price: 3 }),
        tx('2024-01-03', 'fee', { price: 2 }),
      ],
      today: '2024-01-03', market,
    }).statements[0];
    // Pool: 20 shares cost 1000 + 1110 = 2110, so 5 sold cost 527.50; proceeds 605 - 5 = 600.
    expect(fs.realisedGains).toBeCloseTo(72.5, 2);
    expect(fs.purchases).toBeCloseTo(-2110, 2);
    expect(fs.proceeds).toBeCloseTo(600, 2);
    expect(fs.netRealisedProfit).toBeCloseTo(20 + 3 + 72.5 - 2, 2);
    // 15 shares left at cost 1582.50, worth 15 x 121 = 1815.
    expect(fs.investmentsAtCost).toBeCloseTo(1582.5, 2);
    expect(fs.unrealisedChange).toBeCloseTo(1815 - 1582.5, 2);
    expect(fs.totalAssets).toBeCloseTo(fs.capitalPaidIn + fs.retainedReturns, 2);
    expect(fs.totalReturn).toBeCloseTo(fs.totalAssets - 6000, 2);
    expect(fs.checkIncome).toBe(0);
    expect(fs.checkCash).toBe(0);
    expect(fs.holdingsCount).toBe(1);
  });

  test('accruing bond moves linearly to par', () => {
    const bond = analyse({
      transactions: [
        tx('2026-12-03', 'deposit', { price: 1000 }),
        tx('2026-12-03', 'buy', { ticker: 'TR27', quantity: 1000, price: 0.99 }),
      ],
      today: '2027-06-05',
      market: { prices: {}, fx: {}, benchmark: null, benchmarkFx: null },
    });
    const h = bond.holdings[0];
    const frac = (Date.parse('2027-06-05') - Date.parse('2026-12-03')) / (Date.parse('2027-12-07') - Date.parse('2026-12-03'));
    expect(h.price).toBeCloseTo(0.99 + 0.01 * frac, 8);
    expect(h.priceSource).toBe('accrual');
  });
});

describe('parseTransactions', () => {
  test('reads the standard columns and sorts by date', () => {
    const rows = parseTransactions(
      'date,ticker,action,quantity,price,currency,fees\n' +
      '2024-02-01,POOL,buy,4,150.5,GBP,11.95\n' +
      '2024-01-01,,deposit,,1000,GBP,\n');
    expect(rows.map(r => r.action)).toEqual(['deposit', 'buy']);
    expect(rows[1]).toMatchObject({ ticker: 'POOL', quantity: 4, price: 150.5, fees: 11.95 });
  });
  test('rejects unknown actions', () => {
    expect(() => parseTransactions('date,ticker,action,quantity,price,currency,fees\n2024-01-01,,gift,,1,GBP,\n'))
      .toThrow(/unknown action/);
  });
});
