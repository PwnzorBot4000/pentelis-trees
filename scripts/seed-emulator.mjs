/**
 * Γεμίζει τους τοπικούς emulators με:
 *  - την περίμετρο της πυρκαγιάς του region.json από το EFFIS (ζωντανή λήψη),
 *  - τις εκτάσεις και εργασίες του data/sample-areas.json (θέσεις «κατά προσέγγιση»),
 *  - (με --demo) μια ΔΟΚΙΜΑΣΤΙΚΗ πολυγωνική έκταση στο κέντρο του χάρτη, για να φαίνονται τα χρώματα/υπολογισμοί,
 *  - (με --fire ΕΕΕΕ-ΜΜ-ΗΗ, επαναλαμβανόμενο) επιπλέον πυρκαγιές από το EFFIS με αυτή την ημερομηνία έναρξης,
 *    π.χ. για να φαίνονται οι εκτάσεις που κάηκαν πολλές φορές (σταυρωτή διαγράμμιση).
 *
 * Χρήση (με τους emulators σε λειτουργία): npm run seed [-- --demo] [--fire 2022-07-19]
 * Απαιτεί `npm --prefix functions run build`.
 */
import { readFileSync } from 'node:fs';

const projectId = 'demo-pentelis-trees';
process.env.GCLOUD_PROJECT = projectId;
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= '127.0.0.1:9199';
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId, storageBucket: `${projectId}.appspot.com` });

const { db } = await import('../functions/lib/admin.js');
const { fetchEffisBurntAreas } = await import('../functions/lib/effis.js');
const { saveLayer } = await import('../functions/lib/layers.js');
const { refreshAreaSummary } = await import('../functions/lib/summary.js');
// Ίδιο αντίγραφο firebase-admin με τις functions, αλλιώς το FieldValue δεν αναγνωρίζεται
const { createRequire } = await import('node:module');
const { FieldValue } = createRequire(new URL('../functions/package.json', import.meta.url))('firebase-admin/firestore');

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const region = readJson('../region.json');
const sample = readJson('../data/sample-areas.json');
const demo = process.argv.includes('--demo');
// --fire ΕΕΕΕ-ΜΜ-ΗΗ (επαναλαμβανόμενο): επιπλέον, παλαιότερες πυρκαγιές από το EFFIS, π.χ. για επικαλύψεις
const extraFires = process.argv.flatMap((a, i, all) => (a === '--fire' ? [all[i + 1]] : []));
for (const date of extraFires) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error(`--fire: αναμενόταν ημερομηνία ΕΕΕΕ-ΜΜ-ΗΗ, όχι «${date}»`);
}
const point = ([lat, lng]) => JSON.stringify({ type: 'Point', coordinates: [lng, lat] });

// 1. Περίμετροι πυρκαγιών: του region.json και όσες ζητήθηκαν με --fire
async function seedFire(date, name) {
  const year = Number(date.slice(0, 4));
  const existing = await db.collection('layers').where('year', '==', year).where('kind', '==', 'fire').get();
  if (!existing.empty) {
    console.log(`• Η περίμετρος του ${year} υπάρχει ήδη`);
    return;
  }
  const features = (await fetchEffisBurntAreas(year)).filter((f) => f.properties.fireDate.startsWith(date));
  if (!features.length) throw new Error(`Δεν βρέθηκε πυρκαγιά με ημερομηνία ${date} στο EFFIS (bbox του region.json)`);
  await saveLayer({
    name, kind: 'fire', year, source: 'EFFIS – Copernicus',
    sourceUrl: 'https://forest-fire.emergency.copernicus.eu/',
  }, features, null);
  console.log(`✓ ${name}: ${features.map((f) => f.properties.areaHa).join(' + ')} ha`);
}

await seedFire(region.fire.date, region.fire.name);
for (const date of extraFires) {
  await seedFire(date, `Πυρκαγιά ${new Date(date).toLocaleDateString('el-GR')} (EFFIS)`);
}

// 2. Εκτάσεις
const areas = sample.areas.map(({ point: p, ...a }) => ({ ...a, precision: 'approximate', geometry: point(p) }));
if (demo) {
  const { lat, lng } = region.map.center;
  const [dx, dy] = [0.005, 0.0035];
  areas.push({
    id: 'demo-polygon',
    name: '[ΔΟΚΙΜΗ] Παράδειγμα έκτασης με όρια',
    municipality: region.municipalities[0] ?? null,
    description: 'Ψεύτικη έκταση μόνο για δοκιμή στους emulators.',
    precision: 'exact',
    geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[lng - dx, lat - dy], [lng + dx, lat - dy], [lng + dx, lat + dy], [lng - dx, lat + dy], [lng - dx, lat - dy]]] }),
    events: [
      { id: 'demo-commit', type: 'commitment', date: '2026-10-01', endDate: '2027-04-30', organization: 'Δοκιμαστική ομάδα' },
      { id: 'demo-verify', type: 'verification', date: '2026-11-01', method: 'eyewitness', outcome: 'confirmed', description: 'Δοκιμή' },
    ],
  });
}

for (const { id, events, ...a } of areas) {
  await db.collection('areas').doc(id).set({
    ...a, createdBy: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  for (const { id: eid, ...ev } of events) {
    await db.collection('areas').doc(id).collection('events').doc(eid).set({ ...ev, photos: [], createdAt: FieldValue.serverTimestamp() });
  }
  await refreshAreaSummary(id);
  console.log(`✓ Έκταση: ${a.name}`);
}

// 3. Εργασίες
for (const { id, ...t } of sample.tasks ?? []) {
  await db.collection('tasks').doc(id).set({
    source: 'manual', url: null, areaId: null, status: 'open', ...t, createdAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`✓ Εργασία: ${t.title}`);
}
process.exit(0);
