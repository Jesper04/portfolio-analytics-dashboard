'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_PATH = path.resolve(__dirname, '..', '..', 'data', 'transactions.csv');
const ACTIONS = new Set(['buy', 'sell', 'dividend', 'deposit', 'withdrawal', 'fee', 'interest', 'split']);
const COLUMNS = ['date', 'ticker', 'action', 'quantity', 'price', 'currency', 'fees'];

class DataError extends Error {
  constructor(message) { super(message); this.status = 422; }
}

const num = s => (s === undefined || s.trim() === '' ? null : Number(s));

// Parse transactions.csv (simple CSV: no quoted fields are produced by the converter).
function parseTransactions(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const header = lines.shift()?.split(',').map(h => h.trim());
  if (!header || COLUMNS.some((c, i) => header[i] !== c)) {
    throw new DataError(`transactions.csv must start with the header: ${COLUMNS.join(',')}`);
  }
  return lines.map((line, i) => {
    const [date, ticker, action, quantity, price, currency, fees] = line.split(',');
    const tx = {
      date: date.trim(),
      ticker: ticker.trim(),
      action: action.trim(),
      quantity: num(quantity),
      price: num(price),
      currency: currency.trim() || 'GBP',
      fees: num(fees) ?? 0,
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) throw new DataError(`Row ${i + 2}: bad date "${date}"`);
    if (!ACTIONS.has(tx.action)) throw new DataError(`Row ${i + 2}: unknown action "${action}"`);
    if (tx.currency !== 'GBP') throw new DataError(`Row ${i + 2}: only GBP prices are supported`);
    return tx;
  }).sort((a, b) => a.date.localeCompare(b.date));
}

function loadTransactions(file = process.env.TRANSACTIONS_CSV || DEFAULT_PATH) {
  if (!fs.existsSync(file)) {
    throw new DataError(`No data file at ${file}. Run "npm run csv" to create it.`);
  }
  return parseTransactions(fs.readFileSync(file, 'utf8'));
}

module.exports = { parseTransactions, loadTransactions, DataError };
