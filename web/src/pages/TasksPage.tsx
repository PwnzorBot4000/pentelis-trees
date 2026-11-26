import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { errorMessage, formatDate } from '../components/common';
import { useTasks } from '../data/hooks';
import { db, functions } from '../firebase';
import { href } from '../route';
import { AiProposal } from '../components/AiProposal';
import type { Area, AreaDraft, Task } from '../types';

const SOURCE_LABELS: Record<Task['source'], string> = {
  diavgeia: 'Διαύγεια',
  feed: 'Ειδήσεις',
  recurring: 'Περιοδική',
  stale: 'Αυτοψία',
  geometry: 'Όρια',
  manual: 'Χειροκίνητη',
};

export function TasksPage({ areas, onPropose }: { areas: Area[]; onPropose: (draft: AreaDraft) => void }) {
  const { user } = useAuth();
  const [showClosed, setShowClosed] = useState(false);
  const [source, setSource] = useState<string>('');
  const { items, loading, error } = useTasks(showClosed, true);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');

  const tasks = items.filter((t) => !source || t.source === source);
  const areaName = (id: string | null) => areas.find((a) => a.id === id)?.name;

  async function setStatus(t: Task, status: Task['status']) {
    await updateDoc(doc(db, 'tasks', t.id), { status, closedBy: status === 'open' ? null : user?.uid ?? null, closedAt: serverTimestamp() });
  }

  async function runNow() {
    setRunning(true);
    setRunResult(null);
    try {
      const r = await httpsCallable<unknown, {
        diavgeia: { scanned: number; created: number; errors: number; from: string | null }; feeds: { scanned: number; created: number }; recurring: number;
      }>(functions, 'runMonitorsNow', { timeout: 300_000 })();
      const d = r.data;
      setRunResult(
        `Διαύγεια${d.diavgeia.from ? ` (αναρτήσεις από ${d.diavgeia.from})` : ''}: ${d.diavgeia.scanned} αποφάσεις, ${d.diavgeia.created} νέες εργασίες` +
        `${d.diavgeia.errors ? ` — ${d.diavgeia.errors} αναζητήσεις απέτυχαν, θα ξαναγίνουν στον επόμενο έλεγχο` : ''} · ` +
        `Ειδήσεις: ${d.feeds.scanned} άρθρα, ${d.feeds.created} νέες · Περιοδικές/αυτοψίες: ${d.recurring} νέες`,
      );
    } catch (err) {
      setRunResult(`Σφάλμα: ${errorMessage(err)}`);
    } finally {
      setRunning(false);
    }
  }

  async function addManual(e: FormEvent) {
    e.preventDefault();
    await addDoc(collection(db, 'tasks'), {
      title: newTitle.trim(), body: newBody.trim(), source: 'manual', url: null, areaId: null,
      status: 'open', createdBy: user?.uid ?? null, createdAt: serverTimestamp(),
    });
    setNewTitle('');
    setNewBody('');
  }

  return (
    <div className="page-inner">
      <h1>Λίστα δράσεων</h1>
      <p className="muted">
        Εργασίες για τους διαχειριστές. Δημιουργούνται αυτόματα κάθε πρωί (νέες αποφάσεις στη Διαύγεια, ειδήσεις,
        εκτάσεις χωρίς πρόσφατη αυτοψία, περιοδικές επαφές με φορείς) ή χειροκίνητα.
      </p>
      <div className="actions">
        <button onClick={runNow} disabled={running}>{running ? 'Έλεγχος…' : 'Έλεγχος πηγών τώρα'}</button>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Πηγή">
          <option value="">Όλες οι πηγές</option>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Εμφάνιση κλεισμένων</label>
      </div>
      {runResult && <p className="notice">{runResult}</p>}
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Φόρτωση…</p> : tasks.length === 0 && <p className="muted">Καμία εκκρεμότητα.</p>}

      <ul className="task-list">
        {tasks.map((t) => (
          <li key={t.id} className={`card task ${t.status}`}>
            <div className="task-head">
              <span className="badge outline">{SOURCE_LABELS[t.source]}</span>
              <strong>{t.title}</strong>
              <span className="muted">{t.createdAt ? formatDate(t.createdAt.toDate().toISOString().slice(0, 10)) : ''}</span>
            </div>
            {t.body && <p className="pre">{t.body}</p>}
            <AiProposal task={t} areas={areas} onPropose={onPropose} />
            <div className="actions">
              {t.url && <a className="button secondary" href={t.url} target="_blank" rel="noreferrer">Άνοιγμα πηγής ↗</a>}
              {t.areaId && <a className="button secondary" href={href({ areaId: t.areaId })}>Έκταση: {areaName(t.areaId) ?? '—'}</a>}
              {t.status === 'open' ? (
                <>
                  <button onClick={() => setStatus(t, 'done')}>Ολοκληρώθηκε</button>
                  <button className="secondary" onClick={() => setStatus(t, 'dismissed')}>Δεν αφορά</button>
                </>
              ) : (
                <button className="secondary" onClick={() => setStatus(t, 'open')}>Επαναφορά</button>
              )}
            </div>
          </li>
        ))}
      </ul>

      <form className="card form" onSubmit={addManual}>
        <h3>Νέα εργασία</h3>
        <input required placeholder="Τίτλος" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
        <textarea rows={2} placeholder="Λεπτομέρειες" value={newBody} onChange={(e) => setNewBody(e.target.value)} />
        <div className="actions"><button type="submit">Προσθήκη</button></div>
      </form>
    </div>
  );
}
