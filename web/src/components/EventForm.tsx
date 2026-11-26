import { addDoc, collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { db, storage } from '../firebase';
import {
  EVENT_LABELS, METHOD_LABELS, OUTCOME_LABELS,
  type AreaEvent, type EventType, type Photo, type VerificationMethod, type VerificationOutcome,
} from '../types';
import { Field, today } from './common';
import { readPhotoLocation } from './photos';

interface Props {
  areaId: string;
  event: AreaEvent | null;
  onDone: () => void;
}

export function EventForm({ areaId, event, onDone }: Props) {
  const { user } = useAuth();
  const [type, setType] = useState<EventType>(event?.type ?? 'planting');
  const [date, setDate] = useState(event?.date ?? today());
  const [endDate, setEndDate] = useState(event?.endDate ?? '');
  const [organization, setOrganization] = useState(event?.organization ?? '');
  const [species, setSpecies] = useState(event?.species ?? '');
  const [count, setCount] = useState(event?.count?.toString() ?? '');
  const [method, setMethod] = useState<VerificationMethod>(event?.method ?? 'eyewitness');
  const [outcome, setOutcome] = useState<VerificationOutcome>(event?.outcome ?? 'confirmed');
  const [description, setDescription] = useState(event?.description ?? '');
  const [sourceUrl, setSourceUrl] = useState(event?.sourceUrl ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPlanting = type === 'planting' || type === 'seeding';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const photos: Photo[] = [...(event?.photos ?? [])];
      for (const f of files) {
        const path = `public/photos/${areaId}/${crypto.randomUUID()}-${f.name.replace(/[^\w.-]+/g, '_')}`;
        await uploadBytes(ref(storage, path), f, { contentType: f.type });
        const loc = await readPhotoLocation(f);
        photos.push(loc ? { path, ...loc } : { path });
      }
      const data = {
        type,
        date,
        endDate: type === 'commitment' ? endDate || null : null,
        organization: organization.trim() || null,
        species: isPlanting ? species.trim() || null : null,
        count: isPlanting && count ? Number(count) : null,
        method: type === 'verification' ? method : null,
        outcome: type === 'verification' ? outcome : null,
        description: description.trim() || null,
        sourceUrl: sourceUrl.trim() || null,
        photos,
        updatedAt: serverTimestamp(),
      };
      if (event) {
        await setDoc(doc(db, 'areas', areaId, 'events', event.id), data, { merge: true });
      } else {
        await addDoc(collection(db, 'areas', areaId, 'events'), { ...data, createdBy: user?.uid ?? null, createdAt: serverTimestamp() });
      }
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>{event ? 'Επεξεργασία γεγονότος' : 'Νέο γεγονός'}</h3>
      <Field label="Τύπος">
        <select value={type} onChange={(e) => setType(e.target.value as EventType)}>
          {(Object.keys(EVENT_LABELS) as EventType[]).map((t) => <option key={t} value={t}>{EVENT_LABELS[t]}</option>)}
        </select>
      </Field>
      <div className="row">
        <Field label={type === 'commitment' ? 'Από' : 'Ημερομηνία'}>
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {type === 'commitment' && (
          <Field label="Έως" hint="Κενό = αόριστα">
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        )}
      </div>
      {type !== 'note' && (
        <Field label={type === 'verification' ? 'Ποιος έκανε τον έλεγχο' : 'Φορέας / ομάδα'}>
          <input value={organization} onChange={(e) => setOrganization(e.target.value)} placeholder="π.χ. Trees4Greece" />
        </Field>
      )}
      {isPlanting && (
        <div className="row">
          <Field label="Αριθμός φυτών/σπόρων">
            <input type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
          <Field label="Είδη">
            <input value={species} onChange={(e) => setSpecies(e.target.value)} placeholder="π.χ. πεύκη, πουρνάρι" />
          </Field>
        </div>
      )}
      {type === 'verification' && (
        <div className="row">
          <Field label="Μέθοδος">
            <select value={method} onChange={(e) => setMethod(e.target.value as VerificationMethod)}>
              {(Object.keys(METHOD_LABELS) as VerificationMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
            </select>
          </Field>
          <Field label="Αποτέλεσμα">
            <select value={outcome} onChange={(e) => setOutcome(e.target.value as VerificationOutcome)}>
              {(Object.keys(OUTCOME_LABELS) as VerificationOutcome[]).map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
            </select>
          </Field>
        </div>
      )}
      <Field label="Περιγραφή">
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Πηγή (σύνδεσμος)" hint="Διαύγεια, ΦΕΚ, δελτίο τύπου, ανάρτηση φορέα">
        <input type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://" />
      </Field>
      <Field label="Φωτογραφίες" hint="Γίνονται δημόσιες. Αποφύγετε πρόσωπα και πινακίδες αυτοκινήτων.">
        <input type="file" accept="image/*" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      </Field>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>{busy ? 'Αποθήκευση…' : 'Αποθήκευση'}</button>
        <button type="button" className="secondary" onClick={onDone}>Άκυρο</button>
      </div>
    </form>
  );
}
