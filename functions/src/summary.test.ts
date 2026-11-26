import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AreaEvent } from './types.js';

// Το summary.ts φορτώνει το firebase-admin· εδώ ελέγχουμε μόνο την καθαρή συνάρτηση.
process.env.GCLOUD_PROJECT ??= 'demo-test';
const { summarize } = await import('./summary.js');

const now = new Date('2026-11-25T12:00:00Z');

test('φύτευση υπερισχύει της δέσμευσης', () => {
  const events: AreaEvent[] = [
    { type: 'commitment', date: '2025-01-01', endDate: '2027-01-01', organization: 'Β' },
    { type: 'planting', date: '2025-02-01', organization: 'Α', count: 100 },
    { type: 'seeding', date: '2025-03-01', organization: 'Α', count: 50 },
  ];
  const s = summarize(events, now);
  assert.equal(s.status, 'planted');
  assert.deepEqual(s.organizations, ['Α', 'Β']);
  assert.equal(s.plantCount, 150);
  assert.equal(s.lastPlantingDate, '2025-03-01');
});

test('ληγμένη δέσμευση δεν μετράει', () => {
  const s = summarize([{ type: 'commitment', date: '2024-01-01', endDate: '2025-01-01', organization: 'Γ' }], now);
  assert.equal(s.status, 'unassigned');
  assert.deepEqual(s.organizations, []);
});

test('ενεργή δέσμευση με ημερομηνία λήξης', () => {
  const s = summarize([{ type: 'commitment', date: '2026-01-01', endDate: '2027-03-01', organization: 'Δ' }], now);
  assert.equal(s.status, 'committed');
  assert.equal(s.commitmentUntil, '2027-03-01');
});

test('τελευταία επιβεβαίωση', () => {
  const s = summarize([
    { type: 'planting', date: '2025-01-10' },
    { type: 'verification', date: '2025-06-01', method: 'eyewitness', outcome: 'confirmed' },
    { type: 'verification', date: '2026-06-01', method: 'drone', outcome: 'partial' },
  ], now);
  assert.deepEqual(s.lastVerification, { date: '2026-06-01', method: 'drone', outcome: 'partial' });
});

test('κήρυξη αναδασωτέας δεν αλλάζει την κατάσταση αλλά καταγράφεται', () => {
  const s = summarize([{ type: 'declaration', date: '2026-10-26' }], now);
  assert.equal(s.status, 'unassigned');
  assert.equal(s.declaredDate, '2026-10-26');
});
