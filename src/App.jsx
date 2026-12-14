import { useCallback, useEffect, useState } from 'react'
import PerformanceChart from './components/PerformanceChart'
import { KpiRow, SameFlowsCard, HoldingsTable, ReturnsTable, IncomeTable, FinancialStatements, FundFacts, Transactions } from './components/Sections'
import { date as fmtDate } from './lib/format'
import { toDashboard as personal } from './views/personal'

// One entry per portfolio. Reodor will be added here (with its own adapter and CSV);
// the switch in the top bar appears automatically once there is more than one view.
const VIEWS = [
  { id: 'personal', label: 'Personal', adapt: personal },
]
const adapterFor = id => VIEWS.find(v => v.id === id)?.adapt ?? (x => x)

function TelescopeIcon() {
  return (
    <svg className="telescope-icon" viewBox="0 0 44 44" fill="none" stroke="currentColor"
      strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 12 L38 16 L38 20 L7 18 Z" />
      <circle cx="7" cy="15" r="5" />
      <path d="M38 16 L40 15 L40 21 L38 20" />
      <circle cx="23" cy="21.5" r="2.5" />
      <line x1="23" y1="24" x2="23" y2="27" />
      <line x1="23" y1="27" x2="9" y2="41" />
      <line x1="23" y1="27" x2="23" y2="41" />
      <line x1="23" y1="27" x2="37" y2="41" />
      <line x1="14" y1="36" x2="32" y2="36" />
    </svg>
  )
}

function RefreshIcon({ spinning }) {
  return (
    <svg className={spinning ? 'spin' : ''} width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  )
}

export default function App() {
  const [view, setView] = useState(() => {
    const saved = localStorage.getItem('view')
    return VIEWS.some(v => v.id === saved) ? saved : VIEWS[0].id
  })
  const [data, setData] = useState({})       // view id -> payload
  const [error, setError] = useState(null)   // { message }
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (id, { refresh = false } = {}) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/portfolio/${id}${refresh ? '?refresh=1' : ''}`)
      const body = await res.json().catch(() => null)
      if (!res.ok || !body) {
        throw Object.assign(new Error(body?.error || `Server error ${res.status} — is the API running?`))
      }
      setData(d => ({ ...d, [id]: adapterFor(id)(body) }))
    } catch (err) {
      setError({ message: err.message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    localStorage.setItem('view', view)
    if (!data[view]) load(view)
  }, [view]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = data[view]

  return (
    <div className="shell">
      <nav className="topnav" aria-label="Main">
        <div className="nav-brand">
          <TelescopeIcon />
          <span className="nav-brand-name">Reodor</span>
        </div>
        <div className="nav-actions">
          <button className="icon-btn" onClick={() => load(view, { refresh: true })} disabled={loading}
            title="Reload data" aria-label="Reload data">
            <RefreshIcon spinning={loading} />
          </button>
          {VIEWS.length > 1 && (
            <div className="view-switch" role="tablist" aria-label="Portfolio">
              {VIEWS.map(v => (
                <button key={v.id} role="tab" aria-selected={view === v.id}
                  className={`view-switch-btn${view === v.id ? ' view-switch-btn--active' : ''}`}
                  onClick={() => setView(v.id)}>{v.label}</button>
              ))}
            </div>
          )}
        </div>
      </nav>

      <main className="main">
        {error && <ErrorNotice error={error} onRetry={() => load(view, { refresh: true })} />}

        {!d && !error && <p className="loading-text">Loading…</p>}

        {d && (
          <>
            <header className="page-header">
              <div>
                <h1 className="page-title">{d.title}</h1>
                <p className="page-sub">{d.subtitle}</p>
              </div>
              <p className="page-meta">
                {d.view === 'reodor' && d.inceptionDate && <>Inception {fmtDate(d.inceptionDate)} · </>}
                Data from {fmtDate(d.startDate)} to {fmtDate(d.asOf)}
              </p>
            </header>

            {d.warnings?.length > 0 && (
              <ul className="warnings" aria-label="Data notes">
                {d.warnings.map(w => <li key={w}>{w}</li>)}
              </ul>
            )}

            <KpiRow kpis={d.kpis} />

            {d.sameFlows && <SameFlowsCard data={d.sameFlows} />}

            <PerformanceChart key={d.view} chart={d.chart} inceptionDate={d.inceptionDate} />

            <HoldingsTable holdings={d.holdings} cash={d.cash} total={d.total} asOf={d.asOf}
              live={d.view === 'personal'} />

            <div className="two-col">
              <ReturnsTable returns={d.returns} />
              {d.view === 'personal'
                ? <IncomeTable income={d.income} />
                : <FundFacts facts={d.facts} policies={d.policies} />}
            </div>

            {d.statements?.length > 0 && <FinancialStatements statements={d.statements} />}

            <Transactions key={`tx-${d.view}`} transactions={d.transactions} />
          </>
        )}
      </main>
    </div>
  )
}

function ErrorNotice({ error, onRetry }) {
  return (
    <article className="card notice">
      <h2 className="notice-title">Couldn’t load the data</h2>
      <p className="notice-text">{error.message}</p>
      <button className="btn btn--ghost btn--small" onClick={onRetry}>Try again</button>
    </article>
  )
}
