import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from './admin.js';
import { isoDate } from './text.js';
import type { AreaEvent, AreaSummary } from './types.js';

/** Υπολογίζει την κατάσταση μιας έκτασης από το ιστορικό της. */
export function summarize(events: AreaEvent[], now = new Date()): AreaSummary {
  const today = isoDate(now);
  const byDateDesc = (a: AreaEvent, b: AreaEvent) => b.date.localeCompare(a.date);

  const plantings = events.filter((e) => e.type === 'planting' || e.type === 'seeding').sort(byDateDesc);
  const commitments = events
    .filter((e) => e.type === 'commitment' && (!e.endDate || e.endDate >= today))
    .sort(byDateDesc);
  const verifications = events.filter((e) => e.type === 'verification').sort(byDateDesc);
  const declarations = events.filter((e) => e.type === 'declaration').sort(byDateDesc);

  const organizations = [...new Set(
    [...plantings, ...commitments].map((e) => e.organization?.trim()).filter((o): o is string => !!o),
  )].sort((a, b) => a.localeCompare(b, 'el'));

  const commitmentEnds = commitments.map((e) => e.endDate).filter((d): d is string => !!d).sort();
  const openEnded = commitments.some((e) => !e.endDate);
  const lastV = verifications[0];

  return {
    status: plantings.length ? 'planted' : commitments.length ? 'committed' : 'unassigned',
    organizations,
    plantCount: plantings.reduce((sum, e) => sum + (typeof e.count === 'number' ? e.count : 0), 0),
    lastPlantingDate: plantings[0]?.date ?? null,
    commitmentUntil: commitments.length && !openEnded ? commitmentEnds[commitmentEnds.length - 1] : null,
    declaredDate: declarations[0]?.date ?? null,
    lastVerification: lastV
      ? { date: lastV.date, method: lastV.method ?? null, outcome: lastV.outcome ?? null }
      : null,
    eventCount: events.length,
  };
}

export async function refreshAreaSummary(areaId: string): Promise<void> {
  const areaRef = db.collection('areas').doc(areaId);
  const [area, events] = await Promise.all([areaRef.get(), areaRef.collection('events').get()]);
  if (!area.exists) return; // η έκταση διαγράφηκε
  const summary = summarize(events.docs.map((d) => d.data() as AreaEvent));
  await areaRef.set({ summary, summaryUpdatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

export const onAreaEventWritten = onDocumentWritten('areas/{areaId}/events/{eventId}', async (event) => {
  await refreshAreaSummary(event.params.areaId);
});
