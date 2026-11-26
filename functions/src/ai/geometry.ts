import proj4 from 'proj4';

// ΕΓΣΑ87 / Greek Grid
proj4.defs('EPSG:2100', '+proj=tmerc +lat_0=0 +lon_0=24 +k=0.9996 +x_0=500000 +y_0=0 +ellps=GRS80 +towgs84=-199.87,74.79,246.62,0,0,0,0 +units=m +no_defs');

export interface ExtractedPolygon {
  label: string;
  vertices: { id: string; x: number; y: number }[];
}

export interface PolygonCheck {
  label: string;
  vertexCount: number;
  areaM2: number;
  inRegion: boolean;
}

export interface GeometryValidation {
  polygons: PolygonCheck[];
  /** Δείκτης του πολυγώνου που προτείνεται ως όρια της έκτασης */
  chosen: number | null;
  /** GeoJSON Polygon σε WGS84, ως κείμενο (όπως και στις εκτάσεις) */
  geometry: string | null;
  /** Τα όρια συμφωνούν με το δηλωμένο εμβαδόν και πέφτουν στην περιοχή */
  verified: boolean;
  message: string;
}

type XY = [number, number];

/** Εμβαδόν στο επίπεδο της προβολής (ΕΓΣΑ87: σφάλμα κλίμακας < 0,1%). */
export function planarArea(pts: XY[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/** Οι κορυφές ως [x, y] ΕΓΣΑ87, αντιστρέφοντας αν το μοντέλο μπέρδεψε x/y. */
function normalize(p: ExtractedPolygon): XY[] {
  const pts = p.vertices.map((v) => [Number(v.x), Number(v.y)] as XY).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  // Στην Ελλάδα: x ≈ 100.000–1.000.000, y ≈ 3.800.000–4.700.000
  return pts.map(([x, y]) => (x > 1_000_000 && y < 1_000_000 ? [y, x] : [x, y]));
}

function toWgs84(pts: XY[]): number[][] {
  const ring = pts.map((p) => proj4('EPSG:2100', 'WGS84', p)).map(([lng, lat]) => [+lng.toFixed(7), +lat.toFixed(7)]);
  if (ring.length) ring.push(ring[0]);
  return ring;
}

const fmt = (m2: number) => `${Math.round(m2).toLocaleString('el-GR')} τ.μ.`;

/**
 * Ελέγχει τα πολύγωνα που εξήγαγε το μοντέλο: εμβαδόν έναντι του δηλωμένου (ανοχή 1%) και
 * θέση μέσα στην περιοχή. Ένα λάθος ψηφίο στη μεταγραφή αλλάζει σχεδόν πάντα το εμβαδόν.
 */
export function validatePolygons(
  polygons: ExtractedPolygon[],
  statedAreaM2: number | null | undefined,
  bbox: [number, number, number, number],
  tolerance = 0.01,
): GeometryValidation {
  const usable = polygons.map((p) => ({ p, pts: normalize(p) })).filter(({ pts }) => pts.length >= 3);
  if (!usable.length) return { polygons: [], chosen: null, geometry: null, verified: false, message: 'Δεν βρέθηκαν συντεταγμένες στο έγγραφο.' };

  const checks: PolygonCheck[] = usable.map(({ p, pts }) => {
    const [lng, lat] = proj4('EPSG:2100', 'WGS84', pts[0]);
    const m = 0.1; // περιθώριο σε μοίρες
    return {
      label: p.label,
      vertexCount: pts.length,
      areaM2: Math.round(planarArea(pts) * 10) / 10,
      inRegion: lng >= bbox[0] - m && lng <= bbox[2] + m && lat >= bbox[1] - m && lat <= bbox[3] + m,
    };
  });

  const stated = statedAreaM2 && statedAreaM2 > 0 ? statedAreaM2 : null;
  const matching = stated ? checks.findIndex((c) => Math.abs(c.areaM2 - stated) / stated <= tolerance) : -1;
  const largest = checks.reduce((best, c, i) => (c.areaM2 > checks[best].areaM2 ? i : best), 0);
  const chosen = matching >= 0 ? matching : largest;
  const c = checks[chosen];
  const geometry = JSON.stringify({ type: 'Polygon', coordinates: [toWgs84(usable[chosen].pts)] });

  let message: string;
  let verified = false;
  if (!c.inRegion) message = `Οι συντεταγμένες πέφτουν εκτός περιοχής — πιθανό λάθος ανάγνωσης. Ελέγξτε χειροκίνητα.`;
  else if (matching >= 0) {
    verified = true;
    message = `Τα όρια (${c.vertexCount} κορυφές, ${fmt(c.areaM2)}) συμφωνούν με το εμβαδόν της απόφασης (${fmt(stated!)}).`;
  } else if (stated) message = `Τα όρια (${fmt(c.areaM2)}) ΔΕΝ συμφωνούν με το εμβαδόν της απόφασης (${fmt(stated)}) — πιθανό λάθος ανάγνωσης. Ελέγξτε χειροκίνητα.`;
  else message = `Τα όρια (${c.vertexCount} κορυφές, ${fmt(c.areaM2)}) δεν μπορούν να ελεγχθούν: η απόφαση δεν αναφέρει εμβαδόν.`;
  return { polygons: checks, chosen, geometry, verified, message };
}
