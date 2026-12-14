import { gbp, pct } from '../lib/format'

const cap = s => s.charAt(0).toUpperCase() + s.slice(1)

// Turns /api/portfolio/personal into the props the dashboard sections expect.
export function toDashboard(d) {
  const s = d.summary
  const bench = d.benchmarkLabel

  const kpis = [
    { label: 'Total value', value: s.totalValue, format: 'gbp0',
      sub: `Paid in ${gbp(s.netInvested, 0)} · gain ${s.totalGain >= 0 ? '+' : ''}${gbp(s.totalGain, 0)}` },
    { label: 'TWR p.a. since inception', value: s.twr.annualised, format: 'pct', tone: true,
      sub: `${pct(s.twr.cumulative, 1)} cumulative · time-weighted` },
    { label: 'IRR p.a. (your return)', value: s.irr, format: 'pct', tone: true,
      sub: 'Money-weighted, after all flows' },
    { label: 'S&P 500 TR £ p.a.', value: s.benchmark.annualised, format: 'pct', tone: true,
      sub: `${pct(s.benchmark.cumulative, 1)} cumulative · same period` },
    { label: 'Unrealised gain', value: s.unrealisedGain, format: 'gbpSigned', tone: true,
      sub: `On holdings worth ${gbp(s.holdingsValue, 0)}` },
    { label: 'Cash', value: s.cash, format: 'gbp0',
      sub: `${pct(s.cash / s.totalValue, 1, { signed: false })} of the account` },
  ]

  const diff = (a, b) => (a != null && b != null ? a - b : null)
  const row = (account, holdings, benchmark) => [
    { v: account, fmt: 'pct' },
    { v: holdings, fmt: 'pct' },
    { v: benchmark, fmt: 'pct' },
    { v: diff(account, benchmark), fmt: 'pct' },
  ]
  const yearRows = d.byYear.map(y => ({
    label: y.year,
    note: y.partial ? `${y.from.slice(5).split('-').reverse().join('/')} – ${y.to.slice(5).split('-').reverse().join('/')}` : '',
    cells: row(y.twr, y.holdingsTwr, y.benchmark),
  }))
  const same = s.sameFlows

  return {
    view: d.view,
    title: d.title,
    subtitle: d.subtitle,
    asOf: d.asOf,
    startDate: d.startDate,
    warnings: d.warnings,
    kpis,
    chart: {
      measures: [{ key: 'portfolio', label: 'Whole account (TWR)' }],
      secondary: { key: 'holdings', label: 'Holdings only (excl. cash)' },
      benchmark: { key: 'benchmark', label: bench },
      points: d.series.map(p => ({ date: p.date, portfolio: p.portfolio, holdings: p.holdings, benchmark: p.benchmark })),
      model: null,
      value: {
        points: d.series.map(p => ({ date: p.date, value: p.value, invested: p.invested, sameFlows: p.sameFlows })),
        valueLabel: 'Account value',
        investedLabel: 'Net money paid in',
        shadow: { key: 'sameFlows', label: 'Same cash flows into S&P 500' },
      },
    },
    sameFlows: same && {
      benchmarkLabel: bench,
      account: { value: s.totalValue, gain: s.totalGain, irr: s.irr },
      benchmark: { value: same.value, gain: same.gain, irr: same.irr },
      netInvested: s.netInvested,
      difference: same.difference,
    },
    holdings: d.holdings.map(h => ({
      ticker: h.ticker,
      name: h.name,
      shares: h.quantity,
      price: h.nativePrice ?? h.price,
      currency: h.nativePrice != null ? h.currency : 'GBP',
      dayPct: null,
      value: h.value,
      weight: h.weight,
      cost: h.cost,
      gain: h.gain,
      gainPct: h.gainPct,
    })),
    cash: s.cash,
    total: s.totalValue,
    returns: {
      title: 'Returns by calendar year',
      columns: ['Whole account', 'Holdings only', 'S&P 500 TR £', 'Account vs S&P'],
      rows: [
        ...yearRows,
        {
          label: 'Since inception (cumulative)', emphasis: true, note: `${d.startDate} – ${d.asOf}`,
          cells: row(s.twr.cumulative, s.holdingsTwr.cumulative, s.benchmark.cumulative),
        },
        {
          label: 'Since inception (per year)', emphasis: true, note: `${d.years.toFixed(1)} years · time-weighted`,
          cells: row(s.twr.annualised, s.holdingsTwr.annualised, s.benchmark.annualised),
        },
        {
          label: 'IRR (money-weighted)', note: 'S&P column: the same cash flows invested in the index',
          cells: [{ v: s.irr, fmt: 'pct' }, { v: null }, { v: same?.irr, fmt: 'pct' }, { v: diff(s.irr, same?.irr), fmt: 'pct' }],
        },
      ],
    },
    income: d.byYear,
    statements: d.statements,
    transactions: d.transactions.map(t => ({
      date: t.date,
      type: cap(t.action),
      security: t.ticker,
      quantity: t.quantity,
      amount: t.amount,
      note: [t.name, t.price != null ? `@ ${gbp(t.price)}` : '', t.fees ? `fees ${gbp(t.fees)}` : '']
        .filter(Boolean).join(' · '),
    })),
  }
}
