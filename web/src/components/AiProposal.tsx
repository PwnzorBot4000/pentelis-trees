import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useState } from 'react';
import { useAuth } from '../auth';
import { db, functions } from '../firebase';
import { formatStremmata } from '../map/geo';
import type { AiCategory, Area, AreaDraft, AreaEvent, Task } from '../types';
import { errorMessage, today } from './common';

const CATEGORY_LABELS: Record<AiCategory, string> = {
  planting: 'Δενδροφύτευση (έγινε)',
  seeding: 'Σποροφύτευση (έγινε)',
  volunteer_reforestation_approval: 'Έγκριση εθελοντικής αναδάσωσης',
  land_commitment: 'Παραχώρηση/δέσμευση έκτασης',
  reforestation_declaration: 'Κήρυξη αναδασωτέας',
  reforestation_works_or_study: 'Έργα/μελέτη αναδάσωσης',
  other: 'Άλλο',
};

const BOUNDARY_LABELS = {
  coordinate_table: 'Πίνακας συντεταγμένων στο έγγραφο',
  map_only: 'Μόνο χάρτης (χωρίς συντεταγμένες)',
  referenced_not_attached: 'Αναφέρεται, αλλά δεν είναι συνημμένο',
  none: 'Κανένα',
} as const;

/** Το γεγονός που προκύπτει από την πρόταση. */
function proposedEvent(t: Task): Omit<AreaEvent, 'id'> {
  const r = t.ai!.result!;
  const base = {
    date: r.decisionDate || today(),
    organization: r.organization ?? null,
    description: r.summary,
    sourceUrl: t.url,
  };
  switch (r.category) {
    case 'planting': return { ...base, type: 'planting' };
    case 'seeding': return { ...base, type: 'seeding' };
    case 'volunteer_reforestation_approval':
    case 'land_commitment': return { ...base, type: 'commitment', endDate: null };
    case 'reforestation_declaration': return { ...base, type: 'declaration' };
    default: return { ...base, type: 'note' };
  }
}

interface Props {
  task: Task;
  areas: Area[];
  onPropose: (draft: AreaDraft) => void;
}

export function AiProposal({ task, areas, onPropose }: Props) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingArea, setExistingArea] = useState('');
  const ai = task.ai;
  const canAnalyze = task.source === 'diavgeia' || task.source === 'feed';

  async function analyze() {
    setBusy(true);
    setError(null);
    try {
      await httpsCallable(functions, 'analyzeTaskNow', { timeout: 300_000 })({ taskId: task.id });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addToExisting() {
    const ev = proposedEvent(task);
    await addDoc(collection(db, 'areas', existingArea, 'events'), { ...ev, photos: [], createdBy: user?.uid ?? null, createdAt: serverTimestamp() });
    await updateDoc(doc(db, 'tasks', task.id), { status: 'done', closedBy: user?.uid ?? null, closedAt: serverTimestamp() });
  }

  if (!canAnalyze) return null;
  if (!ai || ai.status === 'error' || ai.status === 'skipped') {
    return (
      <div className="ai">
        {ai?.error && <p className="warn">AI: {ai.error}</p>}
        <button className="secondary" onClick={analyze} disabled={busy}>{busy ? 'Ανάλυση… (έως 1 λεπτό)' : ai ? 'Νέα ανάλυση με AI' : 'Ανάλυση με AI'}</button>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }
  if (ai.status === 'running') return <div className="ai muted">AI: ανάλυση σε εξέλιξη…</div>;

  const r = ai.result!;
  const v = ai.validation;
  const geometry = v?.geometry ? JSON.parse(v.geometry) : null;
  const event = proposedEvent(task);

  return (
    <div className="ai">
      <strong>Πρόταση AI: {r.relevant ? CATEGORY_LABELS[r.category] : 'Δεν αφορά αναδάσωση στην περιοχή'}</strong>
      <p>{r.summary}</p>
      <dl>
        {r.organization && (<><dt>Φορέας</dt><dd>{r.organization}</dd></>)}
        {r.placeName && (<><dt>Θέση</dt><dd>{r.placeName}{r.municipality ? `, ${r.municipality}` : ''}</dd></>)}
        {r.statedAreaSquareMeters ? (<><dt>Εμβαδόν</dt><dd>{formatStremmata(r.statedAreaSquareMeters)}</dd></>) : null}
        {r.decisionDate && (<><dt>Ημερομηνία</dt><dd>{r.decisionDate}</dd></>)}
        <dt>Όρια</dt>
        <dd>
          {BOUNDARY_LABELS[r.boundarySource]}
          {v?.geometry && <div className={v.verified ? 'ok' : 'warn'}>{v.verified ? '✓ ' : '⚠ '}{v.message}</div>}
        </dd>
        <dt>Επόμενο βήμα</dt><dd>{r.nextStep}</dd>
      </dl>
      {r.relevant && task.status === 'open' && (
        <div className="actions">
          <button
            onClick={() => onPropose({
              name: r.placeName || 'Νέα έκταση',
              municipality: r.municipality ?? null,
              description: r.summary,
              geometry,
              precision: geometry && v?.verified ? 'exact' : 'approximate',
              event,
              taskId: task.id,
            })}
          >
            {geometry ? 'Νέα έκταση με αυτά τα όρια' : 'Νέα έκταση (ορίστε θέση στον χάρτη)'}
          </button>
          <select value={existingArea} onChange={(e) => setExistingArea(e.target.value)} aria-label="Υπάρχουσα έκταση">
            <option value="">…ή σε υπάρχουσα έκταση</option>
            {[...areas].sort((a, b) => a.name.localeCompare(b.name, 'el')).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {existingArea && <button className="secondary" onClick={addToExisting}>Προσθήκη γεγονότος</button>}
        </div>
      )}
      <p className="hint">
        {ai.model} · {ai.usage ? `${(ai.usage.inputTokens / 1000).toFixed(1)}k + ${((ai.usage.outputTokens + ai.usage.thinkingTokens) / 1000).toFixed(1)}k tokens` : ''}
        {' · '}<button className="link" onClick={analyze} disabled={busy}>{busy ? 'ανάλυση…' : 'νέα ανάλυση'}</button>
        {task.closedBy === 'ai' && ' · Η εργασία έκλεισε αυτόματα ως άσχετη.'}
      </p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
