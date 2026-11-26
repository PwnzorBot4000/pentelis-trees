import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { bucket, db } from './admin.js';
import { fetchEffisBurntAreas, PENTELI_BBOX, type BBox, type BurntFeature } from './effis.js';

export function requireAdmin(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Απαιτείται σύνδεση');
  if (req.auth.token.admin !== true) throw new HttpsError('permission-denied', 'Μόνο για διαχειριστές');
  return req.auth.uid;
}

/** Αποθηκεύει GeoJSON επίπεδο στο Storage και καταχωρεί τα μεταδεδομένα του στο layers/. */
export async function saveLayer(
  meta: { name: string; kind: 'fire' | 'reference'; year: number | null; source: string; sourceUrl?: string | null },
  features: BurntFeature[],
  createdBy: string | null,
): Promise<string> {
  const id = randomUUID();
  const storagePath = `public/layers/${id}.geojson`;
  await bucket().file(storagePath).save(JSON.stringify({ type: 'FeatureCollection', features }), {
    contentType: 'application/geo+json',
    metadata: { cacheControl: 'public, max-age=3600' },
  });
  const areaHa = features.reduce((s, f) => s + (f.properties.areaHa || 0), 0);
  await db.collection('layers').doc(id).set({
    ...meta,
    sourceUrl: meta.sourceUrl ?? null,
    storagePath,
    featureCount: features.length,
    areaHa: areaHa || null,
    visibleByDefault: true,
    createdBy,
    createdAt: FieldValue.serverTimestamp(),
  });
  return id;
}

/**
 * Προεπισκόπηση (dryRun) ή εισαγωγή περιμέτρων πυρκαγιάς από το EFFIS.
 * Στην προεπισκόπηση επιστρέφονται μόνο τα χαρακτηριστικά, για να διαλέξει ο διαχειριστής.
 */
export const importEffisLayer = onCall({ timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  const uid = requireAdmin(req);
  const { year, bbox, minAreaHa, fireIds, dryRun, name } = (req.data ?? {}) as {
    year: number; bbox?: BBox; minAreaHa?: number; fireIds?: string[]; dryRun?: boolean; name?: string;
  };
  let features: BurntFeature[];
  try {
    features = await fetchEffisBurntAreas(Number(year), bbox ?? PENTELI_BBOX, minAreaHa ?? 10);
  } catch (err) {
    throw new HttpsError('unavailable', `EFFIS: ${(err as Error).message}`);
  }
  if (dryRun) return { features: features.map((f) => f.properties) };

  const chosen = fireIds?.length ? features.filter((f) => fireIds.includes(f.properties.effisId)) : features;
  if (!chosen.length) throw new HttpsError('not-found', 'Δεν βρέθηκαν πυρκαγιές με αυτά τα κριτήρια');
  const layerId = await saveLayer(
    {
      name: name?.trim() || `Πυρκαγιά ${year} (EFFIS)`,
      kind: 'fire',
      year: Number(year),
      source: 'EFFIS – Copernicus',
      sourceUrl: 'https://forest-fire.emergency.copernicus.eu/',
    },
    chosen,
    uid,
  );
  return { layerId, featureCount: chosen.length };
});
