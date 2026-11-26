// Το μοντέλο δεδομένων του Firestore. Ίδιοι τύποι υπάρχουν στο web/src/types.ts —
// αν αλλάξει κάτι εδώ, ενημερώστε και εκείνο.

export type EventType = 'planting' | 'seeding' | 'commitment' | 'declaration' | 'verification' | 'note';
export type VerificationMethod = 'eyewitness' | 'drone' | 'satellite' | 'official';
export type VerificationOutcome = 'confirmed' | 'partial' | 'failed';
export type AreaStatus = 'planted' | 'committed' | 'unassigned';

export interface Photo {
  path: string;
  lat?: number;
  lng?: number;
}

/** areas/{areaId}/events/{eventId} */
export interface AreaEvent {
  type: EventType;
  /** YYYY-MM-DD */
  date: string;
  /** Μόνο για commitment: λήξη δέσμευσης (YYYY-MM-DD) */
  endDate?: string | null;
  organization?: string | null;
  species?: string | null;
  count?: number | null;
  method?: VerificationMethod | null;
  outcome?: VerificationOutcome | null;
  description?: string | null;
  sourceUrl?: string | null;
  photos?: Photo[];
  submissionId?: string | null;
  createdBy?: string | null;
}

/** Πεδία του areas/{areaId} που υπολογίζονται από τη Cloud Function. */
export interface AreaSummary {
  status: AreaStatus;
  organizations: string[];
  plantCount: number;
  lastPlantingDate: string | null;
  commitmentUntil: string | null;
  /** Τελευταία κήρυξη ως αναδασωτέας (YYYY-MM-DD) */
  declaredDate: string | null;
  lastVerification: {
    date: string;
    method: VerificationMethod | null;
    outcome: VerificationOutcome | null;
  } | null;
  eventCount: number;
}

export type TaskSource = 'diavgeia' | 'feed' | 'recurring' | 'stale' | 'geometry' | 'manual';

/** tasks/{taskId} */
export interface Task {
  title: string;
  body: string;
  source: TaskSource;
  url: string | null;
  areaId: string | null;
  status: 'open' | 'done' | 'dismissed';
  /** ΑΔΑ για εργασίες από τη Διαύγεια */
  ada?: string;
  /** Να μην αναλυθεί αυτόματα με AI (π.χ. από αναζήτηση προς τα πίσω) */
  skipAi?: boolean;
}
