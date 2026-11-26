import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import type { Geometry } from 'geojson';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { db } from '../firebase';
import { formatStremmata, geometryArea, parseGeoFile } from '../map/geo';
import { region } from '../region';
import { EVENT_LABELS, type Area, type AreaDraft, type Precision } from '../types';
import { Field } from './common';

interface Props {
  area: Area | null;
  /** Προσυμπληρωμένα στοιχεία νέας έκτασης (π.χ. από πρόταση AI), με το γεγονός που θα δημιουργηθεί */
  draft: AreaDraft | null;
  drawn: Geometry | null;
  drawingMode: 'polygon' | 'point' | null;
  onStartDrawing: (mode: 'polygon' | 'point', initial: Geometry | null) => void;
  onStopDrawing: () => void;
  onSetGeometry: (g: Geometry | null) => void;
  onDone: (id: string | null) => void;
}

export function AreaForm({ area, draft, drawn, drawingMode, onStartDrawing, onStopDrawing, onSetGeometry, onDone }: Props) {
  const { user } = useAuth();
  const [name, setName] = useState(area?.name ?? draft?.name ?? '');
  const [municipality, setMunicipality] = useState(area?.municipality ?? draft?.municipality ?? region.municipalities[0] ?? '');
  const [description, setDescription] = useState(area?.description ?? draft?.description ?? '');
  const [precision, setPrecision] = useState<Precision>(area?.precision ?? draft?.precision ?? 'exact');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Η γεωμετρία είναι η σχεδιασμένη/ανεβασμένη, αλλιώς η υπάρχουσα
  const geometry = drawn ?? area?.geom ?? null;
  const isPoint = geometry?.type === 'Point';
  const m2 = geometry ? geometryArea(geometry) : 0;

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      onStopDrawing();
      onSetGeometry(await parseGeoFile(file));
      setError(null);
    } catch (err) {
      setError(`Αρχείο: ${(err as Error).message}`);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!geometry) {
      setError('Ορίστε θέση: σχεδίαση, σημείο ή αρχείο.');
      return;
    }
    setBusy(true);
    setError(null);
    const data = {
      name: name.trim(),
      municipality: municipality.trim() || null,
      description: description.trim() || null,
      precision: isPoint ? 'approximate' : precision,
      geometry: JSON.stringify(geometry),
      updatedAt: serverTimestamp(),
    };
    try {
      if (area) {
        await updateDoc(doc(db, 'areas', area.id), data);
        onDone(area.id);
      } else {
        const r = await addDoc(collection(db, 'areas'), { ...data, createdBy: user?.uid ?? null, createdAt: serverTimestamp() });
        if (draft?.event) {
          await addDoc(collection(db, 'areas', r.id, 'events'), { ...draft.event, photos: [], createdBy: user?.uid ?? null, createdAt: serverTimestamp() });
        }
        if (draft?.taskId) {
          await updateDoc(doc(db, 'tasks', draft.taskId), { status: 'done', areaId: r.id, closedBy: user?.uid ?? null, closedAt: serverTimestamp() });
        }
        onDone(r.id);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="panel form" onSubmit={submit}>
      <button type="button" className="link back" onClick={() => onDone(area?.id ?? null)}>← Άκυρο</button>
      <h1>{area ? 'Επεξεργασία έκτασης' : 'Νέα έκταση'}</h1>
      {draft?.event && (
        <p className="notice">
          Θα καταχωριστεί και γεγονός «{EVENT_LABELS[draft.event.type]}» ({draft.event.date}
          {draft.event.organization ? `, ${draft.event.organization}` : ''}) με πηγή την απόφαση.
          {!draft.geometry && ' Ορίστε θέση: σχεδίαση ορίων ή σημείο.'}
          {draft.geometry && draft.precision === 'approximate' && ' Τα όρια του AI δεν επαληθεύτηκαν — ελέγξτε τα στον χάρτη.'}
        </p>
      )}

      <Field label="Όνομα">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="π.χ. Λόφος Αστεροσκοπείου" />
      </Field>
      <Field label="Δήμος">
        <input list="municipalities" value={municipality} onChange={(e) => setMunicipality(e.target.value)} />
        <datalist id="municipalities">{region.municipalities.map((m) => <option key={m} value={m} />)}</datalist>
      </Field>
      <Field label="Περιγραφή">
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>

      <fieldset>
        <legend>Θέση</legend>
        <div className="actions">
          <button type="button" className={drawingMode === 'polygon' ? '' : 'secondary'}
            disabled={geometry?.type === 'MultiPolygon'}
            onClick={() => (drawingMode === 'polygon' ? onStopDrawing() : onStartDrawing('polygon', geometry?.type === 'Polygon' ? geometry : null))}>
            {drawingMode === 'polygon' ? 'Τέλος σχεδίασης' : 'Σχεδίαση ορίων'}
          </button>
          <button type="button" className={drawingMode === 'point' ? '' : 'secondary'}
            onClick={() => (drawingMode === 'point' ? onStopDrawing() : onStartDrawing('point', isPoint ? geometry : null))}>
            {drawingMode === 'point' ? 'Τέλος' : 'Μόνο σημείο'}
          </button>
          <label className="button secondary file">
            Αρχείο…
            <input type="file" accept=".geojson,.json,.kml,.gpx" onChange={(e) => onFile(e.target.files?.[0])} hidden />
          </label>
        </div>
        {drawingMode === 'polygon' && (
          <p className="hint">
            Κάντε κλικ στον χάρτη για κάθε κορυφή. Σύρετε τις κορυφές για διόρθωση, δεξί κλικ για διαγραφή.
            Η σχεδίαση γίνεται πάνω σε ορθοφωτογραφίες Κτηματολογίου ή Sentinel-2, όχι πάνω σε εικόνες Google
            (το απαγορεύουν οι όροι χρήσης τους).
          </p>
        )}
        {drawingMode === 'point' && <p className="hint">Κάντε κλικ στον χάρτη για να ορίσετε το σημείο.</p>}
        <p className="hint">
          Ακριβέστερο: περπατήστε την περίμετρο με εφαρμογή GPS στο κινητό και ανεβάστε το GPX/KML. Δεκτά
          και αρχεία από μελέτες (GeoJSON σε WGS84).
        </p>
        <p>
          {geometry
            ? isPoint
              ? 'Σημείο (κατά προσέγγιση θέση)'
              : `${geometry.type === 'MultiPolygon' ? 'Πολλαπλά πολύγωνα' : 'Πολύγωνο'} · ${formatStremmata(m2)}`
            : <span className="muted">Δεν έχει οριστεί θέση</span>}
        </p>
        {!isPoint && geometry && (
          <label className="check">
            <input type="checkbox" checked={precision === 'approximate'} onChange={(e) => setPrecision(e.target.checked ? 'approximate' : 'exact')} />
            Τα όρια είναι κατά προσέγγιση (δεν μετράνε στους υπολογισμούς κάλυψης)
          </label>
        )}
      </fieldset>

      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>{busy ? 'Αποθήκευση…' : 'Αποθήκευση'}</button>
      </div>
      {!area && !draft?.event && <p className="hint">Μετά την αποθήκευση προσθέστε γεγονότα (φύτευση, δέσμευση, επιβεβαίωση) από τη σελίδα της έκτασης.</p>}
    </form>
  );
}
