/**
 * Ορίζει τον πρώτο διαχειριστή (οι επόμενοι ορίζονται μέσα από την εφαρμογή, Ρυθμίσεις → Διαχειριστές).
 * Ο χρήστης πρέπει να έχει συνδεθεί μία φορά στην εφαρμογή.
 *
 *   Emulator:   npm run set-admin -- someone@example.com --emulator
 *   Παραγωγή:   gcloud auth application-default login
 *               npm run set-admin -- someone@example.com --project <project-id>
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const args = process.argv.slice(2);
const email = args.find((a) => a.includes('@'));
const emulator = args.includes('--emulator');
const projectFlag = args.indexOf('--project');
const projectId = emulator ? 'demo-pentelis-trees' : args[projectFlag + 1];

if (!email || (!emulator && projectFlag < 0)) {
  console.error('Χρήση: set-admin <email> (--emulator | --project <project-id>)');
  process.exit(1);
}
if (emulator) process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';

initializeApp({ projectId });
const user = await getAuth().getUserByEmail(email).catch(() => null);
if (!user) {
  console.error(`Δεν υπάρχει χρήστης ${email}. Συνδεθείτε πρώτα μία φορά στην εφαρμογή.`);
  process.exit(1);
}
await getAuth().setCustomUserClaims(user.uid, { ...user.customClaims, admin: true });
console.log(`✓ Ο ${email} είναι πλέον διαχειριστής. Αποσυνδεθείτε και ξανασυνδεθείτε στην εφαρμογή.`);
