import { db } from '../admin.js';
import { region } from '../region.js';

/** Μονάδα φορέα στη Διαύγεια (π.χ. Δασαρχείο) της οποίας ελέγχονται όλες οι αναρτήσεις. */
export interface DiavgeiaUnit {
  /** Κωδικός μονάδας της Διαύγειας (π.χ. 100073985). */
  uid: string;
  label: string;
  /**
   * false: η μονάδα καλύπτει μόνο την περιοχή μας, αρκεί ένα θέμα (π.χ. «αναδασωτέας»).
   * true: η μονάδα καλύπτει ευρύτερη περιοχή, χρειάζεται και τόπος στο θέμα.
   */
  requirePlace: boolean;
}

/** Ρυθμίσεις παρακολούθησης· αλλάζουν από τη σελίδα «Ρυθμίσεις» της εφαρμογής (config/monitor). */
export interface MonitorConfig {
  diavgeia: {
    enabled: boolean;
    /** Όροι που αναζητούνται στο θέμα των αποφάσεων (μία αναζήτηση ανά όρο). */
    searchTerms: string[];
    /** Μονάδες των οποίων ελέγχονται όλες οι αναρτήσεις (μία αναζήτηση ανά μονάδα). */
    units: DiavgeiaUnit[];
    /** Η απόφαση κρατιέται αν το θέμα περιέχει κάποιον τόπο ΚΑΙ κάποιο θέμα... */
    placeKeywords: string[];
    topicKeywords: string[];
    /** ...ή αν περιέχει κάποια από αυτές τις φράσεις. */
    alwaysInclude: string[];
    /** Αν δεν υπάρχει προηγούμενος έλεγχος, πόσες ημέρες πίσω να ψάξει ο πρώτος. */
    lookbackDays: number;
  };
  feeds: {
    enabled: boolean;
    urls: string[];
    keywords: string[];
  };
  /** Ανάλυση εγγράφων/άρθρων νέων εργασιών με Gemini (Vertex AI). */
  ai: {
    enabled: boolean;
    model: string;
    /** Κλείνει αυτόματα τις εργασίες που το μοντέλο κρίνει άσχετες (ο διαχειριστής μπορεί να τις επαναφέρει). */
    autoDismissIrrelevant: boolean;
    maxPerDay: number;
  };
  /** Μετά από πόσους μήνες χωρίς επιβεβαίωση δημιουργείται εργασία αυτοψίας. */
  staleVerificationMonths: number;
}

export const DEFAULT_CONFIG: MonitorConfig = {
  diavgeia: {
    enabled: region.monitor.diavgeia.enabled,
    searchTerms: region.monitor.diavgeia.searchTerms,
    units: region.monitor.diavgeia.units ?? [],
    placeKeywords: region.monitor.diavgeia.placeKeywords,
    topicKeywords: ['αναδασ', 'δενδροφυτ', 'φυτευ', 'φυτευτ', 'σποροφυτ', 'καμεν', 'αποκατασταση δασ', 'αποκατασταση των καμεν'],
    alwaysInclude: region.monitor.diavgeia.alwaysInclude,
    lookbackDays: 30,
  },
  feeds: {
    enabled: true,
    urls: region.monitor.feeds,
    keywords: ['αναδασ', 'δενδροφυτ', 'φυτευ', 'σποροφυτ', 'εθελοντ'],
  },
  ai: {
    enabled: false,
    model: 'gemini-3.8-flash',
    autoDismissIrrelevant: true,
    maxPerDay: 30,
  },
  staleVerificationMonths: 12,
};

export async function loadConfig(): Promise<MonitorConfig> {
  const snap = await db.collection('config').doc('monitor').get();
  const stored = (snap.data() ?? {}) as Partial<MonitorConfig>;
  return {
    diavgeia: { ...DEFAULT_CONFIG.diavgeia, ...stored.diavgeia },
    feeds: { ...DEFAULT_CONFIG.feeds, ...stored.feeds },
    ai: { ...DEFAULT_CONFIG.ai, ...stored.ai },
    staleVerificationMonths: stored.staleVerificationMonths ?? DEFAULT_CONFIG.staleVerificationMonths,
  };
}
