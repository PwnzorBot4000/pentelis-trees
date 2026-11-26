// Αντίγραφο του functions/src/types.ts για τον browser — κρατήστε τα συγχρονισμένα.
import type { Timestamp } from 'firebase/firestore';
import type { Geometry } from 'geojson';

export type EventType = 'planting' | 'seeding' | 'commitment' | 'declaration' | 'verification' | 'note';
export type VerificationMethod = 'eyewitness' | 'drone' | 'satellite' | 'official';
export type VerificationOutcome = 'confirmed' | 'partial' | 'failed';
export type AreaStatus = 'planted' | 'committed' | 'unassigned';
export type Precision = 'exact' | 'approximate';

export interface Photo {
  path: string;
  lat?: number;
  lng?: number;
}

export interface AreaSummary {
  status: AreaStatus;
  organizations: string[];
  plantCount: number;
  lastPlantingDate: string | null;
  commitmentUntil: string | null;
  declaredDate?: string | null;
  lastVerification: { date: string; method: VerificationMethod | null; outcome: VerificationOutcome | null } | null;
  eventCount: number;
}

export interface AreaDoc {
  name: string;
  description?: string | null;
  municipality?: string | null;
  precision: Precision;
  /** GeoJSON geometry ως κείμενο (το Firestore δεν δέχεται εμφωλευμένους πίνακες) */
  geometry: string;
  summary?: AreaSummary;
  /** Παλιά μορφή (preFire/postFire) μέχρι τον επόμενο υπολογισμό· η νέα έχει series */
  ndvi?: Partial<NdviSummary>;
  createdAt?: Timestamp;
  createdBy?: string;
}

/** Εποχική σύγκριση NDVI (functions/src/ndvi-series.ts) */
export interface NdviSummary {
  current: number | null;
  currentWindow: [string, string];
  baseline: { mean: number; min: number; max: number; years: number[] } | null;
  difference: number | null;
  series: { year: number; value: number | null }[];
  fireYear: number;
}

export interface Area extends AreaDoc {
  id: string;
  geom: Geometry;
}

export interface AreaEvent {
  id: string;
  type: EventType;
  date: string;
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
}

export interface Layer {
  id: string;
  name: string;
  kind: 'fire' | 'reference';
  year: number | null;
  source: string;
  sourceUrl?: string | null;
  storagePath: string;
  featureCount: number;
  areaHa: number | null;
  visibleByDefault: boolean;
}

export interface Task {
  id: string;
  title: string;
  body: string;
  source: 'diavgeia' | 'feed' | 'recurring' | 'stale' | 'geometry' | 'manual';
  url: string | null;
  areaId: string | null;
  status: 'open' | 'done' | 'dismissed';
  closedBy?: string | null;
  ada?: string;
  ai?: TaskAi;
  createdAt?: Timestamp;
}

export type AiCategory =
  | 'planting' | 'seeding' | 'volunteer_reforestation_approval' | 'land_commitment'
  | 'reforestation_declaration' | 'reforestation_works_or_study' | 'other';

/** Αποτέλεσμα ανάλυσης εργασίας με Gemini (functions/src/ai/) */
export interface TaskAi {
  status: 'running' | 'done' | 'error' | 'skipped';
  model?: string;
  error?: string;
  result?: {
    relevant: boolean;
    category: AiCategory;
    summary: string;
    organization?: string | null;
    placeName?: string | null;
    municipality?: string | null;
    statedAreaSquareMeters?: number | null;
    decisionDate?: string | null;
    boundarySource: 'coordinate_table' | 'map_only' | 'referenced_not_attached' | 'none';
    nextStep: string;
  };
  validation?: {
    geometry: string | null;
    verified: boolean;
    message: string;
  };
  usage?: { inputTokens: number; outputTokens: number; thinkingTokens: number };
}

/** Προσυμπληρωμένη νέα έκταση (π.χ. από πρόταση AI). */
export interface AreaDraft {
  name: string;
  municipality: string | null;
  description: string | null;
  geometry: Geometry | null;
  precision: Precision;
  event: Omit<AreaEvent, 'id'> | null;
  taskId: string | null;
}

export interface Submission {
  id: string;
  kind: 'verification' | 'planting' | 'other';
  areaId: string | null;
  location: string | null;
  observedDate: string;
  outcome?: VerificationOutcome | null;
  method?: VerificationMethod | null;
  organization?: string | null;
  count?: number | null;
  description: string;
  photoPaths: string[];
  photoLocations: ({ lat: number; lng: number } | null)[];
  submittedBy: string;
  submitterName: string | null;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: Timestamp;
}

export const EVENT_LABELS: Record<EventType, string> = {
  planting: 'Δενδροφύτευση',
  seeding: 'Σποροφύτευση',
  commitment: 'Δέσμευση/παραχώρηση',
  declaration: 'Κήρυξη αναδασωτέας',
  verification: 'Επιβεβαίωση',
  note: 'Σημείωση',
};
export const STATUS_LABELS: Record<AreaStatus, string> = {
  planted: 'Φυτεμένη',
  committed: 'Δεσμευμένη',
  unassigned: 'Χωρίς φύτευση/δέσμευση',
};
export const METHOD_LABELS: Record<VerificationMethod, string> = {
  eyewitness: 'Αυτόπτης',
  drone: 'Drone',
  satellite: 'Δορυφόρος',
  official: 'Επίσημη πηγή',
};
export const OUTCOME_LABELS: Record<VerificationOutcome, string> = {
  confirmed: 'Τα φυτά υπάρχουν',
  partial: 'Μερική επιβίωση',
  failed: 'Δεν βρέθηκαν / ξεράθηκαν',
};
