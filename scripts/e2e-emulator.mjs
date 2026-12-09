/**
 * Δοκιμή από άκρη σε άκρη στους emulators: κανόνες ασφαλείας, ρόλοι, callable functions (EFFIS,
 * Διαύγεια, RSS), έγκριση αναφοράς αυτόπτη και ενημέρωση κατάστασης έκτασης.
 *
 * Προϋποθέσεις: emulators σε λειτουργία και `npm run seed -- --demo`. Χρησιμοποιεί το διαδίκτυο (EFFIS, Διαύγεια).
 * Χρήση: npm run test:e2e
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const req = createRequire(new URL('../web/package.json', import.meta.url));
const { initializeApp, deleteApp } = req('firebase/app');
const { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } = req('firebase/auth');
const { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, addDoc, updateDoc, collection, getDocs, serverTimestamp, query, where } = req('firebase/firestore');
const { getStorage, connectStorageEmulator, ref, uploadBytes } = req('firebase/storage');
const { getFunctions, connectFunctionsEmulator, httpsCallable } = req('firebase/functions');

const region = JSON.parse(readFileSync(new URL('../region.json', import.meta.url), 'utf8'));
const app = initializeApp({ apiKey: 'demo', projectId: 'demo-pentelis-trees', storageBucket: 'demo-pentelis-trees.appspot.com' });
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8080);
const st = getStorage(app);
connectStorageEmulator(st, '127.0.0.1', 9199);
const fn = getFunctions(app, 'europe-west1');
connectFunctionsEmulator(fn, '127.0.0.1', 5001);

let fails = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!cond) fails++;
};
const denied = async (name, promise) => {
  try {
    await promise;
    check(name, false, '(επιτράπηκε!)');
  } catch (e) {
    check(name, /permission|unauthorized/i.test(String(e.code ?? e.message)), e.code ?? '');
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (name, data, timeout = 300_000) => httpsCallable(fn, name, { timeout })(data);

// --- Ανώνυμος επισκέπτης
const areas = await getDocs(collection(db, 'areas'));
check('ανώνυμος διαβάζει εκτάσεις', areas.size > 0, `(${areas.size})`);
check('υπάρχει η δοκιμαστική έκταση (seed --demo)', areas.docs.some((d) => d.id === 'demo-polygon'));
await denied('ανώνυμος ΔΕΝ γράφει εκτάσεις', setDoc(doc(db, 'areas', 'x'), { name: 'x' }));
await denied('ανώνυμος ΔΕΝ διαβάζει εργασίες', getDocs(collection(db, 'tasks')));

// --- Συνδεδεμένος χρήστης
const password = 'secret123';
await createUserWithEmailAndPassword(auth, `user${Date.now()}@example.com`, password);
const uid = auth.currentUser.uid;
await denied('χρήστης ΔΕΝ γράφει εκτάσεις', setDoc(doc(db, 'areas', 'x'), { name: 'x' }));
await denied('χρήστης ΔΕΝ καλεί runMonitorsNow', call('runMonitorsNow'));
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
const photoPath = `submissions/${uid}/test.jpg`;
await uploadBytes(ref(st, photoPath), jpeg, { contentType: 'image/jpeg' });
check('χρήστης ανεβάζει φωτογραφία αναφοράς', true);
await denied('χρήστης ΔΕΝ ανεβάζει σε ξένο φάκελο', uploadBytes(ref(st, 'submissions/other/test.jpg'), jpeg, { contentType: 'image/jpeg' }));
await denied('χρήστης ΔΕΝ ανεβάζει δημόσια', uploadBytes(ref(st, 'public/photos/x.jpg'), jpeg, { contentType: 'image/jpeg' }));
const { lat, lng } = region.map.center;
const submission = {
  kind: 'verification', areaId: 'demo-polygon', location: null, observedDate: '2026-11-20', outcome: 'partial', method: 'eyewitness',
  organization: null, count: null, description: 'Μισά φυτά πράσινα', photoPaths: [photoPath], photoLocations: [{ lat, lng }],
  submittedBy: uid, submitterName: 'Δοκιμή', status: 'pending', createdAt: serverTimestamp(),
};
await denied('χρήστης ΔΕΝ υποβάλλει ως εγκεκριμένη', addDoc(collection(db, 'submissions'), { ...submission, status: 'approved' }));
await denied('χρήστης ΔΕΝ υποβάλλει άγνωστα πεδία', addDoc(collection(db, 'submissions'), { ...submission, extra: 1 }));
const subRef = await addDoc(collection(db, 'submissions'), submission);
check('χρήστης υποβάλλει αναφορά', !!subRef.id);
await signOut(auth);

// --- Διαχειριστής
const adminEmail = `admin${Date.now()}@example.com`;
await createUserWithEmailAndPassword(auth, adminEmail, password);
execFileSync('node', [new URL('./set-admin.mjs', import.meta.url).pathname, adminEmail, '--emulator'], { stdio: 'pipe' });
await signOut(auth);
await signInWithEmailAndPassword(auth, adminEmail, password);
check('set-admin δίνει ρόλο διαχειριστή', (await auth.currentUser.getIdTokenResult(true)).claims.admin === true);
// Χωρίς ανάλυση AI εδώ: δεν θέλουμε χρεώσεις, και οι αναλύσεις καθυστερούν τους υπόλοιπους triggers στον emulator
await setDoc(doc(db, 'config', 'monitor'), { ai: { enabled: false } }, { merge: true });

check('getMonitorConfig', (await call('getMonitorConfig')).data.diavgeia.searchTerms.length > 0);

const year = Number(region.fire.date.slice(0, 4));
const preview = await call('importEffisLayer', { year, minAreaHa: 100, dryRun: true });
check('EFFIS: βρίσκει την πυρκαγιά του region.json', preview.data.features.some((f) => f.fireDate.startsWith(region.fire.date)),
  JSON.stringify(preview.data.features.map((f) => [f.fireDate.slice(0, 10), f.areaHa])));

const run = await call('runMonitorsNow');
check('runMonitorsNow', run.data.diavgeia.scanned > 0, JSON.stringify(run.data));
const open = await getDocs(query(collection(db, 'tasks'), where('status', '==', 'open')));
for (const t of open.docs) console.log(`      [${t.data().source}] ${t.data().title.slice(0, 110)}`);
const rerun = await call('runMonitorsNow');
check('δεύτερη εκτέλεση δεν διπλασιάζει εργασίες',
  rerun.data.diavgeia.created === 0 && rerun.data.feeds.created === 0 && rerun.data.recurring === 0, JSON.stringify(rerun.data));

// Καθημερινός έλεγχος με ημερομηνία ανάρτησης: η Αγία Μαρίνα εκδόθηκε 26/10/2026 αλλά αναρτήθηκε 17/11/2026
const am = await getDocs(query(collection(db, 'tasks'), where('ada', '==', '96ΨΩ4653Π8-ΕΘΙ')));
check('καθημερινός έλεγχος βρίσκει καθυστερημένη ανάρτηση', am.docs.length === 1);

// Αναζήτηση προς τα πίσω: κήρυξη αναδασωτέας 7.874 στρ. (πυρκαγιά 2024), έκδοση 06/12/2024, ανάρτηση 04/02/2025
const backfill = await call('backfillDiavgeiaNow', { from: '2025-01-25', to: '2025-02-27' });
check('αναζήτηση προς τα πίσω', backfill.data.months === 2 && backfill.data.errors === 0, JSON.stringify(backfill.data));
const old = await getDocs(query(collection(db, 'tasks'), where('ada', '==', '6Κ5Μ4653Π8-ΜΧ6')));
check('βρέθηκε η κήρυξη του 2025, σημαδεμένη χωρίς AI', old.docs.length === 1 && old.docs[0].data().skipAi === true);
// Μονάδα Δασαρχείου: απαγορευτική διάταξη χωρίς τόπο στο θέμα (ανάρτηση 26/02/2025)
const unitTask = await getDocs(query(collection(db, 'tasks'), where('ada', '==', 'ΨΙΘΡ4653Π8-Α33')));
check('μονάδα Διαύγειας: απόφαση Δασαρχείου χωρίς τόπο στο θέμα', unitTask.docs.length === 1);

// Έγκριση αναφοράς → γεγονός, δημόσια φωτογραφία, ενημερωμένη κατάσταση
await updateDoc(doc(db, 'submissions', subRef.id), { status: 'approved', areaId: 'demo-polygon', reviewedBy: auth.currentUser.uid, reviewedAt: serverTimestamp() });
let event;
for (let i = 0; i < 120 && !event?.exists(); i++) {
  await sleep(500);
  event = await getDoc(doc(db, 'areas', 'demo-polygon', 'events', `sub-${subRef.id}`));
}
check('έγκριση δημιουργεί γεγονός με δημόσια φωτογραφία',
  event?.exists() && event.data().type === 'verification' && event.data().photos?.[0]?.path?.startsWith('public/photos/'));
let summary;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  summary = (await getDoc(doc(db, 'areas', 'demo-polygon'))).data().summary;
  if (summary?.lastVerification?.date === '2026-11-20') break;
}
check('trigger ενημερώνει την κατάσταση', summary?.lastVerification?.outcome === 'partial' && summary.status === 'committed', JSON.stringify(summary));

await signOut(auth);
await deleteApp(app);
console.log(fails ? `\n${fails} ΑΠΟΤΥΧΙΕΣ` : '\nΌλα πέρασαν');
process.exit(fails ? 1 : 0);
