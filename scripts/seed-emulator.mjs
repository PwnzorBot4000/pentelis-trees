/**
 * Γεμίζει τους τοπικούς emulators με:
 *  - την περίμετρο της πυρκαγιάς 11/8/2024 από το EFFIS (ζωντανή λήψη),
 *  - τις γνωστές από τον Τύπο φυτεύσεις ως σημεία «κατά προσέγγιση»,
 *  - μια εργασία με τις δράσεις που δεν έχουν ακόμα εντοπιστεί στον χάρτη,
 *  - (με --demo) μια ΔΟΚΙΜΑΣΤΙΚΗ πολυγωνική έκταση για να φαίνονται τα χρώματα/υπολογισμοί.
 *
 * Χρήση (με τους emulators σε λειτουργία): npm run seed [-- --demo]
 * Απαιτεί `npm --prefix functions run build`.
 */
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

const demo = process.argv.includes('--demo');
const point = (lat, lng) => JSON.stringify({ type: 'Point', coordinates: [lng, lat] });

// 1. Περίμετρος πυρκαγιάς
const existing = await db.collection('layers').where('year', '==', 2024).where('kind', '==', 'fire').get();
if (existing.empty) {
  const features = (await fetchEffisBurntAreas(2024)).filter((f) => f.properties.fireDate.startsWith('2024-08-11'));
  if (!features.length) throw new Error('Δεν βρέθηκε η πυρκαγιά της 11/8/2024 στο EFFIS');
  await saveLayer({
    name: 'Πυρκαγιά Αυγούστου 2024 (EFFIS)', kind: 'fire', year: 2024, source: 'EFFIS – Copernicus',
    sourceUrl: 'https://forest-fire.emergency.copernicus.eu/',
  }, features, null);
  console.log(`✓ Περίμετρος πυρκαγιάς: ${features[0].properties.areaHa} ha`);
} else {
  console.log('• Η περίμετρος του 2024 υπάρχει ήδη');
}

// 2. Γνωστές φυτεύσεις (θέσεις κατά προσέγγιση, από δημοσιεύματα)
const areas = [
  {
    id: 'moni-pentelis',
    name: 'Ιερά Μονή Πεντέλης',
    municipality: 'Πεντέλης',
    description: 'Καμένη δασική έκταση ~70 στρ. γύρω από τη Μονή. Θέση: το κτίριο της Μονής (Wikipedia) — τα όρια της φύτευσης δεν είναι γνωστά.',
    geometry: point(38.0525, 23.8667),
    events: [{
      id: 'nova-2025-01', type: 'planting', date: '2025-01-18', organization: 'Nova', count: 5400,
      description: 'Ολοκλήρωση αποκατάστασης ~70 στρ. με εθελοντές εργαζόμενους, σε συνεργασία με το Δασαρχείο Πεντέλης. Οι πηγές διαφέρουν για τον αριθμό δέντρων (4.200 ή 5.400). Έναρξη έργου 29/11/2024.',
      sourceUrl: 'https://www.skai.gr/news/environment/iera-moni-pentelis-ethelontiki-anadasosi-apo-tous-ergazomenous-tis-nova',
    }],
  },
  {
    id: 'asteroskopeio',
    name: 'Λόφος Αστεροσκοπείου Πεντέλης',
    municipality: 'Πεντέλης',
    description: 'Θέση: ο σταθμός του Αστεροσκοπείου (Wikipedia) — τα όρια της φύτευσης δεν είναι γνωστά.',
    geometry: point(38.0479, 23.8644),
    events: [{
      id: 'dimos-start', type: 'planting', date: '2025-01-01', organization: 'Δήμος Πεντέλης',
      description: 'Έναρξη αποκατάστασης με συμβολική αναδάσωση· η μελέτη της Δασικής Υπηρεσίας προβλέπει 6.000 φυτά συνολικά. ΗΜΕΡΟΜΗΝΙΑ ΚΑΤΑ ΠΡΟΣΕΓΓΙΣΗ — να επιβεβαιωθεί από την ανακοίνωση.',
      sourceUrl: 'https://penteli.gov.gr/%CE%AD%CE%BD%CE%B1%CF%81%CE%BE%CE%B7-%CF%84%CE%B7%CF%82-%CE%B1%CF%80%CE%BF%CE%BA%CE%B1%CF%84%CE%AC%CF%83%CF%84%CE%B1%CF%83%CE%B7%CF%82-%CF%84%CF%89%CE%BD-%CE%BA%CE%B1%CE%BC%CE%AD%CE%BD%CF%89%CE%BD/',
    }],
  },
];

if (demo) {
  areas.push({
    id: 'demo-polygon',
    name: '[ΔΟΚΙΜΗ] Παράδειγμα έκτασης με όρια',
    municipality: 'Πεντέλης',
    description: 'Ψεύτικη έκταση μόνο για δοκιμή στους emulators.',
    precision: 'exact',
    geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[23.885, 38.07], [23.895, 38.07], [23.895, 38.077], [23.885, 38.077], [23.885, 38.07]]] }),
    events: [
      { id: 'demo-commit', type: 'commitment', date: '2026-10-01', endDate: '2027-04-30', organization: 'Δοκιμαστική ομάδα' },
      { id: 'demo-verify', type: 'verification', date: '2026-11-01', method: 'eyewitness', outcome: 'confirmed', description: 'Δοκιμή' },
    ],
  });
}

for (const { id, events, ...a } of areas) {
  await db.collection('areas').doc(id).set({
    precision: 'approximate', ...a, createdBy: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  for (const { id: eid, ...ev } of events) {
    await db.collection('areas').doc(id).collection('events').doc(eid).set({ ...ev, photos: [], createdAt: FieldValue.serverTimestamp() });
  }
  await refreshAreaSummary(id);
  console.log(`✓ Έκταση: ${a.name}`);
}

// 3. Δράσεις που δεν έχουν ακόμα θέση στον χάρτη
await db.collection('tasks').doc('seed-unlocated').set({
  source: 'manual',
  title: 'Εντοπισμός γνωστών δράσεων χωρίς θέση στον χάρτη',
  body: [
    'Από δημοσιεύματα — χρειάζονται θέση/όρια από τους φορείς:',
    '• LAMDA Development: δενδροφύτευση 7/3/2025 στο άλσος Αγίου Νικολάου (δίπλα στο Κρυστάλλειο Δημοτικό Σχολείο Πεντέλης)',
    '• Όμιλος Σαρακάκη + Trees4Greece: 120 δέντρα, Νοέμβριος 2026, Νέα Πεντέλη (οικιστική ζώνη)',
    '• Henkel + Sympraxis: 250 δέντρα, περιοχή Αγίας Τριάδας (Δήμος Διονύσου)',
    '• Παπαστράτος: στόχος 500 στρ. / 35.000 δέντρα στον Δήμο Πεντέλης',
    '• Αναδοχές: 1.561 στρ. σε 6 σημεία (μεταξύ τους Πηγή Καρακαντά)',
    '• Εθνικό Σχέδιο Αναδάσωσης – Τμήμα 2: 17.481 στρ., 995.000 φυτά — ζητήστε τα πολύγωνα από το ΥΠΕΝ/Δασαρχείο',
  ].join('\n'),
  url: null, areaId: null, status: 'open', createdAt: FieldValue.serverTimestamp(),
}, { merge: true });
console.log('✓ Εργασία εντοπισμού δράσεων');
process.exit(0);
