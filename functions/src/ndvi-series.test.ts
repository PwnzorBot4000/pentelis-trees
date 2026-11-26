import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonalWindows, summarizeSeries } from './ndvi-series.js';

test('ίδια εποχή κάθε έτος, από 5 έτη πριν την πυρκαγιά', () => {
  const w = seasonalWindows(new Date('2026-11-26T05:00:00Z'), '2024-08-11');
  assert.deepEqual(w.current, ['2026-09-27', '2026-11-26']);
  assert.equal(w.years[0].year, 2019);
  assert.deepEqual(w.years[0].window, ['2019-09-27', '2019-11-26']);
  assert.deepEqual(w.years.at(-1), { year: 2026, window: ['2026-09-27', '2026-11-26'] });
});

test('παράθυρο που περνά την αλλαγή έτους', () => {
  const w = seasonalWindows(new Date('2027-01-20T00:00:00Z'), '2024-08-11');
  assert.deepEqual(w.current, ['2026-11-21', '2027-01-20']);
  assert.deepEqual(w.years.find((y) => y.year === 2020)?.window, ['2019-11-21', '2020-01-20']);
});

test('βάση = έτη πριν την πυρκαγιά (τιμές Αγίας Μαρίνας, φθινόπωρο)', () => {
  const values = [0.742, 0.696, 0.675, 0.726, 0.704, 0.59, 0.62, 0.675];
  const series = values.map((value, i) => ({ year: 2019 + i, value }));
  const s = summarizeSeries(series, ['2026-09-27', '2026-11-26'], '2024-08-11');
  assert.deepEqual(s.baseline, { mean: 0.709, min: 0.675, max: 0.742, years: [2019, 2020, 2021, 2022, 2023] });
  assert.equal(s.current, 0.675);
  assert.equal(s.difference, -0.034);
});

test('χωρίς τιμές πριν την πυρκαγιά', () => {
  const s = summarizeSeries([{ year: 2024, value: null }, { year: 2025, value: 0.5 }], ['2025-01-01', '2025-03-01'], '2024-08-11');
  assert.equal(s.baseline, null);
  assert.equal(s.difference, null);
});
