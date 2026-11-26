import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import type { Point } from 'geojson';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { db, storage } from '../firebase';
import { METHOD_LABELS, OUTCOME_LABELS, type Area, type VerificationMethod, type VerificationOutcome } from '../types';
import { Field, today } from './common';
import { readPhotoLocation } from './photos';

interface Props {
  areas: Area[];
  areaId: string | null;
  pickedLocation: Point | null;
  picking: boolean;
  onPickLocation: () => void;
  onStopPicking: () => void;
  onDone: () => void;
}

type Kind = 'verification' | 'planting' | 'other';

export function SubmissionForm({ areas, areaId: initialAreaId, pickedLocation, picking, onPickLocation, onStopPicking, onDone }: Props) {
  const { user } = useAuth();
  const [kind, setKind] = useState<Kind>('verification');
  const [areaId, setAreaId] = useState(initialAreaId ?? '');
  const [observedDate, setObservedDate] = useState(today());
  const [method, setMethod] = useState<VerificationMethod>('eyewitness');
  const [outcome, setOutcome] = useState<VerificationOutcome>('confirmed');
  const [organization, setOrganization] = useState('');
  const [count, setCount] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (!user) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!areaId && !pickedLocation && files.length === 0) {
      setError('Διαλέξτε έκταση, ή σημειώστε θέση στον χάρτη, ή ανεβάστε φωτογραφία με γεωεντοπισμό.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const photoPaths: string[] = [];
      const photoLocations: ({ lat: number; lng: number } | null)[] = [];
      for (const f of files.slice(0, 6)) {
        const path = `submissions/${user!.uid}/${crypto.randomUUID()}-${f.name.replace(/[^\w.-]+/g, '_')}`;
        await uploadBytes(ref(storage, path), f, { contentType: f.type || 'image/jpeg' });
        photoPaths.push(path);
        photoLocations.push(await readPhotoLocation(f));
      }
      const firstPhotoLoc = photoLocations.find((l) => l);
      const location = pickedLocation ?? (firstPhotoLoc ? { type: 'Point', coordinates: [firstPhotoLoc.lng, firstPhotoLoc.lat] } : null);
      await addDoc(collection(db, 'submissions'), {
        kind,
        areaId: areaId || null,
        location: location ? JSON.stringify(location) : null,
        observedDate,
        outcome: kind === 'verification' ? outcome : null,
        method: kind === 'verification' ? method : null,
        organization: kind === 'planting' ? organization.trim() || null : null,
        count: kind === 'planting' && count ? Number(count) : null,
        description: description.trim(),
        photoPaths,
        photoLocations,
        submittedBy: user!.uid,
        submitterName: user!.displayName ?? null,
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      onStopPicking();
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="panel">
        <h1>Ευχαριστούμε!</h1>
        <p>Η αναφορά σας στάλθηκε και θα εμφανιστεί στον χάρτη μόλις την εγκρίνει ένας διαχειριστής.</p>
        <button onClick={onDone}>Επιστροφή στον χάρτη</button>
      </div>
    );
  }

  return (
    <form className="panel form" onSubmit={submit}>
      <button type="button" className="link back" onClick={() => { onStopPicking(); onDone(); }}>← Άκυρο</button>
      <h1>Αναφορά αυτόπτη</h1>
      <p className="hint">Η αναφορά ελέγχεται από διαχειριστή πριν δημοσιευτεί. Οι φωτογραφίες με γεωεντοπισμό βοηθούν πολύ.</p>

      <Field label="Τι αναφέρετε">
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="verification">Είδα την κατάσταση μιας φύτευσης</option>
          <option value="planting">Έγινε φύτευση που δεν φαίνεται στον χάρτη</option>
          <option value="other">Άλλο</option>
        </select>
      </Field>
      <Field label="Έκταση">
        <select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <option value="">— Νέα θέση / δεν ξέρω —</option>
          {[...areas].sort((a, b) => a.name.localeCompare(b.name, 'el')).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Field>
      {!areaId && (
        <div className="actions">
          <button type="button" className={picking ? '' : 'secondary'} onClick={picking ? onStopPicking : onPickLocation}>
            {picking ? 'Τέλος' : pickedLocation ? 'Αλλαγή θέσης στον χάρτη' : 'Σημειώστε θέση στον χάρτη'}
          </button>
          {pickedLocation && <span className="muted">✓ θέση ορίστηκε</span>}
        </div>
      )}
      <Field label="Ημερομηνία παρατήρησης">
        <input type="date" required max={today()} value={observedDate} onChange={(e) => setObservedDate(e.target.value)} />
      </Field>
      {kind === 'verification' && (
        <div className="row">
          <Field label="Πώς">
            <select value={method} onChange={(e) => setMethod(e.target.value as VerificationMethod)}>
              <option value="eyewitness">{METHOD_LABELS.eyewitness}</option>
              <option value="drone">{METHOD_LABELS.drone}</option>
            </select>
          </Field>
          <Field label="Τι είδατε">
            <select value={outcome} onChange={(e) => setOutcome(e.target.value as VerificationOutcome)}>
              {(Object.keys(OUTCOME_LABELS) as VerificationOutcome[]).map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
            </select>
          </Field>
        </div>
      )}
      {kind === 'planting' && (
        <div className="row">
          <Field label="Ποιος φύτεψε">
            <input value={organization} onChange={(e) => setOrganization(e.target.value)} />
          </Field>
          <Field label="Περίπου πόσα φυτά">
            <input type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
        </div>
      )}
      <Field label="Περιγραφή">
        <textarea rows={4} required maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="π.χ. Περίπου τα μισά φυτά έχουν προστατευτικό σωλήνα και είναι πράσινα, τα υπόλοιπα ξερά." />
      </Field>
      <Field label="Φωτογραφίες (έως 6)" hint="Αποφύγετε πρόσωπα και πινακίδες αυτοκινήτων.">
        <input type="file" accept="image/*" multiple onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 6))} />
      </Field>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>{busy ? 'Αποστολή…' : 'Αποστολή'}</button>
      </div>
    </form>
  );
}
