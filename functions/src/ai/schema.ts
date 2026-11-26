import { region } from '../region.js';
import type { ExtractedPolygon } from './geometry.js';

export type AiCategory =
  | 'planting' | 'seeding' | 'volunteer_reforestation_approval' | 'land_commitment'
  | 'reforestation_declaration' | 'reforestation_works_or_study' | 'other';

export interface AiExtraction {
  relevant: boolean;
  category: AiCategory;
  summary: string;
  organization?: string | null;
  placeName?: string | null;
  municipality?: string | null;
  statedAreaSquareMeters?: number | null;
  decisionDate?: string | null;
  polygons: ExtractedPolygon[];
  boundarySource: 'coordinate_table' | 'map_only' | 'referenced_not_attached' | 'none';
  nextStep: string;
}

const N = (d: object) => ({ ...d, nullable: true });

export const EXTRACTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    relevant: { type: 'BOOLEAN', description: 'Αφορά φύτευση/σποροφύτευση/εθελοντική αναδάσωση/παραχώρηση έκτασης για αναδάσωση/κήρυξη αναδασωτέας ΚΑΙ βρίσκεται στην περιοχή ενδιαφέροντος;' },
    category: {
      type: 'STRING',
      enum: ['planting', 'seeding', 'volunteer_reforestation_approval', 'land_commitment', 'reforestation_declaration', 'reforestation_works_or_study', 'other'],
      description: 'planting/seeding μόνο αν η φύτευση/σπορά ΕΧΕΙ ΓΙΝΕΙ. Έγκριση μελλοντικής εθελοντικής αναδάσωσης = volunteer_reforestation_approval.',
    },
    summary: { type: 'STRING', description: 'Περίληψη 1-2 προτάσεων στα ελληνικά' },
    organization: N({ type: 'STRING', description: 'Φορέας/ομάδα που φύτεψε ή θα φυτέψει, ή στην οποία παραχωρείται η έκταση' }),
    placeName: N({ type: 'STRING', description: 'Τοπωνύμιο/θέση' }),
    municipality: N({ type: 'STRING' }),
    statedAreaSquareMeters: N({ type: 'NUMBER', description: 'Εμβαδόν όπως δηλώνεται στο κείμενο, σε τ.μ. (1 στρέμμα = 1000 τ.μ.)' }),
    decisionDate: N({ type: 'STRING', description: 'Ημερομηνία της απόφασης/του γεγονότος, YYYY-MM-DD' }),
    polygons: {
      type: 'ARRAY',
      description: 'Κάθε πίνακας συντεταγμένων ΕΓΣΑ87 του εγγράφου (και μέσα σε σκαναρισμένα τοπογραφικά), με τις τιμές ΑΚΡΙΒΩΣ όπως γράφονται. Κενό αν δεν υπάρχουν.',
      items: {
        type: 'OBJECT',
        properties: {
          label: { type: 'STRING' },
          vertices: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, x: { type: 'NUMBER' }, y: { type: 'NUMBER' } }, required: ['id', 'x', 'y'] } },
        },
        required: ['label', 'vertices'],
      },
    },
    boundarySource: { type: 'STRING', enum: ['coordinate_table', 'map_only', 'referenced_not_attached', 'none'] },
    nextStep: { type: 'STRING', description: 'Τι πρέπει να κάνει ο διαχειριστής, συγκεκριμένα (π.χ. να ζητήσει το ψηφιακό περίγραμμα από την υπηρεσία, αναφέροντας τον αριθμό του εγγράφου που το περιέχει)' },
  },
  required: ['relevant', 'category', 'summary', 'polygons', 'boundarySource', 'nextStep'],
};

export function extractionPrompt(): string {
  return `Είσαι βοηθός σε εφαρμογή που καταγράφει αναδασώσεις στην περιοχή «${region.name}»
(δήμοι: ${region.municipalities.join(', ')}). Διάβασε ολόκληρο το έγγραφο (και τυχόν σκαναρισμένα τοπογραφικά)
και συμπλήρωσε το JSON. Αν υπάρχουν πίνακες συντεταγμένων ΕΓΣΑ87, μετέγραψε ΟΛΕΣ τις κορυφές με ακρίβεια,
ένα πολύγωνο ανά πίνακα. Οι ελληνικοί αριθμοί χρησιμοποιούν κόμμα για δεκαδικά.`;
}
