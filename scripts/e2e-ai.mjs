/**
 * Δοκιμή της ανάλυσης AI με πραγματικό Gemini (κοστίζει λίγα σεντς) σε πραγματικές αποφάσεις της Διαύγειας.
 *
 * Προϋποθέσεις: emulators σε λειτουργία, `gcloud auth application-default login`, και στο
 * functions/.env.local: VERTEX_PROJECT=<project με ενεργό Vertex AI>.
 * Χρήση: npm run test:ai
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const req = createRequire(new URL('../web/package.json', import.meta.url));
const { initializeApp, deleteApp } = req('firebase/app');
const { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } = req('firebase/auth');
const { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, serverTimestamp } = req('firebase/firestore');

const app = initializeApp({ apiKey: 'demo', projectId: 'demo-pentelis-trees' });
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8080);

let fails = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!cond) fails++;
};

const email = `ai-admin${Date.now()}@example.com`;
await createUserWithEmailAndPassword(auth, email, 'secret123');
execFileSync('node', [new URL('./set-admin.mjs', import.meta.url).pathname, email, '--emulator'], { stdio: 'pipe' });
await signOut(auth);
await signInWithEmailAndPassword(auth, email, 'secret123');
await auth.currentUser.getIdToken(true);

// Αυτόματη ανάλυση ενεργή (οι υπόλοιπες ρυθμίσεις από τις προεπιλογές)
await setDoc(doc(db, 'config', 'monitor'), { ai: { enabled: true, model: process.env.AI_MODEL ?? 'gemini-3.8-flash', autoDismissIrrelevant: true, maxPerDay: 30 } }, { merge: true });

const cases = {
  'ai-test-agia-marina': '96ΨΩ4653Π8-ΕΘΙ',
  'ai-test-dioni': '6Χ194653Π8-ΑΣΧ',
  'ai-test-irrelevant': '9ΙΝΗ4653Π8-ΧΘΞ',
};
for (const [id, ada] of Object.entries(cases)) {
  await setDoc(doc(db, 'tasks', id), {
    source: 'diavgeia', ada, title: `Δοκιμή AI ${ada}`, body: '', url: `https://diavgeia.gov.gr/decision/view/${ada}`,
    areaId: null, status: 'open', dedupeKey: `test:${id}:${Date.now()}`, createdAt: serverTimestamp(),
  });
}

const results = {};
const t0 = Date.now();
while (Date.now() - t0 < 240_000 && Object.keys(results).length < 3) {
  await new Promise((r) => setTimeout(r, 3000));
  for (const id of Object.keys(cases)) {
    const t = (await getDoc(doc(db, 'tasks', id))).data();
    if (t.ai && ['done', 'error', 'skipped'].includes(t.ai.status)) results[id] = t;
  }
}

const am = results['ai-test-agia-marina'];
check('Αγία Μαρίνα: ανάλυση ολοκληρώθηκε', am?.ai?.status === 'done', am?.ai?.error ?? '');
check('Αγία Μαρίνα: κήρυξη αναδασωτέας', am?.ai?.result?.category === 'reforestation_declaration');
check('Αγία Μαρίνα: όρια επαληθευμένα με το εμβαδόν', am?.ai?.validation?.verified === true, am?.ai?.validation?.message ?? '');
const dn = results['ai-test-dioni'];
check('Διώνη: ανάλυση ολοκληρώθηκε', dn?.ai?.status === 'done', dn?.ai?.error ?? '');
check('Διώνη: έγκριση εθελοντικής αναδάσωσης', dn?.ai?.result?.category === 'volunteer_reforestation_approval', dn?.ai?.result?.category);
check('Διώνη: φορέας We4all', /we4all/i.test(dn?.ai?.result?.organization ?? ''), dn?.ai?.result?.organization);
check('Διώνη: χωρίς όρια στο έγγραφο', !dn?.ai?.validation?.geometry && dn?.ai?.result?.boundarySource === 'referenced_not_attached');
console.log('      επόμενο βήμα:', dn?.ai?.result?.nextStep);
const ir = results['ai-test-irrelevant'];
check('Άσχετη απόφαση: κρίθηκε άσχετη και έκλεισε', ir?.ai?.result?.relevant === false && ir?.status === 'dismissed' && ir?.closedBy === 'ai', ir?.ai?.result?.summary);

for (const [id, t] of Object.entries(results)) {
  const u = t.ai?.usage;
  if (u) console.log(`      ${id}: ${u.inputTokens} in / ${u.outputTokens} out / ${u.thinkingTokens} thinking`);
}
await signOut(auth);
await deleteApp(app);
console.log(fails ? `\n${fails} ΑΠΟΤΥΧΙΕΣ` : '\nΌλα πέρασαν');
process.exit(fails ? 1 : 0);
