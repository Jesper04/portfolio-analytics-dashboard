'use strict';

// Helpers for turning spreadsheet-style values ("£1,234.50", "(1.35%)", "14/03/2021",
// "n/a", "-") into clean numbers and ISO dates.

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

// Spreadsheet serial dates count days from 30 Dec 1899.
const SHEETS_EPOCH_MS = Date.UTC(1899, 11, 30);

function isBlank(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (isBlank(v) || typeof v !== 'string') return null;
  let s = v.trim();
  if (s === '-' || s === '—' || s.toLowerCase() === 'n/a') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  const isPct = s.endsWith('%');
  s = s.replace(/[£$€%,\s]/g, '');
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1); }
  if (s.startsWith('+')) s = s.slice(1);
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
  let n = parseFloat(s);
  if (isPct) n /= 100;
  return negative ? -n : n;
}

function pad(n) { return String(n).padStart(2, '0'); }

function isoFromUtc(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function toIsoDate(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    return isoFromUtc(SHEETS_EPOCH_MS + Math.floor(v) * 86400000);
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/yyyy
  if (m) return isoFromUtc(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})/); // 03 Dec 2026
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) {
    return isoFromUtc(Date.UTC(+m[3], MONTHS[m[2].toLowerCase()], +m[1]));
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function text(v) {
  if (isBlank(v)) return '';
  return String(v).trim();
}

function norm(v) {
  return text(v).toLowerCase();
}

// Index of the first row whose cell in `col` matches `label` (case-insensitive).
function findRow(rows, label, { col = 0, from = 0 } = {}) {
  const want = label.toLowerCase();
  for (let i = from; i < rows.length; i++) {
    if (norm(rows[i]?.[col]) === want) return i;
  }
  return -1;
}

// The value next to a label in column `col` (e.g. "Dividends received" | 256.16).
function labelValue(rows, label, { col = 0, offset = 1, from = 0 } = {}) {
  const i = findRow(rows, label, { col, from });
  return i === -1 ? undefined : rows[i][col + offset];
}

// Read a table whose header row is at `headerIdx`, stopping at the first row whose
// first column (relative to `col`) is blank. Returns objects keyed by header text.
function readTable(rows, headerIdx, { col = 0, stopAt } = {}) {
  if (headerIdx < 0 || !rows[headerIdx]) return [];
  const header = rows[headerIdx].slice(col).map(text);
  const out = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const first = row[col];
    if (isBlank(first)) break;
    if (stopAt && stopAt.includes(norm(first))) break;
    const obj = {};
    header.forEach((h, j) => { if (h) obj[h] = row[col + j]; });
    out.push(obj);
  }
  return out;
}

// Find the cell (row, col) holding `label` anywhere in a grid.
function findCell(rows, label) {
  const want = label.toLowerCase();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (norm(row[c]) === want) return { row: r, col: c };
    }
  }
  return null;
}

module.exports = { toNumber, toIsoDate, text, isBlank, findRow, labelValue, readTable, findCell };
