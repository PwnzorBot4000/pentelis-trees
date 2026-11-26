import { db } from '../admin.js';

/** Ρυθμίσεις παρακολούθησης· αλλάζουν από τη σελίδα «Ρυθμίσεις» της εφαρμογής (config/monitor). */
export interface MonitorConfig {
  diavgeia: {
    enabled: boolean;
    /** Όροι που αναζητούνται στο θέμα των αποφάσεων (μία αναζήτηση ανά όρο). */
    searchTerms: string[];
    /** Η απόφαση κρατιέται αν το θέμα περιέχει κάποιον τόπο ΚΑΙ κάποιο θέμα... */
    placeKeywords: string[];
    topicKeywords: string[];
    /** ...ή αν περιέχει κάποια από αυτές τις φράσεις. */
    alwaysInclude: string[];
    lookbackDays: number;
  };
  feeds: {
    enabled: boolean;
    urls: string[];
    keywords: string[];
  };
  /** Μετά από πόσους μήνες χωρίς επιβεβαίωση δημιουργείται εργασία αυτοψίας. */
  staleVerificationMonths: number;
}

export const DEFAULT_CONFIG: MonitorConfig = {
  diavgeia: {
    enabled: true,
    searchTerms: ['αναδάσωση', 'αναδασωτέα', 'δενδροφύτευση', 'Πεντέλης', 'Πεντελικού', 'Εθνικό Σχέδιο Αναδάσωσης'],
    placeKeywords: ['πεντελ', 'βαρναβα', 'διονυσ', 'σταματ', 'ντραφ', 'ροδοπολ', 'μελισσι', 'βριλησσ', 'νεα μακρη', 'παλλην', 'γερακα', 'ανθουσα', 'πικερμ', 'κηφισια'],
    topicKeywords: ['αναδασ', 'δενδροφυτ', 'φυτευ', 'φυτευτ', 'σποροφυτ', 'πυροπληκτ', 'καμεν', 'αποκατασταση δασ', 'αποκατασταση των καμεν'],
    alwaysInclude: ['σχεδιο αναδασωσησ, τμημα 2', 'σχεδιο αναδασωσησ – τμημα 2', 'σχεδιο αναδασωσησ - τμημα 2'],
    lookbackDays: 30,
  },
  feeds: {
    enabled: true,
    urls: ['https://penteli.gov.gr/feed/'],
    keywords: ['αναδασ', 'δενδροφυτ', 'φυτευ', 'σποροφυτ', 'εθελοντ'],
  },
  staleVerificationMonths: 12,
};

export async function loadConfig(): Promise<MonitorConfig> {
  const snap = await db.collection('config').doc('monitor').get();
  const stored = (snap.data() ?? {}) as Partial<MonitorConfig>;
  return {
    diavgeia: { ...DEFAULT_CONFIG.diavgeia, ...stored.diavgeia },
    feeds: { ...DEFAULT_CONFIG.feeds, ...stored.feeds },
    staleVerificationMonths: stored.staleVerificationMonths ?? DEFAULT_CONFIG.staleVerificationMonths,
  };
}
