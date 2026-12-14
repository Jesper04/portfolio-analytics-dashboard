const MINUS = '−'

function num(n, dp) {
  return Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp })
}

export function gbp(n, dp = 2) {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${n < 0 ? MINUS : ''}£${num(n, dp)}`
}

export function gbpSigned(n, dp = 0) {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${n < 0 ? MINUS : '+'}£${num(n, dp)}`
}

// n is a fraction: 0.0135 -> "+1.35%"
export function pct(n, dp = 2, { signed = true } = {}) {
  if (n == null || !Number.isFinite(n)) return '—'
  const sign = n < 0 ? MINUS : signed && n > 0 ? '+' : ''
  return `${sign}${num(n * 100, dp)}%`
}

export function number(n, dp = 0) {
  if (n == null || !Number.isFinite(n)) return '—'
  const isInt = Math.abs(n - Math.round(n)) < 1e-9
  return `${n < 0 ? MINUS : ''}${num(n, isInt ? 0 : dp)}`
}

export function date(iso, style = 'long') {
  if (!iso) return '—'
  const d = new Date(`${iso}T00:00:00Z`)
  const opts = style === 'short'
    ? { day: 'numeric', month: 'short' }
    : style === 'month'
      ? { month: 'short', year: 'numeric' }
      : { day: 'numeric', month: 'short', year: 'numeric' }
  return d.toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' })
}

// Format a value by a type tag coming from the server.
export function byFormat(v, fmt) {
  if (fmt === 'date') return date(v)
  if (typeof v === 'string') return v
  switch (fmt) {
    case 'gbp':       return gbp(v)
    case 'gbp0':      return gbp(v, 0)
    case 'gbpSigned': return gbpSigned(v)
    case 'pct':       return pct(v, 2)
    case 'pct1':      return pct(v, 1)
    case 'date':      return date(v)
    default:          return v == null ? '—' : String(v)
  }
}

export function tone(v) {
  if (typeof v !== 'number' || v === 0) return ''
  return v > 0 ? 'positive' : 'negative'
}
