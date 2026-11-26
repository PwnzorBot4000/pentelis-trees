import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../admin.js';
import { isoDate } from '../text.js';
import type { MonitorConfig } from './config.js';
import { checkDiavgeia, monthChunks, type CheckResult, type DateRange } from './diavgeia.js';

const DAY = 86_400_000;
/** Κατάσταση παρακολούθησης· γράφεται από τις functions, διαβάζεται στις Ρυθμίσεις. */
const stateRef = () => db.collection('config').doc('monitorState');

/**
 * Καθημερινός έλεγχος: αναρτήσεις από τον τελευταίο επιτυχημένο έλεγχο (με επικάλυψη 2 ημερών)
 * έως σήμερα. Το σημάδι προχωρά μόνο αν πέτυχαν όλες οι αναζητήσεις, ώστε να μη χαθεί τίποτα.
 */
export async function checkDiavgeiaSinceLastRun(cfg: MonitorConfig['diavgeia'], now = new Date()): Promise<CheckResult & { from: string | null }> {
  if (!cfg.enabled) return { scanned: 0, created: 0, errors: 0, from: null };
  const until = (await stateRef().get()).get('diavgeiaCheckedUntil') as string | undefined;
  const from = until ? new Date(Date.parse(until) - 2 * DAY) : new Date(now.getTime() - cfg.lookbackDays * DAY);
  const to = new Date(now.getTime() + DAY); // το to_date δεν περιλαμβάνει την ίδια την ημέρα
  const result = await checkDiavgeia(cfg, { from, to });
  if (!result.errors) await stateRef().set({ diavgeiaCheckedUntil: isoDate(now) }, { merge: true });
  return { ...result, from: isoDate(from) };
}

/**
 * Αναζήτηση προς τα πίσω, ανά μήνα ανάρτησης, χωρίς αυτόματη ανάλυση AI στις νέες εργασίες.
 * Η πρόοδος γράφεται στο config/monitorState.backfill.
 */
export async function backfillDiavgeia(cfg: MonitorConfig['diavgeia'], range: DateRange): Promise<CheckResult & { months: number }> {
  const chunks = monthChunks(range);
  const total: CheckResult = { scanned: 0, created: 0, errors: 0 };
  const progress = (extra: object) =>
    stateRef().set({ backfill: { from: isoDate(range.from), to: isoDate(range.to), months: chunks.length, ...total, ...extra } }, { merge: true });

  await progress({ done: 0, running: true, startedAt: FieldValue.serverTimestamp(), finishedAt: null });
  for (const [i, chunk] of chunks.entries()) {
    const r = await checkDiavgeia(cfg, chunk, { skipAi: true });
    total.scanned += r.scanned;
    total.created += r.created;
    total.errors += r.errors;
    await progress({ done: i + 1, current: isoDate(chunk.from).slice(0, 7), running: i + 1 < chunks.length });
  }
  await progress({ done: chunks.length, running: false, finishedAt: FieldValue.serverTimestamp() });
  return { ...total, months: chunks.length };
}
