import { useMemo, useState } from 'react'
import {
  ComposedChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  ReferenceLine, ReferenceArea, CartesianGrid,
} from 'recharts'
import { pct, gbp, date as fmtDate } from '../lib/format'

// Validated (dataviz validator, dark surface #161410, all pairs): gold, blue and rose pass
// lightness, chroma, CVD and contrast checks. Every line is also named in the legend.
const COLOR = {
  primary:   '#BF9640',
  benchmark: '#4A94D4', // also the "same cash flows into the S&P 500" line: same index
  secondary: '#C46FA0',
  invested:  '#8C8478',
}

// Lines are shown as an index: 100 at the start of the selected range.
const ix = r => (r == null ? '—' : (100 * (1 + r)).toFixed(r > 9 ? 0 : 1))
const ixPct = r => (r == null ? '—' : `${ix(r)}  (${pct(r, 1)})`)

const RANGES = [
  { id: '1M',  months: 1 },
  { id: '3M',  months: 3 },
  { id: '6M',  months: 6 },
  { id: 'YTD', ytd: true },
  { id: '1Y',  months: 12 },
  { id: '3Y',  months: 36 },
  { id: '5Y',  months: 60 },
  { id: 'ALL' },
]

const ts = iso => Date.parse(`${iso}T00:00:00Z`)

function rangeStart(range, lastIso) {
  const last = new Date(`${lastIso}T00:00:00Z`)
  if (range.ytd) return Date.UTC(last.getUTCFullYear(), 0, 1) - 86400000 // include 31 Dec
  if (range.months) return Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - range.months, last.getUTCDate())
  return -Infinity
}

// Ranges are offered only when the history reaches back far enough to fill them.
function availableRanges(firstIso, lastIso) {
  if (!firstIso || !lastIso) return [RANGES.at(-1)]
  const first = ts(firstIso)
  return RANGES.filter(r => !r.months && !r.ytd ? true : first <= rangeStart(r, lastIso))
}

function niceTicks(min, max, count = 6) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min]
  const step = (max - min) / (count - 1)
  return Array.from({ length: count }, (_, i) => Math.round(min + i * step))
}

function tickLabel(t, spanDays) {
  const iso = new Date(t).toISOString().slice(0, 10)
  return fmtDate(iso, spanDays > 400 ? 'month' : 'short')
}

export default function PerformanceChart({ chart, inceptionDate }) {
  const points = chart.points
  const first = points[0]?.date
  const last = points.at(-1)?.date
  const ranges = useMemo(() => availableRanges(first, last), [first, last])

  const [mode, setMode] = useState('return')
  const [measure, setMeasure] = useState(chart.measures[0].key)
  const [rangeId, setRangeId] = useState('ALL')
  const range = ranges.find(r => r.id === rangeId) ?? ranges.at(-1)
  const measureLabel = chart.measures.find(m => m.key === measure)?.label ?? chart.measures[0].label

  const start = last ? rangeStart(range, last) : -Infinity
  const secondary = chart.secondary ?? null // e.g. holdings only, drawn next to the primary line
  const model = chart.model
  const modelUntil = model ? ts(model.until) : null

  // ── Return mode: rebase every line to the start of the selected range ──
  const returnData = useMemo(() => {
    const inRange = points.filter(p => ts(p.date) >= start && p[measure] != null)
    if (!inRange.length) return []
    const p0 = inRange[0][measure]
    // The benchmark may start later (Reodor: at inception). Start it on the portfolio line.
    const bIdx = inRange.findIndex(p => p.benchmark != null)
    const bAnchor = bIdx === -1 ? null : inRange[bIdx]
    return inRange.map(p => {
      const t = ts(p.date)
      const r = p[measure] / p0 - 1
      const row = { t, date: p.date }
      if (modelUntil != null && t <= modelUntil) row.model = r
      if (modelUntil == null || t >= modelUntil) row.primary = r
      if (bAnchor && p.benchmark != null) {
        row.benchmark = (bAnchor[measure] / p0) * (p.benchmark / bAnchor.benchmark) - 1
      }
      if (secondary && p[secondary.key] != null && inRange[0][secondary.key]) {
        row.secondary = p[secondary.key] / inRange[0][secondary.key] - 1
      }
      return row
    })
  }, [points, start, measure, modelUntil, secondary])

  // ── Value mode: £ value against money put in (and the same flows into the benchmark) ──
  const shadowKey = chart.value.shadow?.key
  const valueData = useMemo(() => chart.value.points
    .filter(p => ts(p.date) >= start)
    .map(p => ({
      t: ts(p.date), date: p.date, value: p.value, invested: p.invested,
      shadow: shadowKey ? p[shadowKey] : undefined,
    })),
  [chart.value.points, start, shadowKey])

  const data = mode === 'return' ? returnData : valueData
  const tMin = data[0]?.t
  const tMax = data.at(-1)?.t
  const spanDays = (tMax - tMin) / 86400000
  const ticks = niceTicks(tMin, tMax, spanDays < 20 ? 3 : 6)

  const lastRow = returnData.at(-1)
  const endPrimary = lastRow ? (lastRow.primary ?? lastRow.model) : null
  const endBench = lastRow?.benchmark
  const endSecondary = lastRow?.secondary
  const showModel = mode === 'return' && modelUntil != null && tMin != null && tMin < modelUntil
  const lastValue = valueData.at(-1)

  return (
    <article className="card chart-card">
      <div className="card-header chart-header">
        <h2 className="card-title">Performance</h2>
        <div className="chart-controls">
          {mode === 'return' && chart.measures.length > 1 && (
            <div className="view-tabs" role="group" aria-label="Measure">
              {chart.measures.map(m => (
                <button key={m.key} className={`view-tab${measure === m.key ? ' view-tab--active' : ''}`}
                  onClick={() => setMeasure(m.key)} aria-pressed={measure === m.key}>{m.label}</button>
              ))}
            </div>
          )}
          <div className="view-tabs" role="group" aria-label="Chart type">
            <button className={`view-tab${mode === 'return' ? ' view-tab--active' : ''}`}
              onClick={() => setMode('return')} aria-pressed={mode === 'return'}>Index</button>
            <button className={`view-tab${mode === 'value' ? ' view-tab--active' : ''}`}
              onClick={() => setMode('value')} aria-pressed={mode === 'value'}>£ Value</button>
          </div>
          <div className="period-tabs" role="group" aria-label="Time range">
            {ranges.map(r => (
              <button key={r.id} className={`period-tab${range.id === r.id ? ' period-tab--active' : ''}`}
                onClick={() => setRangeId(r.id)} aria-pressed={range.id === r.id}>{r.id}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Legend with end-of-range values (direct labels) */}
      <div className="chart-legend">
        {mode === 'return' ? (
          <>
            <LegendItem color={COLOR.primary} label={measureLabel} value={ixPct(endPrimary)} />
            {secondary && endSecondary != null && (
              <LegendItem color={COLOR.secondary} label={secondary.label} value={ixPct(endSecondary)} />
            )}
            {endBench != null && (
              <LegendItem color={COLOR.benchmark} label={chart.benchmark.label} value={ixPct(endBench)} />
            )}
            {showModel && <LegendItem color={COLOR.primary} dashed label={`${model.label} (before inception)`} />}
          </>
        ) : (
          <>
            <LegendItem color={COLOR.primary} label={chart.value.valueLabel} value={gbp(lastValue?.value, 0)} />
            {shadowKey && lastValue?.shadow != null && (
              <LegendItem color={COLOR.benchmark} label={chart.value.shadow.label} value={gbp(lastValue.shadow, 0)} />
            )}
            <LegendItem color={COLOR.invested} dashed label={chart.value.investedLabel} value={gbp(lastValue?.invested, 0)} />
          </>
        )}
        <span className="chart-legend-range">
          {data.length ? `${fmtDate(data[0].date)} – ${fmtDate(data.at(-1).date)}` : ''}
        </span>
      </div>

      <div className="chart-wrap">
        {data.length < 2 ? (
          <p className="chart-empty">Not enough data in this range yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height={340}>
            <ComposedChart data={data} margin={{ top: 12, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="rgba(234,228,217,0.06)" />
              <XAxis dataKey="t" type="number" scale="time" domain={[tMin, tMax]} ticks={ticks}
                tickFormatter={t => tickLabel(t, spanDays)}
                tick={{ fill: '#8C8478', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={{ stroke: 'rgba(234,228,217,0.10)' }} tickLine={false} minTickGap={24} />
              <YAxis
                tickFormatter={v => (mode === 'return' ? ix(v) : gbp(v, 0))}
                tick={{ fill: '#8C8478', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                axisLine={false} tickLine={false} width={mode === 'return' ? 52 : 70}
                domain={['auto', 'auto']} />

              {showModel && (
                <ReferenceArea x1={tMin} x2={modelUntil} fill="#BF9640" fillOpacity={0.05} ifOverflow="hidden"
                  label={{ value: 'Model record', position: 'insideTopLeft', fill: '#8C8478', fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
              )}
              {mode === 'return' && inceptionDate && ts(inceptionDate) > tMin && ts(inceptionDate) <= tMax && (
                <ReferenceLine x={ts(inceptionDate)} stroke="rgba(234,228,217,0.25)" strokeDasharray="3 3"
                  label={{ value: 'Inception', position: 'insideTopRight', fill: '#8C8478', fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
              )}
              {mode === 'return' && <ReferenceLine y={0} stroke="rgba(234,228,217,0.17)" />}

              <Tooltip content={<ChartTooltip mode={mode} chart={chart} measureLabel={measureLabel} />}
                cursor={{ stroke: 'rgba(234,228,217,0.25)', strokeWidth: 1 }} />

              {mode === 'return' ? (
                <>
                  <Line dataKey="benchmark" stroke={COLOR.benchmark} strokeWidth={2} dot={false}
                    activeDot={{ r: 4, stroke: '#161410', strokeWidth: 2 }} isAnimationActive={false} connectNulls />
                  {secondary && (
                    <Line dataKey="secondary" stroke={COLOR.secondary} strokeWidth={2} dot={false}
                      activeDot={{ r: 4, stroke: '#161410', strokeWidth: 2 }} isAnimationActive={false} />
                  )}
                  <Line dataKey="model" stroke={COLOR.primary} strokeWidth={2} strokeDasharray="5 4" dot={false}
                    activeDot={{ r: 4, stroke: '#161410', strokeWidth: 2 }} isAnimationActive={false} />
                  <Line dataKey="primary" stroke={COLOR.primary} strokeWidth={2} dot={false}
                    activeDot={{ r: 4, stroke: '#161410', strokeWidth: 2 }} isAnimationActive={false} />
                </>
              ) : (
                <>
                  <Line dataKey="invested" type="stepAfter" stroke={COLOR.invested} strokeWidth={1.5} strokeDasharray="4 4"
                    dot={false} activeDot={false} isAnimationActive={false} />
                  {shadowKey && (
                    <Line dataKey="shadow" stroke={COLOR.benchmark} strokeWidth={2} dot={false}
                      activeDot={{ r: 4, stroke: '#161410', strokeWidth: 2 }} isAnimationActive={false} />
                  )}
                  <Line dataKey="value" stroke={COLOR.primary} strokeWidth={2} dot={data.length < 8 ? { r: 3, fill: COLOR.primary } : false}
                    activeDot={{ r: 4, stroke: '#161410', strokeWidth: 2 }} isAnimationActive={false} />
                </>
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {mode === 'value' && chart.model && (
        <p className="chart-footnote">£ values start at inception; the model record has no £ history.</p>
      )}
    </article>
  )
}

function LegendItem({ color, label, value, dashed }) {
  return (
    <span className="legend-item">
      <svg width="18" height="8" aria-hidden="true">
        <line x1="1" y1="4" x2="17" y2="4" stroke={color} strokeWidth="2" strokeLinecap="round"
          strokeDasharray={dashed ? '4 3' : undefined} />
      </svg>
      <span className="legend-label">{label}</span>
      {value != null && <span className="legend-value">{value}</span>}
    </span>
  )
}

function ChartTooltip({ active, payload, mode, chart, measureLabel }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  const lines = mode === 'return'
    ? [
        row.primary != null
          ? { color: COLOR.primary, label: measureLabel, value: ixPct(row.primary) }
          : row.model != null ? { color: COLOR.primary, dashed: true, label: `${measureLabel} (model)`, value: ixPct(row.model) } : null,
        row.secondary != null ? { color: COLOR.secondary, label: chart.secondary.label, value: ixPct(row.secondary) } : null,
        row.benchmark != null ? { color: COLOR.benchmark, label: chart.benchmark.label, value: ixPct(row.benchmark) } : null,
        row.primary != null && row.benchmark != null
          ? { label: 'Difference', value: `${row.primary >= row.benchmark ? '+' : '−'}${Math.abs(100 * (row.primary - row.benchmark)).toFixed(1)} pts` } : null,
      ]
    : [
        { color: COLOR.primary, label: chart.value.valueLabel, value: gbp(row.value, 0) },
        row.shadow != null ? { color: COLOR.benchmark, label: chart.value.shadow.label, value: gbp(row.shadow, 0) } : null,
        row.invested != null ? { color: COLOR.invested, dashed: true, label: chart.value.investedLabel, value: gbp(row.invested, 0) } : null,
        row.invested != null ? { label: 'Gain', value: gbp(row.value - row.invested, 0) } : null,
      ]
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-date">{fmtDate(row.date)}</p>
      {lines.filter(Boolean).map(l => (
        <p key={l.label} className="chart-tooltip-row">
          <span className="chart-tooltip-label">
            {l.color && (
              <svg width="12" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="11" y2="4" stroke={l.color} strokeWidth="2" strokeDasharray={l.dashed ? '3 2' : undefined} />
              </svg>
            )}
            {l.label}
          </span>
          <span>{l.value}</span>
        </p>
      ))}
    </div>
  )
}
