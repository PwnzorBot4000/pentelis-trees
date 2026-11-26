import type { FeatureCollection } from 'geojson';
import { useEffect, useState } from 'react';
import type { Layer } from '../types';
import { storageUrl } from './hooks';

const cache = new Map<string, Promise<FeatureCollection>>();

function load(layer: Layer): Promise<FeatureCollection> {
  if (!cache.has(layer.id)) {
    cache.set(
      layer.id,
      storageUrl(layer.storagePath)
        .then((u) => fetch(u))
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<FeatureCollection>;
        })
        .catch((err) => {
          cache.delete(layer.id);
          throw err;
        }),
    );
  }
  return cache.get(layer.id)!;
}

/** Φορτώνει το GeoJSON των επιπέδων από το Storage. */
export function useLayerGeoJson(layers: Layer[]): Record<string, FeatureCollection> {
  const [data, setData] = useState<Record<string, FeatureCollection>>({});
  const key = layers.map((l) => l.id).join(',');
  useEffect(() => {
    let alive = true;
    for (const l of layers) {
      load(l)
        .then((fc) => alive && setData((d) => (d[l.id] ? d : { ...d, [l.id]: fc })))
        .catch((err) => console.warn('Αποτυχία φόρτωσης επιπέδου', l.name, err));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return data;
}
