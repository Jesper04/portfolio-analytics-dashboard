'use strict';

const { toNumber, toIsoDate, readTable, findCell } = require('../lib/parse');

describe('toNumber', () => {
  test.each([
    [5412.32, 5412.32],
    ['£5,412.32', 5412.32],
    ['(£693.68)', -693.68],
    ['(1.35%)', -0.0135],
    ['13.56%', 0.1356],
    ['-2,047.70', -2047.7],
    ['+£1,623', 1623],
    ['32.', 32],
    ['-', null],
    ['n/a', null],
    ['', null],
    ['Under 1 year', null],
  ])('%p -> %p', (input, expected) => {
    const n = toNumber(input);
    if (expected === null) expect(n).toBeNull();
    else expect(n).toBeCloseTo(expected, 6);
  });
});

describe('toIsoDate', () => {
  test('sheets serial number', () => expect(toIsoDate(46359)).toBe('2026-12-03'));
  test('dd/mm/yyyy text', () => expect(toIsoDate('14/03/2021')).toBe('2021-03-14'));
  test('dd Mon yyyy text', () => expect(toIsoDate('03 Dec 2026')).toBe('2026-12-03'));
  test('non-date text', () => expect(toIsoDate('Live (copy as values)')).toBeNull());
});

describe('readTable / findCell', () => {
  const grid = [
    ['', 'x', 'Security', 'Ticker'],
    ['', '', 'Pool', 'NASDAQ:POOL'],
    ['', '', 'SPGI', 'NYSE:SPGI'],
    ['', '', '', ''],
    ['', '', 'ignored', 'after blank'],
  ];
  test('reads from a column offset and stops at the first blank', () => {
    const at = findCell(grid, 'Security');
    expect(at).toEqual({ row: 0, col: 2 });
    expect(readTable(grid, at.row, { col: at.col })).toEqual([
      { Security: 'Pool', Ticker: 'NASDAQ:POOL' },
      { Security: 'SPGI', Ticker: 'NYSE:SPGI' },
    ]);
  });
});
