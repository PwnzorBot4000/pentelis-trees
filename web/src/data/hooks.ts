import {
  collection, doc, onSnapshot, orderBy, query, where, type QueryConstraint,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { useEffect, useState } from 'react';
import { db, storage } from '../firebase';
import type { Area, AreaDoc, AreaEvent, Layer, Submission, Task } from '../types';

function useCollection<T>(path: string | null, constraints: QueryConstraint[], map: (id: string, data: any) => T | null, deps: unknown[]) {
  const [items, setItems] = useState<T[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!path) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    return onSnapshot(
      query(collection(db, path), ...constraints),
      (snap) => {
        setItems(snap.docs.map((d) => map(d.id, d.data())).filter((x): x is T => x !== null));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return { items, error, loading };
}

export function useAreas() {
  return useCollection<Area>('areas', [], (id, data: AreaDoc) => {
    try {
      return { ...data, id, geom: JSON.parse(data.geometry) };
    } catch {
      console.warn('Μη έγκυρη γεωμετρία στην έκταση', id);
      return null;
    }
  }, []);
}

export function useAreaEvents(areaId: string | null) {
  return useCollection<AreaEvent>(
    areaId ? `areas/${areaId}/events` : null,
    [orderBy('date', 'desc')],
    (id, data) => ({ ...data, id }),
    [],
  );
}

export function useLayers() {
  return useCollection<Layer>('layers', [], (id, data) => ({ ...data, id }), []);
}

export function useTasks(showClosed: boolean, enabled: boolean) {
  return useCollection<Task>(
    enabled ? 'tasks' : null,
    showClosed ? [orderBy('createdAt', 'desc')] : [where('status', '==', 'open'), orderBy('createdAt', 'desc')],
    (id, data) => ({ ...data, id }),
    [showClosed],
  );
}

export function useSubmissions(status: Submission['status'], enabled: boolean) {
  return useCollection<Submission>(
    enabled ? 'submissions' : null,
    [where('status', '==', status), orderBy('createdAt', 'desc')],
    (id, data) => ({ ...data, id }),
    [status],
  );
}

export function useDoc<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!path) return;
    return onSnapshot(doc(db, path), (snap) => setData((snap.data() as T) ?? null));
  }, [path]);
  return data;
}

const urlCache = new Map<string, Promise<string>>();
export function useStorageUrl(path: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    if (!urlCache.has(path)) urlCache.set(path, getDownloadURL(ref(storage, path)));
    urlCache.get(path)!.then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [path]);
  return url;
}

export async function storageUrl(path: string): Promise<string> {
  if (!urlCache.has(path)) urlCache.set(path, getDownloadURL(ref(storage, path)));
  return urlCache.get(path)!;
}
