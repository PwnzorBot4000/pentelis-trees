import { getAuth } from 'firebase-admin/auth';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { requireAdmin } from './layers.js';

/** Δίνει ή αφαιρεί ρόλο διαχειριστή. Ο χρήστης πρέπει να έχει συνδεθεί τουλάχιστον μία φορά. */
export const setAdminRole = onCall(async (req) => {
  const callerUid = requireAdmin(req);
  const { email, admin } = (req.data ?? {}) as { email?: string; admin?: boolean };
  if (!email || typeof admin !== 'boolean') throw new HttpsError('invalid-argument', 'Χρειάζονται email και admin');
  let user;
  try {
    user = await getAuth().getUserByEmail(email.trim().toLowerCase());
  } catch {
    throw new HttpsError('not-found', 'Δεν υπάρχει χρήστης με αυτό το email. Πρέπει πρώτα να συνδεθεί μία φορά στην εφαρμογή.');
  }
  if (user.uid === callerUid && !admin) throw new HttpsError('failed-precondition', 'Δεν μπορείτε να αφαιρέσετε τον δικό σας ρόλο');
  await getAuth().setCustomUserClaims(user.uid, { ...user.customClaims, admin });
  return { uid: user.uid };
});

/** Λίστα διαχειριστών (για τη σελίδα Ρυθμίσεων). */
export const listAdmins = onCall(async (req) => {
  requireAdmin(req);
  const admins: { uid: string; email: string | null; name: string | null }[] = [];
  let pageToken: string | undefined;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    for (const u of page.users) {
      if (u.customClaims?.admin === true) admins.push({ uid: u.uid, email: u.email ?? null, name: u.displayName ?? null });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return { admins };
});
