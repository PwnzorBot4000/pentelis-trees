import { kml, gpx } from '@tmcw/togeojson';
import {
  area as turfArea, centroid, difference, featureCollection, feature as turfFeature, union,
} from '@turf/turf';
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from 'geojson';
import type { Area } from '../types';

export type PolygonFeature = Feature<Polygon | MultiPolygon>;

export const STREMMA_M2 = 1000;

export function formatStremmata(m2: number): string {
  return `${Math.round(m2 / STREMMA_M2).toLocaleString('el-GR')} στρ.`;
}

export function areaCenter(geom: Geometry): { lat: number; lng: number } {
  const [lng, lat] = centroid(turfFeature(geom)).geometry.coordinates;
  return { lat, lng };
}

export function isPolygonal(g: Geometry): g is Polygon | MultiPolygon {
  return g.type === 'Polygon' || g.type === 'MultiPolygon';
}

/** Εμβαδόν σε m² (0 για σημεία). */
export function geometryArea(g: Geometry): number {
  return isPolygonal(g) ? turfArea(turfFeature(g)) : 0;
}

/** Συγχωνεύει πολύγωνα σε ένα feature (ή null αν δεν υπάρχουν). */
export function unionAll(features: PolygonFeature[]): PolygonFeature | null {
  if (features.length === 0) return null;
  if (features.length === 1) return features[0];
  return union(featureCollection(features)) as PolygonFeature | null;
}

export interface Coverage {
  burnedM2: number;
  plantedM2: number;
  committedM2: number;
  /** Καμένο τμήμα χωρίς καταγεγραμμένη φύτευση ή δέσμευση */
  uncovered: PolygonFeature | null;
  uncoveredM2: number;
}

export function computeCoverage(fire: PolygonFeature | null, areas: Area[]): Coverage {
  const exact = areas.filter((a) => a.precision === 'exact' && isPolygonal(a.geom));
  const byStatus = (s: string) =>
    exact.filter((a) => a.summary?.status === s).map((a) => turfFeature(a.geom) as PolygonFeature);
  const planted = unionAll(byStatus('planted'));
  const committed = unionAll(byStatus('committed'));
  const covered = unionAll([planted, committed].filter((f): f is PolygonFeature => !!f));

  let uncovered: PolygonFeature | null = fire;
  if (fire && covered) uncovered = difference(featureCollection([fire, covered])) as PolygonFeature | null;
  return {
    burnedM2: fire ? turfArea(fire) : 0,
    plantedM2: planted ? turfArea(planted) : 0,
    committedM2: committed ? turfArea(committed) : 0,
    uncovered,
    uncoveredM2: uncovered ? turfArea(uncovered) : 0,
  };
}

export type VerificationState = 'recent' | 'stale' | 'never' | 'failed';
export const FRESH_MONTHS = 12;

export function verificationState(a: Area, now = new Date()): VerificationState {
  const v = a.summary?.lastVerification;
  if (!v) return 'never';
  if (v.outcome === 'failed') return 'failed';
  const d = new Date(v.date);
  const months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  return months < FRESH_MONTHS ? 'recent' : 'stale';
}

export const VERIFICATION_LABELS: Record<VerificationState, string> = {
  recent: `Επιβεβαιωμένη (τελευταίους ${FRESH_MONTHS} μήνες)`,
  stale: 'Παλιά επιβεβαίωση',
  never: 'Χωρίς οπτική επιβεβαίωση',
  failed: 'Αποτυχία (τα φυτά δεν βρέθηκαν)',
};

/** Μετατρέπει ανοιχτή διαδρομή GPS σε πολύγωνο (κλείνοντας το περίγραμμα). */
function lineToPolygon(coords: Position[]): Polygon | null {
  if (coords.length < 3) return null;
  const ring = [...coords];
  const [f, l] = [ring[0], ring[ring.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) ring.push(f);
  return { type: 'Polygon', coordinates: [ring.map(([x, y]) => [x, y])] };
}

function collectGeometries(fc: FeatureCollection<Geometry | null> | Feature<Geometry | null> | Geometry): Geometry[] {
  if (fc.type === 'FeatureCollection') return fc.features.flatMap((f) => (f.geometry ? collectGeometries(f.geometry) : []));
  if (fc.type === 'Feature') return fc.geometry ? collectGeometries(fc.geometry) : [];
  if (fc.type === 'GeometryCollection') return fc.geometries.flatMap(collectGeometries);
  return [fc];
}

/**
 * Διαβάζει GeoJSON, KML ή GPX και επιστρέφει μία γεωμετρία: πολύγωνο/πολυπολύγωνο,
 * ή σημείο αν το αρχείο έχει μόνο σημεία. Οι διαδρομές GPS κλείνουν σε πολύγωνο.
 */
export async function parseGeoFile(file: File): Promise<Geometry> {
  const text = await file.text();
  const name = file.name.toLowerCase();
  let data: FeatureCollection<Geometry | null> | Feature<Geometry | null> | Geometry;
  if (name.endsWith('.kml') || name.endsWith('.gpx')) {
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    data = name.endsWith('.kml') ? kml(xml) : gpx(xml);
  } else {
    data = JSON.parse(text);
  }

  const polys: Polygon[] = [];
  const points: Position[] = [];
  for (const g of collectGeometries(data)) {
    if (g.type === 'Polygon') polys.push(g);
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((c) => polys.push({ type: 'Polygon', coordinates: c }));
    else if (g.type === 'LineString') {
      const p = lineToPolygon(g.coordinates);
      if (p) polys.push(p);
    } else if (g.type === 'MultiLineString') {
      const p = lineToPolygon(g.coordinates.flat());
      if (p) polys.push(p);
    } else if (g.type === 'Point') points.push(g.coordinates);
  }
  // Αφαιρούμε υψόμετρο (3η συντεταγμένη) από KML/GPX
  const strip = (p: Polygon): Polygon => ({ type: 'Polygon', coordinates: p.coordinates.map((r) => r.map(([x, y]) => [x, y])) });
  if (polys.length === 1) return strip(polys[0]);
  if (polys.length > 1) return { type: 'MultiPolygon', coordinates: polys.map((p) => strip(p).coordinates) };
  if (points.length) return { type: 'Point', coordinates: [points[0][0], points[0][1]] };
  throw new Error('Το αρχείο δεν περιέχει πολύγωνο, διαδρομή ή σημείο');
}

export function toFeatureCollection(geoms: { id: string; geom: Geometry; props?: Record<string, unknown> }[]): FeatureCollection {
  return featureCollection(geoms.map(({ id, geom, props }) => ({ type: 'Feature', id, properties: { ...props }, geometry: geom })));
}
