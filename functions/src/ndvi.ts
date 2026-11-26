/**
 * Δείκτης βλάστησης (NDVI) ανά έκταση, από Sentinel-2 μέσω Google Earth Engine.
 *
 * Το τρέχον παράθυρο (τελευταίες 60 ημέρες) συγκρίνεται με το ίδιο ημερολογιακό παράθυρο των ετών πριν
 * την πυρκαγιά (βλ. ndvi-series.ts), ώστε να μη μπερδεύεται η εποχικότητα με ανάκαμψη ή υποβάθμιση.
 *
 * Προϋποθέσεις (βλ. docs/SETUP.md): εγγραφή του project στο Earth Engine για μη εμπορική χρήση,
 * ενεργοποίηση του Earth Engine API και ρόλοι στον service account. Ενεργοποιείται με NDVI_ENABLED=true.
 * Τοπικά: CLOUD_PROJECT στο functions/.env.local.
 *
 * Ο NDVI ΔΕΝ βλέπει φυντάνια· δείχνει αν η έκταση συνολικά πρασινίζει. Είναι συμπληρωματικό σήμα.
 */
// @ts-expect-error: το πακέτο δεν έχει τύπους
import ee from '@google/earthengine';
import { GoogleAuth } from 'google-auth-library';
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { db } from './admin.js';
import { seasonalWindows, summarizeSeries, type Window } from './ndvi-series.js';
import { region } from './region.js';

let initialized: Promise<void> | null = null;

function initEarthEngine(): Promise<void> {
  initialized ??= (async () => {
    const auth = new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/earthengine', 'https://www.googleapis.com/auth/cloud-platform'],
    });
    const client = await auth.getClient();
    const { token } = await client.getAccessToken();
    const project = process.env.CLOUD_PROJECT || process.env.VERTEX_PROJECT || (await auth.getProjectId());
    ee.data.setAuthToken('', 'Bearer', token, 3600, [], undefined, false);
    await new Promise<void>((resolve, reject) =>
      ee.initialize(null, null, () => resolve(), (e: unknown) => reject(new Error(String(e))), null, project),
    );
  })().catch((err) => {
    initialized = null;
    throw err;
  });
  return initialized;
}

// Μάσκα Scene Classification: εξαιρούνται no-data, κορεσμένα, σκιές νεφών, νέφη, cirrus, χιόνι
const EXCLUDED_SCL = [0, 1, 3, 8, 9, 10, 11];

/** Μέσος NDVI της έκτασης (διάμεσος των εικόνων του παραθύρου) — ως αντικείμενο EE, χωρίς εκτέλεση. */
function meanNdvi(geom: unknown, [start, end]: Window): unknown {
  const ndvi = ee
    .ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
    .filterBounds(geom)
    .filterDate(start, end)
    .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 40))
    .map((img: unknown) => {
      const image = ee.Image(img);
      const scl = image.select('SCL');
      const mask = EXCLUDED_SCL.reduce((m: any, v) => m.and(scl.neq(v)), ee.Image(1));
      return image.updateMask(mask).normalizedDifference(['B8', 'B4']).rename('NDVI');
    })
    .median();
  return ee.Dictionary(ndvi.reduceRegion({ reducer: ee.Reducer.mean(), geometry: geom, scale: 10, maxPixels: 1e8 })).get('NDVI', null);
}

/** Υπολογίζει και αποθηκεύει τον NDVI μιας έκτασης (όλα τα έτη σε μία κλήση στο Earth Engine). */
export async function computeAreaNdvi(areaId: string, now = new Date()): Promise<boolean> {
  const ref = db.collection('areas').doc(areaId);
  const geometry = JSON.parse(((await ref.get()).get('geometry') as string | undefined) ?? 'null');
  if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return false;
  await initEarthEngine();

  const { current, years } = seasonalWindows(now, region.fire.date);
  const geom = ee.Geometry(geometry);
  const values: (number | null)[] = await new Promise((resolve, reject) =>
    ee.List(years.map((y) => meanNdvi(geom, y.window))).evaluate((v: unknown[], err?: string) =>
      err ? reject(new Error(err)) : resolve(v.map((x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : null))),
    ),
  );
  const summary = summarizeSeries(years.map((y, i) => ({ year: y.year, value: values[i] })), current, region.fire.date);
  // update (όχι set/merge): αντικαθιστά όλο το πεδίο, ώστε να μη μένουν παλιά υποπεδία
  await ref.update({ ndvi: { ...summary, computedAt: FieldValue.serverTimestamp() } });
  await ref.collection('ndvi').doc(current[1].slice(0, 7)).set({ value: summary.current, window: current });
  return true;
}

/** Μηνιαίος υπολογισμός για όλες τις εκτάσεις με ακριβή όρια. */
export async function updateNdvi(now = new Date()): Promise<number> {
  const areas = await db.collection('areas').where('precision', '==', 'exact').get();
  let updated = 0;
  for (const doc of areas.docs) {
    try {
      if (await computeAreaNdvi(doc.id, now)) updated++;
    } catch (err) {
      logger.warn('NDVI απέτυχε', { areaId: doc.id, err: String(err) });
    }
  }
  return updated;
}
