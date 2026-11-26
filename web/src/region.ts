import data from '../../region.json';

/** Ρυθμίσεις περιοχής από το region.json της ρίζας (ενσωματώνονται στο build). */
export interface RegionConfig {
  name: string;
  description: string;
  intro: string;
  forestService: string;
  map: { center: { lat: number; lng: number }; zoom: number };
  municipalities: string[];
  fire: { date: string };
}

export const region = data as unknown as RegionConfig;
