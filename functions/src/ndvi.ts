/**
 * Δείκτης βλάστησης (NDVI) ανά έκταση, από Sentinel-2 μέσω Google Earth Engine.
 *
 * Προϋποθέσεις (βλ. docs/SETUP.md): εγγραφή του project στο Earth Engine για μη εμπορική χρήση,
 * ενεργοποίηση του Earth Engine API και ρόλος «Earth Engine Resource Viewer» στον service account
 * των functions. Ενεργοποιείται με την παράμετρο NDVI_ENABLED=true.
 *
 * Ο NDVI ΔΕΝ βλέπει φυντάνια· δείχνει αν η έκταση συνολικά πρασινίζει σε σχέση με πριν και μετά
 * την πυρκαγιά. Είναι συμπληρωματικό σήμα, όχι επιβεβαίωση φύτευσης.
 */
// @ts-expect-error: το πακέτο δεν έχει τύπους
import ee from '@google/earthengine';
import { GoogleAuth } from 'google-auth-library';
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { db } from './admin.js';
import { region } from './region.js';
import { isoDate } from './text.js';

// Παράθυρα αναφοράς πριν και μετά την πυρκαγιά (region.json)
const PRE_FIRE = region.fire.ndviPreFire;
const POST_FIRE = region.fire.ndviPostFire;
const CURRENT_WINDOW_DAYS = 60;

async function initEarthEngine(): Promise<void> {
  const auth = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/earthengine', 'https://www.googleapis.com/auth/cloud-platform'],
  });
  const client = await auth.getClient();
  const { token } = await client.getAccessToken();
  const project = await auth.getProjectId();
  ee.data.setAuthToken('', 'Bearer', token, 3600, [], undefined, false);
  await new Promise<void>((resolve, reject) =>
    ee.initialize(null, null, () => resolve(), (e: unknown) => reject(new Error(String(e))), null, project),
  );
}

// Μάσκα Scene Classification: εξαιρούνται no-data, κορεσμένα, σκιές νεφών, νέφη, cirrus, χιόνι
const EXCLUDED_SCL = [0, 1, 3, 8, 9, 10, 11];

function meanNdvi(geometry: object, [start, end]: [string, string]): Promise<number | null> {
  const geom = ee.Geometry(geometry);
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
  const value = ee.Dictionary(
    ndvi.reduceRegion({ reducer: ee.Reducer.mean(), geometry: geom, scale: 10, maxPixels: 1e8 }),
  ).get('NDVI', null);
  return new Promise((resolve, reject) =>
    value.evaluate((v: number | null, err?: string) =>
      err ? reject(new Error(err)) : resolve(typeof v === 'number' ? Math.round(v * 1000) / 1000 : null),
    ),
  );
}

export async function updateNdvi(now = new Date()): Promise<number> {
  await initEarthEngine();
  const current: [string, string] = [isoDate(new Date(now.getTime() - CURRENT_WINDOW_DAYS * 86_400_000)), isoDate(now)];
  const period = current[1].slice(0, 7);
  const areas = await db.collection('areas').where('precision', '==', 'exact').get();
  let updated = 0;

  for (const doc of areas.docs) {
    const geometry = JSON.parse(doc.get('geometry') as string);
    if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') continue;
    try {
      const existing = doc.get('ndvi') as { preFire?: number | null; postFire?: number | null } | undefined;
      const preFire = existing?.preFire ?? (await meanNdvi(geometry, PRE_FIRE));
      const postFire = existing?.postFire ?? (await meanNdvi(geometry, POST_FIRE));
      const value = await meanNdvi(geometry, current);
      const ndvi = { preFire, postFire, current: value, currentWindow: current, computedAt: FieldValue.serverTimestamp() };
      await doc.ref.set({ ndvi }, { merge: true });
      await doc.ref.collection('ndvi').doc(period).set({ value, window: current });
      updated++;
    } catch (err) {
      logger.warn('NDVI απέτυχε', { areaId: doc.id, err: String(err) });
    }
  }
  return updated;
}
