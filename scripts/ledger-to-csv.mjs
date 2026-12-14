// Converts data/ledger-raw.txt (extract of the "Account Transactions" Ledger tab) into
// data/transactions.csv using the agreed column mapping, then prints a check summary.
//
//   date      <- Trade date (YYYY-MM-DD)
//   ticker    <- Security, mapped to a Yahoo symbol; dividends use the company in Description
//   action    <- Type: Deposit/Withdrawal/Buy/Sell/Dividends/Fee/Interest/Split (Internal dropped)
//   quantity  <- Quantity (trades and splits only)
//   price     <- Unit cost (GBP pence) / 100 = £ per share; for cash rows, the £ amount (positive)
//   currency  <- GBP
//   fees      <- |Value| - quantity * price  (HL folds dealing charges into Value)
//
// Usage: node scripts/ledger-to-csv.mjs   (or: npm run csv)

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW = path.join(root, 'data', 'ledger-raw.txt')
const OUT = path.join(root, 'data', 'transactions.csv')

// Ledger "Security" name -> ticker (Yahoo Finance symbol). TR27 is the UK gilt (no free quote).
export const TICKERS = {
  'Nestle': 'NESN.SW',
  'Allianz SE': 'ALV.DE',
  'JPMorgan Emerging Europe': 'JEMA.L',
  'Lion Finance Group': 'BGEO.L',
  'Pershing Square Holdings': 'PSH.L',
  'Berkshire Hathaway': 'BRK-B',
  'Hershey': 'HSY',
  'CLIQ Digital': 'CLIQ.DE',
  'Universal Music Group': 'UMG.AS',
  'Nike Inc': 'NKE',
  'Starbucks': 'SBUX',
  'Canadian Pacific Kansas City': 'CP.TO',
  "Moody's Corp": 'MCO',
  'S&P Global Inc': 'SPGI',
  'Vanguard Funds Plc S&P 500': 'VUAG.L',
  'Occidental Petroleum': 'OXY',
  'Marubeni Corp ADR': 'MARUY',
  'Neogen Corp': 'NEOG',
  'JELD-WEN': 'JELD',
  'Weatherford International': 'WFRD',
  'Centene Corp': 'CNC',
  'Elevance Health': 'ELV',
  'Under Armour': 'UA',
  'Mercer International': 'MERC',
  'Fidelity National Info': 'FIS',
  'Pool Corp': 'POOL',
  'Howard Hughes': 'HHH',
  'Cellnex Telecom': 'CLNX.MC',
  'Constellation Software': 'CSU.TO',
  'Topicus.com': 'TOI.V',
  'Kaspi KZ AO ADS': 'KSPI',
  'Lumine Group': 'LMN.V',
  'Treasury 4.25% 07/12/2027': 'TR27',
}

// Dividend rows have no Security; match the company named in the Description.
const DIVIDEND_KEYWORDS = [
  ['Nestle', 'NESN.SW'], ['Allianz', 'ALV.DE'], ['Pershing Square', 'PSH.L'], ['Hershey', 'HSY'],
  ['Starbucks', 'SBUX'], ['Universal Music', 'UMG.AS'], ['Nike', 'NKE'], ['S&P Global', 'SPGI'],
  ['Canadian Pacific', 'CP.TO'], ["Moody's", 'MCO'], ['Occidental', 'OXY'], ['Marubeni', 'MARUY'],
  ['Elevance', 'ELV'], ['Fidelity National', 'FIS'], ['Pool Corp', 'POOL'], ['Weatherford', 'WFRD'],
  ['Cellnex', 'CLNX.MC'], ['Constellation', 'CSU.TO'],
]

const ACTIONS = {
  Deposit: 'deposit', Withdrawal: 'withdrawal', Buy: 'buy', Sell: 'sell',
  Dividends: 'dividend', Fee: 'fee', Interest: 'interest', Split: 'split',
}

const num = s => (s === undefined || s === '' || s === 'n/a' ? null : Number(s))
const round = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp
const fmt = (n, dp) => (n == null ? '' : String(round(n, dp)))

function isoDate(dmy) {
  const [d, m, y] = dmy.split('/')
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

export function convert(rawText) {
  const rows = []
  const skipped = { internal: [], unmapped: [] }
  const lines = rawText.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'))

  for (const line of lines) {
    const [date, type, security, unit, qty, value, company] = line.split('|')
    const v = num(value)
    if (type === 'Internal') { skipped.internal.push(v); continue }
    const action = ACTIONS[type]
    if (!action) { skipped.unmapped.push(line); continue }

    const row = { date: isoDate(date), ticker: '', action, quantity: null, price: null, currency: 'GBP', fees: null }

    if (action === 'buy' || action === 'sell' || action === 'split') {
      row.ticker = TICKERS[security]
      if (!row.ticker) { skipped.unmapped.push(line); continue }
      row.quantity = num(qty)
      if (action !== 'split') {
        row.price = num(unit) / 100
        const gross = row.quantity * row.price
        row.fees = action === 'buy' ? Math.abs(v) - gross : gross - v
      }
    } else {
      if (action === 'dividend') {
        row.ticker = DIVIDEND_KEYWORDS.find(([k]) => (company || '').includes(k))?.[1] ?? ''
      }
      row.price = Math.abs(v)
    }
    rows.push(row)
  }

  rows.sort((a, b) => a.date.localeCompare(b.date)) // stable: keeps ledger order within a day
  return { rows, skipped }
}

export function toCsv(rows) {
  const header = 'date,ticker,action,quantity,price,currency,fees'
  const body = rows.map(r =>
    [r.date, r.ticker, r.action, fmt(r.quantity, 6), fmt(r.price, 6), r.currency, fmt(r.fees, 4)].join(','))
  return [header, ...body].join('\n') + '\n'
}

// Quantity and average-cost pool (UK "Section 104" style, fees included) per ticker.
export function holdings(rows) {
  const pos = {}
  for (const r of rows) {
    if (!['buy', 'sell', 'split'].includes(r.action)) continue
    const p = (pos[r.ticker] ??= { quantity: 0, cost: 0 })
    if (r.action === 'buy') {
      p.quantity += r.quantity
      p.cost += r.quantity * r.price + r.fees
    } else if (r.action === 'sell') {
      p.cost -= p.quantity ? p.cost * (r.quantity / p.quantity) : 0
      p.quantity -= r.quantity
    } else {
      p.quantity += r.quantity // split: extra shares, same total cost
    }
    if (Math.abs(p.quantity) < 1e-9) { p.quantity = 0; p.cost = 0 }
  }
  return pos
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { rows, skipped } = convert(readFileSync(RAW, 'utf8'))
  writeFileSync(OUT, toCsv(rows))

  const counts = {}
  rows.forEach(r => { counts[r.action] = (counts[r.action] ?? 0) + 1 })
  const internalSum = skipped.internal.reduce((s, x) => s + x, 0)

  console.log(`Wrote ${rows.length} rows to data/transactions.csv`)
  console.table(counts)
  console.log(`Internal rows dropped: ${skipped.internal.length}, sum £${internalSum.toFixed(2)}`)
  if (skipped.unmapped.length) console.log('UNMAPPED rows:', skipped.unmapped)
  const noTicker = rows.filter(r => r.action === 'dividend' && !r.ticker)
  if (noTicker.length) console.log('Dividends without a ticker:', noTicker.map(r => `${r.date} £${r.price}`))
  const negFees = rows.filter(r => r.fees != null && r.fees < -0.005)
  if (negFees.length) console.log('Negative fees (check):', negFees)

  const open = Object.entries(holdings(rows)).filter(([, p]) => p.quantity)
  console.log('\nCurrent holdings')
  console.table(Object.fromEntries(open.map(([t, p]) => [t, { quantity: p.quantity, cost: round(p.cost, 2) }])))
}
