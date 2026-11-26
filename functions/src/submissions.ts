import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { bucket, db } from './admin.js';
import type { AreaEvent, Photo, VerificationMethod, VerificationOutcome } from './types.js';

interface Submission {
  kind: 'verification' | 'planting' | 'other';
  areaId: string | null;
  observedDate: string;
  outcome?: VerificationOutcome | null;
  method?: VerificationMethod | null;
  organization?: string | null;
  count?: number | null;
  description: string;
  photoPaths: string[];
  photoLocations?: ({ lat: number; lng: number } | null)[];
  submittedBy: string;
  submitterName?: string | null;
  status: 'pending' | 'approved' | 'rejected';
}

/**
 * Όταν ένας διαχειριστής εγκρίνει μια αναφορά αυτόπτη (status → approved, με areaId),
 * οι φωτογραφίες αντιγράφονται στον δημόσιο χώρο και δημιουργείται γεγονός στην έκταση.
 */
export const onSubmissionApproved = onDocumentUpdated('submissions/{submissionId}', async (event) => {
  const before = event.data?.before.data() as Submission | undefined;
  const after = event.data?.after.data() as Submission | undefined;
  if (!before || !after || before.status === 'approved' || after.status !== 'approved') return;
  const { submissionId } = event.params;
  if (!after.areaId) {
    logger.error('Εγκρίθηκε υποβολή χωρίς έκταση', { submissionId });
    return;
  }

  const photos: Photo[] = [];
  for (const [i, path] of after.photoPaths.entries()) {
    const dest = `public/photos/${submissionId}/${path.split('/').pop()}`;
    try {
      await bucket().file(path).copy(bucket().file(dest));
      const loc = after.photoLocations?.[i];
      photos.push(loc ? { path: dest, lat: loc.lat, lng: loc.lng } : { path: dest });
    } catch (err) {
      logger.warn('Αποτυχία αντιγραφής φωτογραφίας', { path, err: String(err) });
    }
  }

  const by = after.submitterName ? `Αναφορά από ${after.submitterName}` : 'Αναφορά αυτόπτη';
  const ev: AreaEvent =
    after.kind === 'planting'
      ? {
          type: 'planting', date: after.observedDate, organization: after.organization ?? null,
          count: after.count ?? null, description: `${by}: ${after.description}`,
        }
      : after.kind === 'verification'
        ? {
            type: 'verification', date: after.observedDate, method: after.method ?? 'eyewitness',
            outcome: after.outcome ?? null, description: `${by}: ${after.description}`,
          }
        : { type: 'note', date: after.observedDate, description: `${by}: ${after.description}` };

  await db.collection('areas').doc(after.areaId).collection('events').doc(`sub-${submissionId}`).set({
    ...ev,
    photos,
    submissionId,
    createdBy: after.submittedBy,
    createdAt: FieldValue.serverTimestamp(),
  });
  await event.data!.after.ref.update({ eventId: `sub-${submissionId}` });
});
