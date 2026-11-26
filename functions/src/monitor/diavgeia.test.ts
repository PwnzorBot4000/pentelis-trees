import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.GCLOUD_PROJECT ??= 'demo-test';
const { dateParams, monthChunks } = await import('./diavgeia.js');

test('ημερομηνίες αναζήτησης: ανάρτηση στο διάστημα, έκδοση έως 179 ημέρες πριν', () => {
  assert.deepEqual(dateParams({ from: new Date('2025-01-01'), to: new Date('2025-02-01') }), {
    from_date: '2025-01-01', to_date: '2025-02-01', from_issue_date: '2024-08-06', to_issue_date: '2025-02-01',
  });
});

test('χωρισμός σε μήνες', () => {
  const chunks = monthChunks({ from: new Date('2024-08-11'), to: new Date('2024-10-05') });
  assert.deepEqual(chunks.map((c) => [c.from.toISOString().slice(0, 10), c.to.toISOString().slice(0, 10)]), [
    ['2024-08-11', '2024-09-01'], ['2024-09-01', '2024-10-01'], ['2024-10-01', '2024-10-05'],
  ]);
});
