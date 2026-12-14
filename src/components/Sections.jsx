import { useState } from 'react'
import { byFormat, gbp, gbpSigned, pct, number, date as fmtDate, tone } from '../lib/format'

export function KpiRow({ kpis }) {
  return (
    <section className="metrics-row" aria-label="Key figures">
      {kpis.map(k => (
        <article key={k.label} className="metric-tile">
          <p className="metric-label">{k.label}</p>
          <p className={`metric-value ${k.tone ? tone(k.value) : ''}`}>{byFormat(k.value, k.format)}</p>
          {k.sub && <p className="metric-sub">{k.sub}</p>}
        </article>
      ))}
    </section>
  )
}

// Actual account vs. the same deposits/withdrawals invested in the benchmark on the same dates.
export function SameFlowsCard({ data }) {
  const rows = [
    ['Your account', data.account],
    [`Same cash flows into ${data.benchmarkLabel}`, data.benchmark],
  ]
  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">Same money, invested in the S&amp;P 500</h2>
        <span className="card-meta">Every deposit and withdrawal on the same date · net paid in {gbp(data.netInvested, 0)}</span>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr><th /><th className="num">Value today</th><th className="num">Gain</th><th className="num">IRR p.a.</th></tr>
          </thead>
          <tbody>
            {rows.map(([label, r]) => (
              <tr key={label}>
                <td><span className="row-label">{label}</span></td>
                <td className="num">{gbp(r.value, 0)}</td>
                <td className={`num ${tone(r.gain)}`}>{gbpSigned(r.gain)}</td>
                <td className={`num ${tone(r.irr)}`}>{pct(r.irr)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td><span className="row-label">Difference</span></td>
              <td className={`num ${tone(data.difference)}`}>{gbpSigned(data.difference)}</td>
              <td />
              <td className={`num ${tone(data.account.irr - data.benchmark.irr)}`}>
                {pct(data.account.irr - data.benchmark.irr)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </article>
  )
}

export function HoldingsTable({ holdings, cash, total, asOf, live }) {
  const has = key => holdings.some(h => h[key] != null)
  const cols = [
    { key: 'name',   label: 'Security', render: h => (
      <div className="sec-cell">
        <span className="ticker">{h.ticker}</span>
        <span className="holding-name">{h.name}</span>
      </div>
    ) },
    { key: 'shares', label: 'Shares',     num: true, render: h => number(h.shares, 2) },
    has('price')  && { key: 'price',  label: 'Price', num: true, render: h => (
      <>{number(h.price, 2)}{h.currency && <span className="ccy"> {h.currency}</span>}</>
    ) },
    has('dayPct') && { key: 'dayPct', label: 'Day', num: true, render: h => <span className={tone(h.dayPct)}>{pct(h.dayPct, 1)}</span> },
    { key: 'value',  label: 'Value',      num: true, render: h => gbp(h.value, 0) },
    { key: 'weight', label: 'Weight', render: h => <WeightBar w={h.weight} /> },
    { key: 'cost',   label: 'Cost',       num: true, render: h => gbp(h.cost, 0) },
    { key: 'gain',   label: 'Gain',       num: true, render: h => <span className={tone(h.gain)}>{gbpSigned(h.gain)}</span> },
    { key: 'gainPct', label: 'Gain %',    num: true, render: h => <span className={tone(h.gainPct)}>{pct(h.gainPct, 1)}</span> },
  ].filter(Boolean)

  const holdingsValue = holdings.reduce((s, h) => s + (h.value ?? 0), 0)
  const costTotal = holdings.reduce((s, h) => s + (h.cost ?? 0), 0)
  const gainTotal = holdings.reduce((s, h) => s + (h.gain ?? 0), 0)
  const dayGbp = holdings.reduce((s, h) => s + (h.dayPct != null && h.value != null ? h.value - h.value / (1 + h.dayPct) : 0), 0)

  const footerCell = key => {
    switch (key) {
      case 'name':    return <span className="ticker">Total</span>
      case 'dayPct':  return <span className={tone(dayGbp)}>{pct(dayGbp / (holdingsValue - dayGbp), 1)}</span>
      case 'value':   return gbp(total, 0)
      case 'weight':  return <WeightBar w={1} />
      case 'cost':    return gbp(costTotal, 0)
      case 'gain':    return <span className={tone(gainTotal)}>{gbpSigned(gainTotal)}</span>
      case 'gainPct': return <span className={tone(gainTotal)}>{pct(costTotal ? gainTotal / costTotal : null, 1)}</span>
      default:        return ''
    }
  }

  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">Holdings</h2>
        <span className="card-meta">{live ? `Latest closes · ${fmtDate(asOf)}` : `Valued ${fmtDate(asOf)}`} · {holdings.length} positions</span>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>{cols.map(c => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {holdings.map(h => (
              <tr key={h.ticker}>
                {cols.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{c.render(h)}</td>)}
              </tr>
            ))}
            <tr className="row-cash">
              {cols.map(c => (
                <td key={c.key} className={c.num ? 'num' : ''}>
                  {c.key === 'name' ? <span className="ticker">Cash</span>
                    : c.key === 'value' ? gbp(cash, 0)
                    : c.key === 'weight' ? <WeightBar w={total ? cash / total : null} />
                    : ''}
                </td>
              ))}
            </tr>
          </tbody>
          <tfoot>
            <tr>{cols.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{footerCell(c.key)}</td>)}</tr>
          </tfoot>
        </table>
      </div>
    </article>
  )
}

function WeightBar({ w }) {
  return (
    <div className="weight-cell">
      <div className="weight-bar-bg"><div className="weight-bar-fill" style={{ width: `${Math.max(0, Math.min(1, w ?? 0)) * 100}%` }} /></div>
      <span className="weight-pct">{pct(w, 1, { signed: false })}</span>
    </div>
  )
}

export function ReturnsTable({ returns }) {
  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">{returns.title}</h2>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th />
              {returns.columns.map(c => <th key={c} className="num">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {returns.rows.map(r => (
              <tr key={r.label} className={r.emphasis ? 'row-emphasis' : ''}>
                <td>
                  <span className="row-label">{r.label}</span>
                  {r.note && <span className="row-note">{r.note}</span>}
                </td>
                {r.cells.map((c, i) => (
                  <td key={i} className={`num ${c.fmt?.startsWith('pct') ? tone(c.v) : ''}`}>
                    {c.v == null ? '' : byFormat(c.v, c.fmt)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

// [key, label, emphasise, neutral (no gain/loss colour)]
const INCOME_ROWS = [
  ['dividends', 'Dividends'],
  ['interest', 'Interest on cash'],
  ['fees', 'Platform fees (cost)', false, true],
  ['dealing', 'Dealing charges (cost)', false, true],
  ['deposits', 'Money paid in', false, true],
  ['withdrawals', 'Money taken out', false, true],
  ['endValue', 'Value at year end', true, true],
]

export function IncomeTable({ income }) {
  const years = [...income].reverse()
  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">Cash flows by year</h2>
        <span className="card-meta">£</span>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr><th />{years.map(y => <th key={y.year} className="num">{y.year}</th>)}</tr>
          </thead>
          <tbody>
            {INCOME_ROWS.map(([key, label, strong, neutral]) => (
              <tr key={key} className={strong ? 'row-emphasis' : ''}>
                <td><span className="row-label">{label}</span></td>
                {years.map(y => (
                  <td key={y.year} className={`num ${neutral ? '' : tone(y[key])}`}>
                    {y[key] == null || y[key] === 0 ? '–' : number(y[key], 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

// Statement rows: [key, label, kind]. kind: 'total' (bold, rule above), 'check' (should be 0),
// 'pct' (a ratio), 'count'; anything else is a £ line.
const STATEMENTS = [
  { id: 'income', label: 'Income statement', rows: [
    ['dividends', 'Dividends received'],
    ['interest', 'Interest on cash'],
    ['realisedGains', 'Realised capital gains'],
    ['totalRealisedIncome', 'Total realised income', 'total'],
    ['platformFees', 'HL platform fees'],
    ['netRealisedProfit', 'Net realised profit', 'total'],
    ['unrealisedChange', 'Change in unrealised gains'],
    ['totalReturn', 'Total return for the year', 'total'],
    ['checkIncome', 'Check: vs change in value less money paid in', 'check'],
  ] },
  { id: 'balance', label: 'Balance sheet', rows: [
    ['investments', 'Investments at market value'],
    ['cash', 'Cash'],
    ['totalAssets', 'Total assets', 'total'],
    ['capitalPaidIn', 'Net capital paid in (cumulative)'],
    ['retainedReturns', 'Retained returns (cumulative)'],
    ['totalEquity', 'Total equity', 'total'],
  ] },
  { id: 'cash', label: 'Cash flow', rows: [
    ['dividends', 'Dividends received'],
    ['interest', 'Interest received'],
    ['platformFees', 'Platform fees paid'],
    ['operating', 'Net cash from operating activities', 'total'],
    ['purchases', 'Purchases of investments'],
    ['proceeds', 'Proceeds from sales'],
    ['investing', 'Net cash from investing activities', 'total'],
    ['deposits', 'Money paid in'],
    ['withdrawals', 'Money withdrawn'],
    ['financing', 'Net cash from financing activities', 'total'],
    ['netCashChange', 'Net change in cash', 'total'],
    ['openingCash', 'Opening cash'],
    ['closingCash', 'Closing cash', 'total'],
    ['checkCash', 'Check: vs balance sheet cash', 'check'],
  ] },
  { id: 'notes', label: 'Notes', rows: [
    ['investmentsAtCost', 'Investments at cost (incl. dealing charges)'],
    ['unrealisedAtEnd', 'Unrealised gains at period end'],
    ['dealingCharges', 'Dealing charges (inside cost)'],
    ['averageNetAssets', 'Average net assets (daily)'],
    ['ongoingCharges', 'Ongoing charges (platform fees ÷ average net assets)', 'pct'],
    ['holdingsCount', 'Number of holdings at period end', 'count'],
  ] },
]

export function FinancialStatements({ statements }) {
  const [tab, setTab] = useState('income')
  const current = STATEMENTS.find(s => s.id === tab)
  const years = [...statements].reverse()
  const cell = (v, kind) => {
    if (v == null) return ''
    if (kind === 'pct') return pct(v, 2, { signed: false })
    if (kind === 'count') return number(v, 0)
    if (Math.abs(v) < 0.005) return '–'
    return number(v, 2)
  }
  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">Financial statements</h2>
        <div className="chart-controls">
          <div className="view-tabs" role="group" aria-label="Statement">
            {STATEMENTS.map(s => (
              <button key={s.id} className={`view-tab${tab === s.id ? ' view-tab--active' : ''}`}
                onClick={() => setTab(s.id)}>{s.label}</button>
            ))}
          </div>
          <span className="card-meta">£ · checks should be –</span>
        </div>
      </div>
      <div className="table-scroll">
        <table className="data-table statements">
          <thead>
            <tr>
              <th />
              {years.map(y => (
                <th key={y.year} className="num">
                  {y.year}
                  {y.partial && <span className="row-note">to {fmtDate(y.to)}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {current.rows.map(([key, label, kind]) => (
              <tr key={key} className={kind === 'total' ? 'row-emphasis' : kind === 'check' ? 'row-check' : ''}>
                <td><span className="row-label">{label}</span></td>
                {years.map(y => (
                  <td key={y.year} className="num">{cell(y[key], kind)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

export function FundFacts({ facts, policies }) {
  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">Fund facts</h2>
      </div>
      <dl className="facts">
        {facts.map(f => (
          <div key={f.label} className="fact">
            <dt>{f.label}</dt>
            <dd>{byFormat(f.value, f.fmt)}{f.note && <span className="row-note">{f.note}</span>}</dd>
          </div>
        ))}
      </dl>
      {policies?.length > 0 && (
        <>
          <p className="facts-heading">Policies</p>
          <dl className="facts">
            {policies.map(p => (
              <div key={p.label} className="fact"><dt>{p.label}</dt><dd>{p.value}</dd></div>
            ))}
          </dl>
        </>
      )}
    </article>
  )
}

const PAGE = 15

export function Transactions({ transactions }) {
  const [showAll, setShowAll] = useState(false)
  const [type, setType] = useState('All')
  const types = ['All', ...new Set(transactions.map(t => t.type))]
  const filtered = type === 'All' ? transactions : transactions.filter(t => t.type === type)
  const rows = showAll ? filtered : filtered.slice(0, PAGE)

  return (
    <article className="card">
      <div className="card-header">
        <h2 className="card-title">Transactions</h2>
        <div className="chart-controls">
          <label className="select-wrap">
            <span className="sr-only">Type</span>
            <select value={type} onChange={e => { setType(e.target.value); setShowAll(false) }}>
              {types.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          <span className="card-meta">{filtered.length} entries</span>
        </div>
      </div>
      <div className="table-scroll">
        <table className="data-table tx">
          <thead>
            <tr>
              <th>Date</th><th>Type</th><th>Security</th>
              <th className="num">Quantity</th><th className="num">Amount £</th><th>Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => (
              <tr key={`${t.date}-${i}`}>
                <td className="muted nowrap">{fmtDate(t.date)}</td>
                <td><span className={`tx-type tx-type--${t.type.toLowerCase().replace(/\s+/g, '-')}`}>{t.type}</span></td>
                <td>{t.security}</td>
                <td className="num">{t.quantity == null ? '' : number(t.quantity, 2)}</td>
                <td className={`num ${tone(t.amount)}`}>{t.amount == null ? '' : gbp(t.amount)}</td>
                <td className="muted note-cell" title={t.note}>{t.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > PAGE && (
        <button className="btn btn--ghost btn--small" onClick={() => setShowAll(s => !s)}>
          {showAll ? 'Show fewer' : `Show all ${filtered.length}`}
        </button>
      )}
    </article>
  )
}
