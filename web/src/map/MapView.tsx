import { APIProvider, Map, useMap } from '@vis.gl/react-google-maps';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import { useEffect, useRef, useState } from 'react';
import { region } from '../region';
import type { Area } from '../types';
import { createMapType, getBasemap } from './basemaps';
import { createHatchOverlay, type HatchOverlay } from './hatch';
import { toFeatureCollection, verificationState, type PolygonFeature } from './geo';

export const STATUS_COLORS = { planted: '#2e7d32', committed: '#ef8f00', unassigned: '#5c6bc0' } as const;
export const FIRE_COLOR = '#d84315';
/** Παλαιότερες πυρκαγιές, και η δεύτερη ρίγα («\») όπου η γη κάηκε πολλές φορές. */
export const OLD_FIRE_COLOR = '#6d4c41';
export const UNCOVERED_COLOR = '#1565c0';

export interface FireLayerData {
  id: string;
  year: number | null;
  latest: boolean;
  data: FeatureCollection;
}

export interface DrawingState {
  mode: 'polygon' | 'point';
  initial: Geometry | null;
}

interface Props {
  areas: Area[];
  fireLayers: FireLayerData[];
  uncovered: PolygonFeature | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  basemap: string;
  month: string;
  drawing: DrawingState | null;
  onDrawingChange: (g: Geometry | null) => void;
}

const API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

export function MapView(props: Props) {
  const attribution = getBasemap(props.basemap).attribution;
  return (
    <div className="map-wrap">
      <APIProvider apiKey={API_KEY} language="el" region="GR">
        <Map
          defaultCenter={region.map.center}
          defaultZoom={region.map.zoom}
          gestureHandling="greedy"
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl={false}
          clickableIcons={false}
          className="map"
        >
          <Basemaps basemap={props.basemap} month={props.month} />
          <FireLayers layers={props.fireLayers} skipFit={!!props.selectedId} />
          <UncoveredLayer feature={props.uncovered} />
          <AreasLayer areas={props.areas} selectedId={props.selectedId} onSelect={props.onSelect} disabled={!!props.drawing} />
          {props.drawing && <DrawingTool state={props.drawing} onChange={props.onDrawingChange} />}
        </Map>
      </APIProvider>
      {attribution && <div className="map-attribution">{attribution}</div>}
      {!API_KEY && <div className="map-warning">Λείπει το VITE_GOOGLE_MAPS_API_KEY — ο χάρτης λειτουργεί σε λειτουργία ανάπτυξης.</div>}
    </div>
  );
}

function Basemaps({ basemap, month }: { basemap: string; month: string }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const b = getBasemap(basemap);
    if (b.google) {
      map.setMapTypeId(b.id);
      return;
    }
    // Τα χρονολογημένα υπόβαθρα παίρνουν νέο id ανά μήνα ώστε να ξαναφορτώνονται τα πλακίδια
    const typeId = b.dated ? `${b.id}-${month}` : b.id;
    if (!map.mapTypes.get(typeId)) map.mapTypes.set(typeId, createMapType(b, month));
    map.setMapTypeId(typeId);
  }, [map, basemap, month]);
  return null;
}

function forEachPosition(g: Geometry, fn: (p: Position) => void) {
  switch (g.type) {
    case 'Point': fn(g.coordinates); break;
    case 'MultiPoint': case 'LineString': g.coordinates.forEach(fn); break;
    case 'Polygon': case 'MultiLineString': g.coordinates.flat().forEach(fn); break;
    case 'MultiPolygon': g.coordinates.flat(2).forEach(fn); break;
    case 'GeometryCollection': g.geometries.forEach((x) => forEachPosition(x, fn)); break;
  }
}

export function boundsOf(geoms: Geometry[]): google.maps.LatLngBounds | null {
  const b = new google.maps.LatLngBounds();
  let any = false;
  geoms.forEach((g) => forEachPosition(g, ([lng, lat]) => { b.extend({ lat, lng }); any = true; }));
  return any ? b : null;
}

/** Δημιουργεί ένα google.maps.Data που ζει όσο το component. */
function useDataLayer(): google.maps.Data | null {
  const map = useMap();
  const [layer, setLayer] = useState<google.maps.Data | null>(null);
  useEffect(() => {
    if (!map) return;
    const l = new google.maps.Data({ map });
    setLayer(l);
    return () => {
      l.setMap(null);
      setLayer(null);
    };
  }, [map]);
  return layer;
}

function useHatchOverlay(): HatchOverlay | null {
  const map = useMap();
  const [overlay, setOverlay] = useState<HatchOverlay | null>(null);
  useEffect(() => {
    if (!map) return;
    const o = createHatchOverlay(OLD_FIRE_COLOR);
    o.setMap(map);
    setOverlay(o);
    return () => {
      o.setMap(null);
      setOverlay(null);
    };
  }, [map]);
  return overlay;
}

function replaceFeatures(layer: google.maps.Data, fc: FeatureCollection | null) {
  layer.forEach((f) => layer.remove(f));
  if (fc) layer.addGeoJson(fc);
}

function FireLayers({ layers, skipFit }: { layers: FireLayerData[]; skipFit: boolean }) {
  const map = useMap();
  const layer = useDataLayer();
  const hatch = useHatchOverlay();
  const fitted = useRef(false);
  useEffect(() => {
    // Γέμισμα με ρίγες, από την παλαιότερη πυρκαγιά προς τη νεότερη
    hatch?.setLayers([...layers].reverse().map((l) => ({ data: l.data, color: l.latest ? FIRE_COLOR : OLD_FIRE_COLOR })));
  }, [hatch, layers]);
  useEffect(() => {
    if (!layer) return;
    layer.forEach((f) => layer.remove(f));
    for (const l of layers) {
      layer.addGeoJson({ ...l.data, features: l.data.features.map((f) => ({ ...f, properties: { ...f.properties, latest: l.latest } })) });
    }
    layer.setStyle((f) => {
      const latest = f.getProperty('latest') === true;
      return {
        clickable: false,
        fillOpacity: 0, // το γέμισμα το κάνει το HatchOverlay
        strokeColor: latest ? '#bf360c' : '#4e342e',
        strokeWeight: 1,
        zIndex: 1,
      };
    });
    const latest = layers.find((l) => l.latest);
    if (map && latest && !fitted.current) {
      fitted.current = true;
      const b = boundsOf(latest.data.features.map((f) => f.geometry));
      if (b && !skipFit) map.fitBounds(b, 24);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer, layers, map]);
  return null;
}

function UncoveredLayer({ feature }: { feature: PolygonFeature | null }) {
  const layer = useDataLayer();
  useEffect(() => {
    if (!layer) return;
    replaceFeatures(layer, feature ? { type: 'FeatureCollection', features: [feature] } : null);
    layer.setStyle({ clickable: false, fillColor: UNCOVERED_COLOR, fillOpacity: 0.2, strokeWeight: 0, zIndex: 2 });
  }, [layer, feature]);
  return null;
}

function AreasLayer({ areas, selectedId, onSelect, disabled }: {
  areas: Area[]; selectedId: string | null; onSelect: (id: string) => void; disabled: boolean;
}) {
  const map = useMap();
  const layer = useDataLayer();
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!layer) return;
    replaceFeatures(layer, toFeatureCollection(areas.map((a) => ({
      id: a.id,
      geom: a.geom,
      props: { status: a.summary?.status ?? 'unassigned', verification: verificationState(a), name: a.name },
    }))));
  }, [layer, areas]);

  useEffect(() => {
    if (!layer) return;
    layer.setStyle((f) => {
      const status = f.getProperty('status') as keyof typeof STATUS_COLORS;
      const v = f.getProperty('verification') as string;
      const selected = f.getId() === selectedId;
      const verified = v === 'recent';
      const color = STATUS_COLORS[status] ?? STATUS_COLORS.unassigned;
      const stroke = v === 'failed' ? '#c62828' : selected ? '#111' : color;
      return {
        clickable: !disabled,
        title: f.getProperty('name') as string,
        fillColor: color,
        fillOpacity: verified ? 0.5 : 0.22,
        strokeColor: stroke,
        strokeWeight: selected ? 4 : verified ? 2.5 : 1.5,
        zIndex: selected ? 5 : 3,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: selected ? 11 : 8,
          fillColor: color,
          fillOpacity: verified ? 1 : 0.55,
          strokeColor: stroke === color ? '#ffffff' : stroke,
          strokeWeight: selected ? 3 : 2,
        },
      };
    });
  }, [layer, selectedId, disabled]);

  useEffect(() => {
    if (!layer) return;
    const l = layer.addListener('click', (e: google.maps.Data.MouseEvent) => onSelectRef.current(String(e.feature.getId())));
    return () => l.remove();
  }, [layer]);

  // Zoom στην επιλεγμένη έκταση μία φορά ανά επιλογή — και όταν ο σύνδεσμος ανοίγει πριν φορτώσουν οι εκτάσεις
  const zoomedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !selectedId || zoomedFor.current === selectedId) return;
    const a = areas.find((x) => x.id === selectedId);
    if (!a) return;
    zoomedFor.current = selectedId;
    if (a.geom.type === 'Point') {
      map.panTo({ lat: a.geom.coordinates[1], lng: a.geom.coordinates[0] });
      if ((map.getZoom() ?? 0) < 15) map.setZoom(15);
    } else {
      const b = boundsOf([a.geom]);
      if (b) map.fitBounds(b, 80);
    }
  }, [map, selectedId, areas]);
  useEffect(() => {
    if (!selectedId) zoomedFor.current = null;
  }, [selectedId]);
  return null;
}

/**
 * Σχεδίαση: κλικ στον χάρτη προσθέτει κορυφή (ή ορίζει σημείο). Οι κορυφές σέρνονται,
 * δεξί κλικ σε κορυφή τη διαγράφει.
 */
function DrawingTool({ state, onChange }: { state: DrawingState; onChange: (g: Geometry | null) => void }) {
  const map = useMap();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!map) return;
    map.setOptions({ draggableCursor: 'crosshair' });
    const listeners: google.maps.MapsEventListener[] = [];
    let cleanup: () => void;

    if (state.mode === 'polygon') {
      const initial = state.initial?.type === 'Polygon' ? state.initial.coordinates[0].slice(0, -1) : [];
      const polygon = new google.maps.Polygon({
        map, editable: true, paths: initial.map(([lng, lat]) => ({ lat, lng })),
        strokeColor: '#111', strokeWeight: 2, fillColor: '#ffeb3b', fillOpacity: 0.3, zIndex: 10,
      });
      const path = polygon.getPath();
      if (state.initial?.type === 'Polygon') {
        const b = boundsOf([state.initial]);
        if (b) map.fitBounds(b, 80);
      }
      const emit = () => {
        const pts = path.getArray().map((p) => [p.lng(), p.lat()]);
        onChangeRef.current(pts.length >= 3 ? { type: 'Polygon', coordinates: [[...pts, pts[0]]] } : null);
      };
      listeners.push(
        map.addListener('click', (e: google.maps.MapMouseEvent) => e.latLng && path.push(e.latLng)),
        polygon.addListener('rightclick', (e: google.maps.PolyMouseEvent) => e.vertex != null && path.removeAt(e.vertex)),
        path.addListener('insert_at', emit), path.addListener('set_at', emit), path.addListener('remove_at', emit),
      );
      cleanup = () => polygon.setMap(null);
    } else {
      const marker = new google.maps.Data({ map });
      marker.setStyle({ draggable: true, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: '#ffeb3b', fillOpacity: 1, strokeColor: '#111', strokeWeight: 2 } });
      const set = (ll: google.maps.LatLng) => {
        marker.forEach((f) => marker.remove(f));
        marker.add({ geometry: ll });
        onChangeRef.current({ type: 'Point', coordinates: [ll.lng(), ll.lat()] });
      };
      if (state.initial?.type === 'Point') {
        const [lng, lat] = state.initial.coordinates;
        marker.add({ geometry: new google.maps.LatLng(lat, lng) });
      }
      listeners.push(
        map.addListener('click', (e: google.maps.MapMouseEvent) => e.latLng && set(e.latLng)),
        marker.addListener('setgeometry', (e: google.maps.Data.SetGeometryEvent) => {
          const p = (e.newGeometry as google.maps.Data.Point).get();
          onChangeRef.current({ type: 'Point', coordinates: [p.lng(), p.lat()] });
        }),
      );
      cleanup = () => marker.setMap(null);
    }
    return () => {
      listeners.forEach((l) => l.remove());
      cleanup();
      map.setOptions({ draggableCursor: null });
    };
    // Ξεκινά από την αρχή μόνο αν αλλάξει η λειτουργία ή η αρχική γεωμετρία
  }, [map, state]);
  return null;
}

