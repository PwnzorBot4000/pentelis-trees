/**
 * Καμένες εκτάσεις από το EFFIS (Copernicus). Το WFS 1.0.0 δέχεται bbox σε lon,lat αλλά
 * επιστρέφει συντεταγμένες lat,lon — τις αντιστρέφουμε και ελέγχουμε ότι πέφτουν στο bbox.
 */
import { region } from './region.js';

export type BBox = [minLon: number, minLat: number, maxLon: number, maxLat: number];
type Position = number[];
type Geometry = { type: 'Polygon'; coordinates: Position[][] } | { type: 'MultiPolygon'; coordinates: Position[][][] };

export interface BurntFeature {
  type: 'Feature';
  properties: { effisId: string; fireDate: string; finalDate: string; areaHa: number; commune: string; province: string };
  geometry: Geometry;
}

export const REGION_BBOX: BBox = region.bbox;

function mapPositions(g: Geometry, fn: (p: Position) => Position): Geometry {
  return g.type === 'Polygon'
    ? { type: 'Polygon', coordinates: g.coordinates.map((r) => r.map(fn)) }
    : { type: 'MultiPolygon', coordinates: g.coordinates.map((poly) => poly.map((r) => r.map(fn))) };
}

function firstPosition(g: Geometry): Position {
  return g.type === 'Polygon' ? g.coordinates[0][0] : g.coordinates[0][0][0];
}

const inBBox = ([lon, lat]: Position, b: BBox) => lon >= b[0] - 1 && lon <= b[2] + 1 && lat >= b[1] - 1 && lat <= b[3] + 1;

export async function fetchEffisBurntAreas(year: number, bbox: BBox = REGION_BBOX, minAreaHa = 0): Promise<BurntFeature[]> {
  if (!Number.isInteger(year) || year < 2016 || year > 2100) throw new Error('Μη έγκυρο έτος (διαθέσιμα από 2016)');
  const url =
    'https://maps.effis.emergency.copernicus.eu/effis?service=WFS&version=1.0.0&request=GetFeature' +
    `&typename=ms:modis.ba.poly.${year}&bbox=${bbox.join(',')}&outputFormat=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`EFFIS HTTP ${res.status}`);
  const fc = (await res.json()) as { features?: { properties: Record<string, string>; geometry: Geometry }[] };

  return (fc.features ?? [])
    .filter((f) => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    .map((f) => {
      let geometry = f.geometry;
      if (!inBBox(firstPosition(geometry), bbox)) {
        geometry = mapPositions(geometry, ([a, b]) => [b, a]);
        if (!inBBox(firstPosition(geometry), bbox)) throw new Error('Απρόσμενη σειρά συντεταγμένων από EFFIS');
      }
      const p = f.properties;
      return {
        type: 'Feature' as const,
        properties: {
          effisId: String(p.id),
          fireDate: p.FIREDATE ?? '',
          finalDate: p.FINALDATE ?? '',
          areaHa: Number(p.AREA_HA ?? 0),
          commune: p.COMMUNE ?? '',
          province: p.PROVINCE ?? '',
        },
        geometry,
      };
    })
    .filter((f) => f.properties.areaHa >= minAreaHa)
    .sort((a, b) => b.properties.areaHa - a.properties.areaHa);
}
