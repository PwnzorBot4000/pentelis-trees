import './options.js';
import { defineBoolean } from 'firebase-functions/params';
import { onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { requireAdmin } from './layers.js';
import { loadConfig } from './monitor/config.js';
import { checkDiavgeia } from './monitor/diavgeia.js';
import { checkFeeds } from './monitor/feeds.js';
import { createRecurringTasks } from './recurring.js';

const NDVI_ENABLED = defineBoolean('NDVI_ENABLED', { default: false });

export { onAreaEventWritten } from './summary.js';
export { onSubmissionApproved } from './submissions.js';
export { importEffisLayer } from './layers.js';
export { setAdminRole, listAdmins } from './roles.js';

async function runMonitors() {
  const cfg = await loadConfig();
  const [diavgeia, feeds] = await Promise.all([checkDiavgeia(cfg.diavgeia), checkFeeds(cfg.feeds)]);
  const recurring = await createRecurringTasks(cfg.staleVerificationMonths);
  return { diavgeia, feeds, recurring };
}

/** Καθημερινός έλεγχος πηγών, 07:00 ώρα Ελλάδας. */
export const dailyMonitor = onSchedule({ schedule: '0 7 * * *', timeZone: 'Europe/Athens', timeoutSeconds: 300 }, async () => {
  logger.info('Αποτελέσματα ελέγχου', await runMonitors());
});

/** Κουμπί «Έλεγχος τώρα» στη Λίστα δράσεων. */
export const runMonitorsNow = onCall({ timeoutSeconds: 300 }, async (req) => {
  requireAdmin(req);
  return runMonitors();
});

/** Οι τρέχουσες ρυθμίσεις παρακολούθησης (αποθηκευμένες + προεπιλογές), για τη σελίδα Ρυθμίσεων. */
export const getMonitorConfig = onCall(async (req) => {
  requireAdmin(req);
  return loadConfig();
});

/** Νέα εργασία από Διαύγεια/ειδήσεις → ανάλυση του εγγράφου με Gemini, αν είναι ενεργή. */
export const onTaskCreated = onDocumentCreated({ document: 'tasks/{taskId}', timeoutSeconds: 300, memory: '512MiB' }, async (event) => {
  const source = event.data?.get('source');
  if (source !== 'diavgeia' && source !== 'feed') return;
  const cfg = await loadConfig();
  if (!cfg.ai.enabled) return;
  const { analyzeTask } = await import('./ai/analyze.js');
  await analyzeTask(event.params.taskId, cfg.ai);
});

/** Κουμπί «Ανάλυση με AI» σε μια εργασία (λειτουργεί και όταν η αυτόματη ανάλυση είναι ανενεργή). */
export const analyzeTaskNow = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  requireAdmin(req);
  const { taskId } = (req.data ?? {}) as { taskId?: string };
  if (!taskId) throw new HttpsError('invalid-argument', 'Λείπει το taskId');
  const cfg = await loadConfig();
  const { analyzeTask } = await import('./ai/analyze.js');
  await analyzeTask(taskId, cfg.ai, true);
  return { ok: true };
});

/** Μηνιαίος υπολογισμός NDVI, 2η του μήνα. */
export const monthlyNdvi = onSchedule(
  { schedule: '0 5 2 * *', timeZone: 'Europe/Athens', timeoutSeconds: 540, memory: '1GiB' },
  async () => {
    if (!NDVI_ENABLED.value()) {
      logger.info('NDVI απενεργοποιημένο (NDVI_ENABLED=false)');
      return;
    }
    const { updateNdvi } = await import('./ndvi.js');
    logger.info('NDVI ενημερώθηκε', { areas: await updateNdvi() });
  },
);
