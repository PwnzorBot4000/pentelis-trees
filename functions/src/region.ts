import { readFileSync } from 'node:fs';

/** Οι ρυθμίσεις περιοχής από το region.json της ρίζας (αντιγράφεται στο lib/ κατά το build). */
export interface RegionConfig {
  name: string;
  forestService: string;
  reforestationDirectorate: string;
  municipalities: string[];
  bbox: [minLon: number, minLat: number, maxLon: number, maxLat: number];
  fire: { date: string; name: string };
  monitor: {
    diavgeia: {
      enabled: boolean;
      searchTerms: string[];
      units?: { uid: string; label: string; requirePlace: boolean }[];
      placeKeywords: string[];
      alwaysInclude: string[];
    };
    feeds: string[];
  };
}

export const region: RegionConfig = JSON.parse(readFileSync(new URL('./region.json', import.meta.url), 'utf8'));
