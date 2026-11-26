import { useEffect, useState } from 'react';

export type Page = 'map' | 'tasks' | 'submissions' | 'settings';
export interface Route {
  page: Page;
  areaId: string | null;
}

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'area' && parts[1]) return { page: 'map', areaId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'tasks' || parts[0] === 'submissions' || parts[0] === 'settings') return { page: parts[0], areaId: null };
  return { page: 'map', areaId: null };
}

export function href(r: Partial<Route>): string {
  if (r.areaId) return `#/area/${encodeURIComponent(r.areaId)}`;
  return r.page && r.page !== 'map' ? `#/${r.page}` : '#/';
}

export function navigate(r: Partial<Route>) {
  window.location.hash = href(r);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
