import type { Geometry } from 'geojson';
import { feature as turfFeature } from '@turf/turf';
import { useMemo, useState } from 'react';
import { useAuth } from './auth';
import { AreaDetail } from './components/AreaDetail';
import { AreaForm } from './components/AreaForm';
import { Overview, type Filters } from './components/Overview';
import { SubmissionForm } from './components/SubmissionForm';
import { useAreas, useLayers, useSubmissions, useTasks } from './data/hooks';
import { useLayerGeoJson } from './data/layers';
import { BASEMAPS, DEFAULT_DRAWING_BASEMAP, getBasemap } from './map/basemaps';
import { computeCoverage, isPolygonal, unionAll, verificationState, type PolygonFeature } from './map/geo';
import { MapView, type DrawingState, type FireLayerData } from './map/MapView';
import { SettingsPage } from './pages/SettingsPage';
import { SubmissionsPage } from './pages/SubmissionsPage';
import { TasksPage } from './pages/TasksPage';
import { region } from './region';
import { href, navigate, useRoute } from './route';
import type { AreaDraft } from './types';

type Panel = { kind: 'overview' } | { kind: 'new-area'; draft?: AreaDraft } | { kind: 'edit-area'; id: string } | { kind: 'submit'; areaId: string | null };

function lastMonth(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function App() {
  const { user, isAdmin, ready, signIn, signOut } = useAuth();
  const route = useRoute();
  const { items: areas, error: areasError } = useAreas();
  const { items: layers } = useLayers();
  const openTasks = useTasks(false, isAdmin).items.length;
  const pendingSubs = useSubmissions('pending', isAdmin).items.length;

  const [basemap, setBasemap] = useState('hybrid');
  const [month, setMonth] = useState(lastMonth);
  const [panel, setPanel] = useState<Panel>({ kind: 'overview' });
  const [drawing, setDrawing] = useState<DrawingState | null>(null);
  const [drawn, setDrawn] = useState<Geometry | null>(null);
  const [basemapBeforeDrawing, setBasemapBeforeDrawing] = useState<string | null>(null);
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<Filters>({
    statuses: new Set(['planted', 'committed', 'unassigned']),
    verification: new Set(['recent', 'stale', 'never', 'failed']),
    organization: '',
    showUncovered: true,
  });

  // --- Επίπεδα πυρκαγιών -------------------------------------------------
  const fireLayers = useMemo(() => layers.filter((l) => l.kind === 'fire').sort((a, b) => (b.year ?? 0) - (a.year ?? 0)), [layers]);
  const latestFireId = fireLayers[0]?.id ?? null;
  const layerData = useLayerGeoJson(fireLayers);
  const visibleFireData: FireLayerData[] = fireLayers
    .filter((l) => layerData[l.id] && !hiddenLayers.has(l.id))
    .map((l) => ({ id: l.id, year: l.year, latest: l.id === latestFireId, data: layerData[l.id] }));

  const latestFire = useMemo(() => {
    const fc = latestFireId ? layerData[latestFireId] : null;
    if (!fc) return null;
    return unionAll(fc.features.filter((f) => f.geometry && isPolygonal(f.geometry)).map((f) => turfFeature(f.geometry) as PolygonFeature));
  }, [latestFireId, layerData]);
  const coverage = useMemo(() => computeCoverage(latestFire, areas), [latestFire, areas]);

  // --- Φίλτρα ---------------------------------------------------------------
  const organizations = useMemo(
    () => [...new Set(areas.flatMap((a) => a.summary?.organizations ?? []))].sort((a, b) => a.localeCompare(b, 'el')),
    [areas],
  );
  const visibleAreas = areas.filter((a) =>
    filters.statuses.has(a.summary?.status ?? 'unassigned') &&
    filters.verification.has(verificationState(a)) &&
    (!filters.organization || a.summary?.organizations.includes(filters.organization)),
  );

  const selectedId = route.page === 'map' ? route.areaId : null;
  const selected = areas.find((a) => a.id === selectedId) ?? null;

  // --- Σχεδίαση ---------------------------------------------------------------
  function startDrawing(state: DrawingState) {
    setDrawn(state.initial);
    setDrawing(state);
    if (!getBasemap(basemap).allowDrawing) {
      setBasemapBeforeDrawing(basemap);
      setBasemap(DEFAULT_DRAWING_BASEMAP);
    }
  }
  function stopDrawing() {
    setDrawing(null);
    if (basemapBeforeDrawing) setBasemap(basemapBeforeDrawing);
    setBasemapBeforeDrawing(null);
  }
  function closePanel() {
    stopDrawing();
    setDrawn(null);
    setPanel({ kind: 'overview' });
  }

  const nav = (
    <header className="topbar">
      <a className="brand" href={href({ page: 'map' })} onClick={closePanel}>
        <img src="/favicon.svg" alt="" width={22} height={22} />
        <span>{region.name}</span>
      </a>
      <nav>
        <a className={route.page === 'map' ? 'active' : ''} href={href({ page: 'map' })}>Χάρτης</a>
        {isAdmin && (
          <>
            <a className={route.page === 'tasks' ? 'active' : ''} href={href({ page: 'tasks' })}>
              Λίστα δράσεων{openTasks > 0 && <span className="count">{openTasks}</span>}
            </a>
            <a className={route.page === 'submissions' ? 'active' : ''} href={href({ page: 'submissions' })}>
              Αναφορές{pendingSubs > 0 && <span className="count">{pendingSubs}</span>}
            </a>
            <a className={route.page === 'settings' ? 'active' : ''} href={href({ page: 'settings' })}>Ρυθμίσεις</a>
          </>
        )}
      </nav>
      <div className="auth">
        {!ready ? null : user ? (
          <>
            <span className="who" title={user.email ?? ''}>{user.displayName ?? user.email}{isAdmin && ' · διαχειριστής'}</span>
            <button className="link" onClick={() => signOut()}>Αποσύνδεση</button>
          </>
        ) : (
          <button onClick={() => signIn().catch((e) => alert(e.message))}>Σύνδεση</button>
        )}
      </div>
    </header>
  );

  if (route.page !== 'map') {
    return (
      <div className="app">
        {nav}
        <main className="page">
          {!isAdmin ? (
            <p className="muted">Η σελίδα είναι διαθέσιμη μόνο σε διαχειριστές.</p>
          ) : route.page === 'tasks' ? (
            <TasksPage
              areas={areas}
              onPropose={(draft) => {
                setPanel({ kind: 'new-area', draft });
                // Τα όρια του AI εμφανίζονται επεξεργάσιμα στον χάρτη πριν την αποθήκευση
                if (draft.geometry?.type === 'Polygon') startDrawing({ mode: 'polygon', initial: draft.geometry });
                else setDrawn(draft.geometry);
                navigate({ page: 'map' });
              }}
            />
          ) : route.page === 'submissions' ? (
            <SubmissionsPage areas={areas} />
          ) : (
            <SettingsPage layers={layers} />
          )}
        </main>
      </div>
    );
  }

  let side;
  if (panel.kind === 'new-area' || panel.kind === 'edit-area') {
    const editing = panel.kind === 'edit-area' ? areas.find((a) => a.id === panel.id) ?? null : null;
    side = (
      <AreaForm
        area={editing}
        draft={panel.kind === 'new-area' ? panel.draft ?? null : null}
        drawn={drawn}
        drawingMode={drawing?.mode ?? null}
        onStartDrawing={(mode, initial) => startDrawing({ mode, initial })}
        onStopDrawing={stopDrawing}
        onSetGeometry={setDrawn}
        onDone={(id) => {
          closePanel();
          if (id) navigate({ areaId: id });
        }}
      />
    );
  } else if (panel.kind === 'submit') {
    side = (
      <SubmissionForm
        areas={areas}
        areaId={panel.areaId}
        pickedLocation={drawn?.type === 'Point' ? drawn : null}
        picking={drawing?.mode === 'point'}
        onPickLocation={() => startDrawing({ mode: 'point', initial: drawn })}
        onStopPicking={stopDrawing}
        onDone={closePanel}
      />
    );
  } else if (selected) {
    side = (
      <AreaDetail
        area={selected}
        onBack={() => navigate({ page: 'map' })}
        onEdit={() => setPanel({ kind: 'edit-area', id: selected.id })}
        onReport={() => setPanel({ kind: 'submit', areaId: selected.id })}
      />
    );
  } else {
    side = (
      <Overview
        areas={visibleAreas}
        totalAreas={areas.length}
        error={areasError}
        coverage={coverage}
        hasFire={!!latestFire}
        organizations={organizations}
        filters={filters}
        onFilters={setFilters}
        fireLayers={fireLayers}
        hiddenLayers={hiddenLayers}
        onToggleLayer={(id) => setHiddenLayers((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id); else n.add(id);
          return n;
        })}
        onNewArea={() => setPanel({ kind: 'new-area' })}
        onReport={() => setPanel({ kind: 'submit', areaId: null })}
      />
    );
  }

  return (
    <div className="app">
      {nav}
      <div className="layout">
        <aside className="sidebar">{side}</aside>
        <section className="map-section">
          <MapView
            areas={visibleAreas}
            fireLayers={visibleFireData}
            uncovered={filters.showUncovered ? coverage.uncovered : null}
            selectedId={selectedId}
            onSelect={(id) => navigate({ areaId: id })}
            basemap={basemap}
            month={month}
            drawing={drawing}
            onDrawingChange={setDrawn}
          />
          <BasemapPicker basemap={basemap} month={month} drawing={!!drawing} onBasemap={setBasemap} onMonth={setMonth} />
        </section>
      </div>
    </div>
  );
}


function BasemapPicker({ basemap, month, drawing, onBasemap, onMonth }: {
  basemap: string; month: string; drawing: boolean; onBasemap: (id: string) => void; onMonth: (m: string) => void;
}) {
  const current = getBasemap(basemap);
  return (
    <div className="basemap-picker">
      <select value={basemap} onChange={(e) => onBasemap(e.target.value)} aria-label="Υπόβαθρο">
        {BASEMAPS.map((b) => (
          <option key={b.id} value={b.id} disabled={drawing && !b.allowDrawing}>
            {b.label}{drawing && !b.allowDrawing ? ' (όχι για σχεδίαση)' : ''}
          </option>
        ))}
      </select>
      {current.dated && (
        <input type="month" value={month} min="2017-01" onChange={(e) => e.target.value && onMonth(e.target.value)} aria-label="Μήνας εικόνας" />
      )}
    </div>
  );
}
