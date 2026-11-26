import { collection, deleteDoc, doc, getDocs, writeBatch } from 'firebase/firestore';
import { useState } from 'react';
import { useAuth } from '../auth';
import { useAreaEvents } from '../data/hooks';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../firebase';
import { areaCenter, formatStremmata, geometryArea, verificationState } from '../map/geo';
import { EVENT_LABELS, METHOD_LABELS, OUTCOME_LABELS, type Area, type AreaEvent, type NdviSummary } from '../types';
import { errorMessage, formatDate, Photo, StatusBadge, VerificationBadge } from './common';
import { NdviChart } from './NdviChart';
import { EventForm } from './EventForm';

interface Props {
  area: Area;
  onBack: () => void;
  onEdit: () => void;
  onReport: () => void;
}

export function AreaDetail({ area, onBack, onEdit, onReport }: Props) {
  const { user, isAdmin } = useAuth();
  const { items: events, loading } = useAreaEvents(area.id);
  const [adding, setAdding] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AreaEvent | null>(null);
  const s = area.summary;
  const center = areaCenter(area.geom);
  const m2 = geometryArea(area.geom);
  const [ndviBusy, setNdviBusy] = useState(false);
  const [ndviError, setNdviError] = useState<string | null>(null);

  async function computeNdvi() {
    setNdviBusy(true);
    setNdviError(null);
    try {
      await httpsCallable(functions, 'computeNdviNow', { timeout: 300_000 })({ areaId: area.id });
    } catch (err) {
      setNdviError(errorMessage(err));
    } finally {
      setNdviBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`Διαγραφή της έκτασης «${area.name}» και όλου του ιστορικού της;`)) return;
    const evs = await getDocs(collection(db, 'areas', area.id, 'events'));
    const batch = writeBatch(db);
    evs.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'areas', area.id));
    await batch.commit();
    onBack();
  }

  async function removeEvent(e: AreaEvent) {
    if (confirm(`Διαγραφή του γεγονότος «${EVENT_LABELS[e.type]} ${formatDate(e.date)}»;`)) {
      await deleteDoc(doc(db, 'areas', area.id, 'events', e.id));
    }
  }

  return (
    <div className="panel">
      <button className="link back" onClick={onBack}>← Όλες οι εκτάσεις</button>
      <h1>{area.name}</h1>
      <div className="meta">
        <StatusBadge status={s?.status ?? 'unassigned'} />
        <VerificationBadge state={verificationState(area)} />
        {area.precision === 'approximate' && <span className="badge outline">Θέση κατά προσέγγιση</span>}
      </div>
      {area.description && <p className="pre">{area.description}</p>}

      <dl className="facts">
        {area.municipality && (<><dt>Δήμος</dt><dd>{area.municipality}</dd></>)}
        {m2 > 0 && (<><dt>Εμβαδόν</dt><dd>{formatStremmata(m2)}</dd></>)}
        {s?.organizations.length ? (<><dt>Φορείς</dt><dd>{s.organizations.join(', ')}</dd></>) : null}
        {s?.plantCount ? (<><dt>Φυτά (καταγεγραμμένα)</dt><dd>{s.plantCount.toLocaleString('el-GR')}</dd></>) : null}
        {s?.lastPlantingDate && (<><dt>Τελευταία φύτευση</dt><dd>{formatDate(s.lastPlantingDate)}</dd></>)}
        {s?.declaredDate && (<><dt>Κηρύχθηκε αναδασωτέα</dt><dd>{formatDate(s.declaredDate)}</dd></>)}
        {s?.status === 'committed' && (<><dt>Δέσμευση έως</dt><dd>{s.commitmentUntil ? formatDate(s.commitmentUntil) : 'αόριστα'}</dd></>)}
        {s?.lastVerification && (
          <>
            <dt>Τελευταία επιβεβαίωση</dt>
            <dd>
              {formatDate(s.lastVerification.date)}
              {s.lastVerification.method && ` · ${METHOD_LABELS[s.lastVerification.method]}`}
              {s.lastVerification.outcome && ` · ${OUTCOME_LABELS[s.lastVerification.outcome]}`}
            </dd>
          </>
        )}
      </dl>

      {area.ndvi?.series ? (
        <NdviChart ndvi={area.ndvi as NdviSummary} />
      ) : area.ndvi ? (
        <p className="hint">Ο NDVI θα υπολογιστεί ξανά με εποχική σύγκριση στον επόμενο μηνιαίο υπολογισμό.</p>
      ) : null}
      {isAdmin && area.precision === 'exact' && area.geom.type !== 'Point' && (
        <p className="hint">
          <button className="link" onClick={computeNdvi} disabled={ndviBusy}>{ndviBusy ? 'Υπολογισμός NDVI…' : 'Υπολογισμός NDVI τώρα'}</button>
          {ndviError && <span className="error"> {ndviError}</span>}
        </p>
      )}

      <div className="actions">
        <a className="button secondary" target="_blank" rel="noreferrer"
          href={`https://www.google.com/maps/dir/?api=1&destination=${center.lat.toFixed(6)},${center.lng.toFixed(6)}`}>
          Οδηγίες πρόσβασης
        </a>
        {user && <button className="secondary" onClick={onReport}>Αναφορά αυτόπτη</button>}
        {isAdmin && <button onClick={() => { setEditingEvent(null); setAdding(true); }}>+ Γεγονός</button>}
        {isAdmin && <button className="secondary" onClick={onEdit}>Επεξεργασία</button>}
      </div>

      {(adding || editingEvent) && (
        <EventForm areaId={area.id} event={editingEvent} onDone={() => { setAdding(false); setEditingEvent(null); }} />
      )}

      <h2>Ιστορικό</h2>
      {loading ? <p className="muted">Φόρτωση…</p> : events.length === 0 && <p className="muted">Δεν υπάρχουν καταγραφές.</p>}
      <ol className="timeline">
        {events.map((e) => (
          <li key={e.id} className={`ev-${e.type}`}>
            <div className="ev-head">
              <strong>{EVENT_LABELS[e.type]}</strong>
              <span className="muted">
                {formatDate(e.date)}
                {e.type === 'commitment' && ` – ${e.endDate ? formatDate(e.endDate) : 'αόριστα'}`}
              </span>
            </div>
            {e.organization && <div>{e.organization}</div>}
            {(e.count || e.species) && <div>{[e.count && `${e.count.toLocaleString('el-GR')} φυτά`, e.species].filter(Boolean).join(' · ')}</div>}
            {e.type === 'verification' && (
              <div>{[e.method && METHOD_LABELS[e.method], e.outcome && OUTCOME_LABELS[e.outcome]].filter(Boolean).join(' · ')}</div>
            )}
            {e.description && <p className="pre">{e.description}</p>}
            {e.sourceUrl && <a href={e.sourceUrl} target="_blank" rel="noreferrer">Πηγή ↗</a>}
            {e.photos?.length ? (
              <div className="photos">{e.photos.map((p) => <Photo key={p.path} path={p.path} alt={EVENT_LABELS[e.type]} />)}</div>
            ) : null}
            {isAdmin && (
              <div className="ev-actions">
                <button className="link" onClick={() => { setAdding(false); setEditingEvent(e); }}>Επεξεργασία</button>
                <button className="link danger" onClick={() => removeEvent(e)}>Διαγραφή</button>
              </div>
            )}
          </li>
        ))}
      </ol>

      {isAdmin && <button className="link danger" onClick={remove}>Διαγραφή έκτασης</button>}
    </div>
  );
}
