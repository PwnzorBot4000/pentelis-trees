import { distance, point } from '@turf/turf';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useState } from 'react';
import { useAuth } from '../auth';
import { formatDate, Photo } from '../components/common';
import { useSubmissions } from '../data/hooks';
import { db } from '../firebase';
import { areaCenter } from '../map/geo';
import { href } from '../route';
import { METHOD_LABELS, OUTCOME_LABELS, type Area, type Submission } from '../types';

const KIND_LABELS: Record<Submission['kind'], string> = {
  verification: 'Επιβεβαίωση κατάστασης',
  planting: 'Αναφορά φύτευσης',
  other: 'Άλλο',
};

export function SubmissionsPage({ areas }: { areas: Area[] }) {
  const [status, setStatus] = useState<Submission['status']>('pending');
  const { items, loading, error } = useSubmissions(status, true);
  return (
    <div className="page-inner">
      <h1>Αναφορές αυτοπτών</h1>
      <p className="muted">
        Με την έγκριση, η αναφορά γίνεται γεγονός στην έκταση και οι φωτογραφίες δημοσιεύονται.
        Ελέγξτε ότι η θέση των φωτογραφιών συμφωνεί με την έκταση και ότι δεν εικονίζονται πρόσωπα.
      </p>
      <div className="actions">
        {(['pending', 'approved', 'rejected'] as const).map((s) => (
          <button key={s} className={status === s ? '' : 'secondary'} onClick={() => setStatus(s)}>
            {{ pending: 'Προς έγκριση', approved: 'Εγκεκριμένες', rejected: 'Απορριφθείσες' }[s]}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Φόρτωση…</p> : items.length === 0 && <p className="muted">Καμία αναφορά.</p>}
      <ul className="task-list">
        {items.map((s) => <SubmissionCard key={s.id} s={s} areas={areas} />)}
      </ul>
    </div>
  );
}

function SubmissionCard({ s, areas }: { s: Submission; areas: Area[] }) {
  const { user } = useAuth();
  const [areaId, setAreaId] = useState(s.areaId ?? '');
  const [busy, setBusy] = useState(false);
  const area = areas.find((a) => a.id === areaId);
  const loc = s.location ? (JSON.parse(s.location).coordinates as [number, number]) : null;

  function distanceTo(lat: number, lng: number): string | null {
    if (!area) return null;
    const c = areaCenter(area.geom);
    const km = distance(point([lng, lat]), point([c.lng, c.lat]));
    return km < 1 ? `${Math.round(km * 1000)} μ. από το κέντρο της έκτασης` : `${km.toFixed(1)} χλμ. από το κέντρο της έκτασης`;
  }

  async function approve() {
    setBusy(true);
    try {
      let target = areaId;
      if (!target) {
        if (!loc) return alert('Η αναφορά δεν έχει θέση· διαλέξτε υπάρχουσα έκταση.');
        const name = prompt('Όνομα νέας έκτασης (θα καταχωρηθεί ως σημείο κατά προσέγγιση):');
        if (!name) return;
        const r = await addDoc(collection(db, 'areas'), {
          name, precision: 'approximate', municipality: null, description: null,
          geometry: s.location, createdBy: user?.uid ?? null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        target = r.id;
      }
      // Η Cloud Function onSubmissionApproved δημιουργεί το γεγονός και δημοσιεύει τις φωτογραφίες
      await updateDoc(doc(db, 'submissions', s.id), {
        status: 'approved', areaId: target, reviewedBy: user?.uid ?? null, reviewedAt: serverTimestamp(),
      });
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (!confirm('Απόρριψη της αναφοράς;')) return;
    await updateDoc(doc(db, 'submissions', s.id), { status: 'rejected', reviewedBy: user?.uid ?? null, reviewedAt: serverTimestamp() });
  }

  return (
    <li className="card task">
      <div className="task-head">
        <span className="badge outline">{KIND_LABELS[s.kind]}</span>
        <strong>{s.submitterName ?? 'Ανώνυμος'}</strong>
        <span className="muted">παρατήρηση {formatDate(s.observedDate)}</span>
      </div>
      {s.kind === 'verification' && (
        <p>{[s.method && METHOD_LABELS[s.method], s.outcome && OUTCOME_LABELS[s.outcome]].filter(Boolean).join(' · ')}</p>
      )}
      {s.kind === 'planting' && <p>{[s.organization, s.count && `${s.count} φυτά`].filter(Boolean).join(' · ')}</p>}
      <p className="pre">{s.description}</p>
      {s.photoPaths.length > 0 && (
        <div className="photos">
          {s.photoPaths.map((p, i) => {
            const l = s.photoLocations?.[i];
            return (
              <figure key={p}>
                <Photo path={p} alt="Φωτογραφία αυτόπτη" />
                <figcaption className="hint">{l ? distanceTo(l.lat, l.lng) ?? `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}` : 'χωρίς GPS'}</figcaption>
              </figure>
            );
          })}
        </div>
      )}
      {loc && (
        <p className="hint">
          Θέση: <a href={`https://www.google.com/maps/search/?api=1&query=${loc[1]},${loc[0]}`} target="_blank" rel="noreferrer">
            {loc[1].toFixed(5)}, {loc[0].toFixed(5)} ↗</a>
          {area && ` · ${distanceTo(loc[1], loc[0])}`}
        </p>
      )}
      {s.status === 'pending' ? (
        <div className="actions">
          <select value={areaId} onChange={(e) => setAreaId(e.target.value)} aria-label="Έκταση">
            <option value="">— Νέα έκταση στη θέση της αναφοράς —</option>
            {[...areas].sort((a, b) => a.name.localeCompare(b.name, 'el')).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <button onClick={approve} disabled={busy}>Έγκριση</button>
          <button className="secondary" onClick={reject} disabled={busy}>Απόρριψη</button>
        </div>
      ) : (
        s.areaId && <a href={href({ areaId: s.areaId })}>Έκταση: {areas.find((a) => a.id === s.areaId)?.name ?? '—'}</a>
      )}
    </li>
  );
}
