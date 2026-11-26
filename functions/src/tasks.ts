import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from './admin.js';
import type { Task } from './types.js';

/**
 * Δημιουργεί εργασία για τους διαχειριστές, μόνο αν δεν υπάρχει ήδη εργασία με το ίδιο
 * dedupeKey (ακόμα κι αν έχει κλείσει ή απορριφθεί). Επιστρέφει true αν δημιουργήθηκε.
 */
export async function createTaskOnce(
  dedupeKey: string,
  task: Omit<Task, 'status' | 'areaId' | 'url' | 'ada' | 'skipAi'> & Partial<Pick<Task, 'areaId' | 'url' | 'ada' | 'skipAi'>>,
): Promise<boolean> {
  const id = `${task.source}-${createHash('sha1').update(dedupeKey).digest('hex').slice(0, 20)}`;
  try {
    await db.collection('tasks').doc(id).create({
      url: null,
      areaId: null,
      ...task,
      status: 'open',
      dedupeKey,
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 6) return false; // ALREADY_EXISTS
    throw err;
  }
}
