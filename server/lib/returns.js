'use strict';

const DAY_MS = 86400000;

function yearsBetween(fromIso, toIso) {
  return (Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS / 365.25;
}

// (1 + cumulative) ^ (1 / years) - 1. Periods under a year are not annualised.
function annualise(cumulative, years) {
  if (cumulative == null || !(years >= 1)) return null;
  return Math.pow(1 + cumulative, 1 / years) - 1;
}

// Money-weighted return: the annual rate r where
//   sum( amount_i / (1 + r) ^ (days_i / 365) ) = 0
// Investor view: money paid in is negative, money taken out and the final value positive.
// Solved by bisection, which always converges when the flows change sign once.
function xirr(flows) {
  if (flows.length < 2) return null;
  const t0 = Date.parse(flows[0].date);
  const terms = flows.map(f => ({ a: f.amount, t: (Date.parse(f.date) - t0) / DAY_MS / 365 }));
  const npv = r => terms.reduce((s, { a, t }) => s + a / Math.pow(1 + r, t), 0);

  let lo = -0.99, hi = 10;
  let fLo = npv(lo), fHi = npv(hi);
  if (fLo * fHi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-9 || hi - lo < 1e-10) return mid;
    if (fLo * fMid < 0) { hi = mid; fHi = fMid; } else { lo = mid; fLo = fMid; }
  }
  return (lo + hi) / 2;
}

module.exports = { xirr, annualise, yearsBetween };
