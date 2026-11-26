import { db } from './admin.js';
import { region } from './region.js';
import { createTaskOnce } from './tasks.js';
import type { AreaSummary } from './types.js';

/**
 * Χειροκίνητες διαδικασίες που δεν αυτοματοποιούνται. Κάθε μία γίνεται εργασία στη
 * «Λίστα δράσεων» στους μήνες που ορίζονται (1 = Ιανουάριος).
 */
const CHECKLIST: { id: string; months: number[]; title: string; body: string; url?: string }[] = [
  {
    id: 'dasarxeio',
    months: [1, 4, 7, 10],
    title: `Επικοινωνία με ${region.forestService}`,
    body:
      'Ζητήστε ενημέρωση για νέες εγκεκριμένες φυτεύσεις, παραχωρήσεις/δεσμεύσεις εκτάσεων σε φορείς ' +
      'και πρόοδο έργων αναδάσωσης (π.χ. Εθνικό Σχέδιο Αναδάσωσης). Ζητήστε όρια σε shapefile/KML ή συντεταγμένες ΕΓΣΑ87.',
  },
  {
    id: 'env-info-request',
    months: [2, 8],
    title: 'Αίτηση πρόσβασης σε περιβαλλοντική πληροφορία (ν. 3422/2006)',
    body:
      `Αν το ${region.forestService} ή η ${region.reforestationDirectorate} δεν έχει δώσει τα πολύγωνα των μελετών αναδάσωσης, ` +
      'υποβάλετε (ή επαναλάβετε) γραπτή αίτηση. Η υπηρεσία οφείλει να απαντήσει εντός μηνός.',
  },
  {
    id: 'ngos',
    months: [3, 6, 9, 12],
    title: 'Ενημέρωση από ΜΚΟ και χορηγούς',
    body:
      'Επικοινωνήστε με ομάδες/εταιρείες που έχουν φυτέψει (π.χ. Trees4Greece, Sympraxis, χορηγοί αναδοχών) ' +
      'για νέες δράσεις, ακριβείς θέσεις και ποσοστά επιβίωσης. Καταχωρίστε ό,τι νέο στον χάρτη.',
  },
  {
    id: 'effis-season',
    months: [10],
    title: 'Έλεγχος για νέες πυρκαγιές της αντιπυρικής περιόδου',
    body:
      'Από «Ρυθμίσεις → Επίπεδα» κάντε προεπισκόπηση EFFIS για το τρέχον έτος. Αν υπάρχει νέα πυρκαγιά στην ' +
      'περιοχή, εισαγάγετε την περίμετρο. Ελέγξτε επίσης Copernicus EMS για χαρτογράφηση υψηλότερης ακρίβειας.',
    url: 'https://forest-fire.emergency.copernicus.eu/apps/effis.current.situation/',
  },
  {
    id: 'season-plan',
    months: [10],
    title: 'Προετοιμασία φυτευτικής περιόδου (Νοέμβριος–Μάρτιος)',
    body:
      'Επικαιροποιήστε δεσμεύσεις που έληξαν, ελέγξτε τις «διαθέσιμες» εκτάσεις στον χάρτη και ' +
      'συντονιστείτε με το Δασαρχείο για τις εκτάσεις που προτείνονται σε εθελοντικές ομάδες.',
  },
  {
    id: 'summer-survival',
    months: [5],
    title: 'Οργάνωση καλοκαιρινών αυτοψιών επιβίωσης',
    body:
      'Πριν το καλοκαίρι, οργανώστε αυτοψίες/πότισμα στις φυτεύσεις του τελευταίου έτους. ' +
      'Οι αυτόπτες υποβάλλουν φωτογραφίες μέσω της εφαρμογής («Αναφορά αυτόπτη»).',
  },
];

function monthsBetween(isoDate: string, now: Date): number {
  const d = new Date(isoDate);
  return (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
}

export async function createRecurringTasks(staleMonths: number, now = new Date()): Promise<number> {
  const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const quarter = `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`;
  let created = 0;

  for (const item of CHECKLIST) {
    if (!item.months.includes(now.getMonth() + 1)) continue;
    if (await createTaskOnce(`recurring:${item.id}:${period}`, {
      source: 'recurring', title: item.title, body: item.body, url: item.url ?? null,
    })) created++;
  }

  const areas = await db.collection('areas').get();
  for (const doc of areas.docs) {
    const a = doc.data() as { name: string; precision?: string; summary?: AreaSummary };
    if (a.precision === 'approximate') {
      if (await createTaskOnce(`geometry:${doc.id}`, {
        source: 'geometry',
        areaId: doc.id,
        title: `Ακριβή όρια για «${a.name}»`,
        body:
          'Η έκταση έχει μόνο κατά προσέγγιση θέση (π.χ. από δελτίο τύπου). Ζητήστε όρια από τον φορέα ή ' +
          'το Δασαρχείο, ή καταγράψτε την περίμετρο με GPS στο πεδίο, και ενημερώστε τη γεωμετρία.',
      })) created++;
    }
    const s = a.summary;
    if (!s || s.status === 'unassigned') continue;
    const last = s.lastVerification?.date;
    if (!last || monthsBetween(last, now) >= staleMonths) {
      if (await createTaskOnce(`stale:${doc.id}:${quarter}`, {
        source: 'stale',
        areaId: doc.id,
        title: `Αυτοψία: «${a.name}»`,
        body: last
          ? `Η τελευταία επιβεβαίωση έγινε ${last}. Χρειάζεται νέα αυτοψία ή δορυφορικός έλεγχος.`
          : 'Η έκταση δεν έχει επιβεβαιωθεί ποτέ οπτικά. Χρειάζεται αυτοψία ή δορυφορικός έλεγχος.',
      })) created++;
    }
  }
  return created;
}
