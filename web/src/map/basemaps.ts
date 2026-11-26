/**
 * Υπόβαθρα του χάρτη. Τα υπόβαθρα της Google χρησιμοποιούνται μόνο για προβολή: οι όροι χρήσης
 * του Google Maps Platform απαγορεύουν τη δημιουργία γεωδεδομένων πάνω τους, γι' αυτό η σχεδίαση
 * πολυγώνων γίνεται πάνω σε υπόβαθρα με `allowDrawing: true`.
 */

export interface Basemap {
  id: string;
  label: string;
  google?: boolean;
  allowDrawing: boolean;
  attribution: string;
  /** Δείχνει επιλογή μήνα (π.χ. Sentinel-2 ανά ημερομηνία) */
  dated?: boolean;
  maxZoom?: number;
  tileUrl?: (x: number, y: number, z: number, month: string) => string;
}

function tileToLonLat(x: number, y: number, z: number): [number, number] {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lon, lat];
}

function tileBBox4326(x: number, y: number, z: number): string {
  const [minLon, maxLat] = tileToLonLat(x, y, z);
  const [maxLon, minLat] = tileToLonLat(x + 1, y + 1, z);
  return `${minLon},${minLat},${maxLon},${maxLat}`;
}

function tileBBox3857(x: number, y: number, z: number): string {
  const size = (2 * Math.PI * 6378137) / 2 ** z;
  const origin = Math.PI * 6378137;
  return `${x * size - origin},${origin - (y + 1) * size},${(x + 1) * size - origin},${origin - y * size}`;
}

function monthRange(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-01/${month}-${String(last).padStart(2, '0')}`;
}

const cdseInstance = import.meta.env.VITE_CDSE_INSTANCE_ID as string | undefined;
const cdseLayer = (import.meta.env.VITE_CDSE_LAYER as string | undefined) || 'TRUE_COLOR';

export const BASEMAPS: Basemap[] = [
  { id: 'hybrid', label: 'Google δορυφόρος', google: true, allowDrawing: false, attribution: '' },
  { id: 'roadmap', label: 'Google χάρτης', google: true, allowDrawing: false, attribution: '' },
  { id: 'terrain', label: 'Google ανάγλυφο', google: true, allowDrawing: false, attribution: '' },
  {
    id: 'ktimatologio',
    label: 'Κτηματολόγιο (ορθοφωτογραφίες)',
    allowDrawing: true,
    attribution: 'Ορθοφωτογραφίες © Ελληνικό Κτηματολόγιο',
    maxZoom: 19,
    tileUrl: (x, y, z) =>
      'https://gis.ktimanet.gr/wms/wmsopen/wmsserver.aspx?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap' +
      `&LAYERS=BASEMAP&STYLES=&SRS=EPSG:4326&BBOX=${tileBBox4326(x, y, z)}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg`,
  },
  {
    id: 'esri',
    label: 'Esri World Imagery',
    allowDrawing: false,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
    tileUrl: (x, y, z) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  },
  {
    id: 's2cloudless',
    label: 'Sentinel-2 χωρίς νέφη (2023)',
    allowDrawing: true,
    attribution: 'Sentinel-2 cloudless – s2maps.eu by EOX (Copernicus Sentinel data 2023), CC BY-NC-SA 4.0',
    maxZoom: 16,
    tileUrl: (x, y, z) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/${z}/${y}/${x}.jpg`,
  },
  ...(cdseInstance
    ? [
        {
          id: 'sentinel-dated',
          label: 'Sentinel-2 ανά μήνα (Copernicus)',
          allowDrawing: true,
          dated: true,
          attribution: 'Contains modified Copernicus Sentinel data, processed by Copernicus Data Space Ecosystem',
          maxZoom: 16,
          tileUrl: (x: number, y: number, z: number, month: string) =>
            `https://sh.dataspace.copernicus.eu/ogc/wms/${cdseInstance}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap` +
            `&LAYERS=${cdseLayer}&CRS=EPSG:3857&BBOX=${tileBBox3857(x, y, z)}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg` +
            `&TIME=${monthRange(month)}&MAXCC=30&PRIORITY=leastCC`,
        } satisfies Basemap,
      ]
    : []),
];

export const DEFAULT_DRAWING_BASEMAP = 'ktimatologio';

export function getBasemap(id: string): Basemap {
  return BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
}

/** Δημιουργεί τον google.maps.ImageMapType για ένα μη-Google υπόβαθρο. */
export function createMapType(b: Basemap, month: string): google.maps.ImageMapType {
  return new google.maps.ImageMapType({
    name: b.label,
    tileSize: new google.maps.Size(256, 256),
    maxZoom: b.maxZoom ?? 19,
    getTileUrl: (coord, zoom) => {
      const n = 2 ** zoom;
      const x = ((coord.x % n) + n) % n;
      if (coord.y < 0 || coord.y >= n) return null;
      return b.tileUrl!(x, coord.y, zoom, month);
    },
  });
}
