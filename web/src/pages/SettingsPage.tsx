import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { deleteObject, ref, uploadString } from 'firebase/storage';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { errorMessage, Field, linesToList } from '../components/common';
import { useDoc } from '../data/hooks';
import { db, functions, storage } from '../firebase';
import { parseGeoFile } from '../map/geo';
import { region } from '../region';
import type { Layer } from '../types';

export function SettingsPage({ layers }: { layers: Layer[] }) {
  return (
    <div className="page-inner">
      <h1>Ρυθμίσεις</h1>
      <LayersSection layers={layers} />
      <MonitorSection />
      <AdminsSection />
    </div>
  );
}

// --- Επίπεδα ------------------------------------------------------------------

interface EffisFeature { effisId: string; fireDate: string; areaHa: number; commune: string }

function LayersSection({ layers }: { layers: Layer[] }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [minHa, setMinHa] = useState(50);
  const [preview, setPreview] = useState<EffisFeature[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  async function effisPreview() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await httpsCallable<object, { features: EffisFeature[] }>(functions, 'importEffisLayer')({ year, minAreaHa: minHa, dryRun: true });
      setPreview(r.data.features);
      setChosen(new Set(r.data.features.slice(0, 1).map((f) => f.effisId)));
    } catch (err) {
      setMsg({ text: errorMessage(err), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function effisImport() {
    setBusy(true);
    try {
      const r = await httpsCallable<object, { featureCount: number }>(functions, 'importEffisLayer')({ year, minAreaHa: minHa, fireIds: [...chosen] });
      setMsg({ text: `Εισήχθη επίπεδο με ${r.data.featureCount} περιμέτρους.` });
      setPreview(null);
    } catch (err) {
      setMsg({ text: errorMessage(err), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const file = form.get('file') as File;
    const name = String(form.get('name') ?? '').trim();
    const y = Number(form.get('year')) || null;
    setBusy(true);
    setMsg(null);
    try {
      const geometry = await parseGeoFile(file);
      const id = crypto.randomUUID();
      const storagePath = `public/layers/${id}.geojson`;
      await uploadString(ref(storage, storagePath), JSON.stringify({
        type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry }],
      }), 'raw', { contentType: 'application/geo+json' });
      await setDoc(doc(db, 'layers', id), {
        name, kind: 'fire', year: y, source: `Αρχείο ${file.name}`, sourceUrl: null, storagePath,
        featureCount: 1, areaHa: null, visibleByDefault: true, createdAt: serverTimestamp(),
      });
      setMsg({ text: 'Το επίπεδο προστέθηκε.' });
      formEl.reset();
    } catch (err) {
      setMsg({ text: errorMessage(err), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove(l: Layer) {
    if (!confirm(`Διαγραφή του επιπέδου «${l.name}»;`)) return;
    await deleteDoc(doc(db, 'layers', l.id));
    await deleteObject(ref(storage, l.storagePath)).catch(() => undefined);
  }

  return (
    <section className="card">
      <h2>Επίπεδα πυρκαγιών</h2>
      <p className="muted">
        Το πιο πρόσφατο επίπεδο θεωρείται «η τελευταία πυρκαγιά» και χρησιμοποιείται στον υπολογισμό κάλυψης.
        Παλαιότερες πυρκαγιές βοηθούν να φανούν οι εκτάσεις που έχουν καεί επανειλημμένα.
      </p>
      <ul className="plain">
        {[...layers].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).map((l) => (
          <li key={l.id}>
            <strong>{l.name}</strong> <span className="muted">· {l.source}{l.areaHa ? ` · ${Math.round(l.areaHa).toLocaleString('el-GR')} ha` : ''}</span>{' '}
            <button className="link danger" onClick={() => remove(l)}>Διαγραφή</button>
          </li>
        ))}
        {layers.length === 0 && <li className="muted">Δεν υπάρχουν επίπεδα.</li>}
      </ul>

      <h3>Εισαγωγή από EFFIS (Copernicus)</h3>
      <div className="row">
        <Field label="Έτος"><input type="number" min={2016} value={year} onChange={(e) => setYear(Number(e.target.value))} /></Field>
        <Field label="Ελάχιστο εμβαδόν (ha)"><input type="number" min={0} value={minHa} onChange={(e) => setMinHa(Number(e.target.value))} /></Field>
      </div>
      <div className="actions"><button className="secondary" onClick={effisPreview} disabled={busy}>Αναζήτηση πυρκαγιών στην περιοχή</button></div>
      {preview && (
        <div>
          {preview.length === 0 && <p className="muted">Δεν βρέθηκαν πυρκαγιές.</p>}
          {preview.map((f) => (
            <label key={f.effisId} className="check">
              <input type="checkbox" checked={chosen.has(f.effisId)} onChange={() => setChosen((s) => {
                const n = new Set(s);
                if (n.has(f.effisId)) n.delete(f.effisId); else n.add(f.effisId);
                return n;
              })} />
              {f.fireDate.slice(0, 10)} · {f.commune} · {f.areaHa.toLocaleString('el-GR')} ha
            </label>
          ))}
          {preview.length > 0 && <div className="actions"><button onClick={effisImport} disabled={busy || chosen.size === 0}>Εισαγωγή επιλεγμένων</button></div>}
        </div>
      )}

      <h3>Ανέβασμα περιμέτρου από αρχείο</h3>
      <form className="form" onSubmit={upload}>
        <div className="row">
          <Field label="Όνομα"><input name="name" required placeholder="π.χ. Πυρκαγιά 2018" /></Field>
          <Field label="Έτος"><input name="year" type="number" min={1950} /></Field>
        </div>
        <Field label="Αρχείο" hint="GeoJSON (WGS84), KML ή GPX — π.χ. από Copernicus EMS ή το Αστεροσκοπείο Αθηνών">
          <input name="file" type="file" required accept=".geojson,.json,.kml,.gpx" />
        </Field>
        <div className="actions"><button type="submit" disabled={busy}>Ανέβασμα</button></div>
      </form>
      {msg && <p className={msg.error ? 'error' : 'notice'}>{msg.text}</p>}
    </section>
  );
}

// --- Παρακολούθηση πηγών ------------------------------------------------------

interface DiavgeiaUnit {
  uid: string;
  label: string;
  requirePlace: boolean;
}

interface MonitorConfig {
  diavgeia: { enabled: boolean; searchTerms: string[]; units: DiavgeiaUnit[]; placeKeywords: string[]; topicKeywords: string[]; alwaysInclude: string[]; lookbackDays: number };
  feeds: { enabled: boolean; urls: string[]; keywords: string[] };
  ai: { enabled: boolean; model: string; autoDismissIrrelevant: boolean; maxPerDay: number };
  staleVerificationMonths: number;
}

function ListField({ label, value, onChange, hint }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string }) {
  const [text, setText] = useState(value.join('\n'));
  useEffect(() => setText(value.join('\n')), [value]);
  return (
    <Field label={label} hint={hint ?? 'Ένα ανά γραμμή'}>
      <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => onChange(linesToList(text))} />
    </Field>
  );
}

function UnitsField({ value, onChange }: { value: DiavgeiaUnit[]; onChange: (v: DiavgeiaUnit[]) => void }) {
  const set = (i: number, patch: Partial<DiavgeiaUnit>) => onChange(value.map((u, j) => (j === i ? { ...u, ...patch } : u)));
  return (
    <fieldset className="form">
      <legend>Μονάδες φορέων (όλες οι αναρτήσεις τους)</legend>
      <p className="hint">
        Ελέγχονται όλες οι αποφάσεις της μονάδας, όχι μόνο όσες ταιριάζουν στους όρους αναζήτησης. Ο κωδικός μονάδας
        βρίσκεται στη λίστα μονάδων του φορέα, π.χ. για το ΥΠΕΝ:{' '}
        <a href="https://diavgeia.gov.gr/opendata/organizations/100015996/units.json" target="_blank" rel="noreferrer">opendata/organizations/100015996/units.json</a>.
        Χωρίς «απαιτείται τόπος» αρκεί ένα θέμα — για υπηρεσίες που καλύπτουν μόνο την περιοχή μας (π.χ. Δασαρχείο).
      </p>
      {value.map((u, i) => (
        <div className="row unit" key={i}>
          <Field label="Κωδικός"><input value={u.uid} inputMode="numeric" onChange={(e) => set(i, { uid: e.target.value.trim() })} /></Field>
          <Field label="Όνομα"><input value={u.label} onChange={(e) => set(i, { label: e.target.value })} /></Field>
          <label className="check"><input type="checkbox" checked={u.requirePlace} onChange={(e) => set(i, { requirePlace: e.target.checked })} /> Απαιτείται τόπος</label>
          <button type="button" className="link danger" onClick={() => onChange(value.filter((_, j) => j !== i))}>Αφαίρεση</button>
        </div>
      ))}
      <div className="actions">
        <button type="button" className="secondary" onClick={() => onChange([...value, { uid: '', label: '', requirePlace: true }])}>Προσθήκη μονάδας</button>
      </div>
    </fieldset>
  );
}

function MonitorSection() {
  const [cfg, setCfg] = useState<MonitorConfig | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    httpsCallable<unknown, MonitorConfig>(functions, 'getMonitorConfig')()
      .then((r) => setCfg(r.data))
      .catch((err) => setMsg(`Δεν φορτώθηκαν οι ρυθμίσεις: ${errorMessage(err)}`));
  }, []);

  if (!cfg) return <section className="card"><h2>Αυτόματη παρακολούθηση πηγών</h2>{msg ? <p className="error">{msg}</p> : <p className="muted">Φόρτωση…</p>}</section>;

  const d = cfg.diavgeia;
  const f = cfg.feeds;
  async function save() {
    const units = cfg!.diavgeia.units.filter((u) => /^\d+$/.test(u.uid));
    await setDoc(doc(db, 'config', 'monitor'), { ...cfg!, diavgeia: { ...cfg!.diavgeia, units } });
    setMsg('Αποθηκεύτηκε.');
  }

  return (
    <section className="card form">
      <h2>Αυτόματη παρακολούθηση πηγών</h2>
      <p className="muted">Ο έλεγχος τρέχει κάθε πρωί και ανοίγει εργασίες στη «Λίστα δράσεων».</p>

      <h3>Διαύγεια</h3>
      <label className="check"><input type="checkbox" checked={d.enabled} onChange={(e) => setCfg({ ...cfg, diavgeia: { ...d, enabled: e.target.checked } })} /> Ενεργή</label>
      <ListField label="Όροι αναζήτησης (στο θέμα της απόφασης)" value={d.searchTerms} onChange={(v) => setCfg({ ...cfg, diavgeia: { ...d, searchTerms: v } })} />
      <UnitsField value={d.units} onChange={(v) => setCfg({ ...cfg, diavgeia: { ...d, units: v } })} />
      <div className="row">
        <ListField label="Τόποι" value={d.placeKeywords} onChange={(v) => setCfg({ ...cfg, diavgeia: { ...d, placeKeywords: v } })} hint="Αρχή λέξης, χωρίς τόνους" />
        <ListField label="Θέματα" value={d.topicKeywords} onChange={(v) => setCfg({ ...cfg, diavgeia: { ...d, topicKeywords: v } })} hint="Αρχή λέξης, χωρίς τόνους" />
      </div>
      <p className="hint">Μια απόφαση κρατιέται αν το θέμα της περιέχει κάποιον τόπο <em>και</em> κάποιο θέμα (για μονάδες χωρίς «απαιτείται τόπος»: μόνο θέμα), ή κάποια από τις παρακάτω φράσεις.</p>
      <ListField label="Πάντα σχετικές φράσεις" value={d.alwaysInclude} onChange={(v) => setCfg({ ...cfg, diavgeia: { ...d, alwaysInclude: v } })} />
      <Field label="Πρώτος έλεγχος: αναρτήσεις των τελευταίων (ημέρες)" hint="Οι επόμενοι έλεγχοι συνεχίζουν από τον τελευταίο επιτυχημένο.">
        <input type="number" min={1} max={365} value={d.lookbackDays} onChange={(e) => setCfg({ ...cfg, diavgeia: { ...d, lookbackDays: Number(e.target.value) } })} />
      </Field>
      <DiavgeiaBackfill />

      <h3>Ροές ειδήσεων (RSS / Atom)</h3>
      <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => setCfg({ ...cfg, feeds: { ...f, enabled: e.target.checked } })} /> Ενεργές</label>
      <ListField label="Διευθύνσεις ροών" value={f.urls} onChange={(v) => setCfg({ ...cfg, feeds: { ...f, urls: v } })}
        hint="Ένα ανά γραμμή. Για Google Alerts: δημιουργήστε ειδοποίηση με «Παράδοση σε: Ροή RSS» και επικολλήστε τον σύνδεσμο." />
      <ListField label="Λέξεις-κλειδιά" value={f.keywords} onChange={(v) => setCfg({ ...cfg, feeds: { ...f, keywords: v } })} />

      <h3>Ανάλυση με AI (Gemini)</h3>
      <p className="hint">
        Διαβάζει το έγγραφο κάθε νέας εργασίας από Διαύγεια/ειδήσεις και προτείνει καταχώριση: κατηγορία, φορέα,
        εμβαδόν και όρια από πίνακες συντεταγμένων ΕΓΣΑ87, που ελέγχονται με το εμβαδόν της απόφασης.
        Κόστος: λίγα σεντς ανά έγγραφο. Απαιτεί Vertex AI (βλ. docs/SETUP.md).
      </p>
      <label className="check"><input type="checkbox" checked={cfg.ai.enabled} onChange={(e) => setCfg({ ...cfg, ai: { ...cfg.ai, enabled: e.target.checked } })} /> Αυτόματη ανάλυση νέων εργασιών</label>
      <label className="check"><input type="checkbox" checked={cfg.ai.autoDismissIrrelevant} onChange={(e) => setCfg({ ...cfg, ai: { ...cfg.ai, autoDismissIrrelevant: e.target.checked } })} /> Αυτόματο κλείσιμο εργασιών που το AI κρίνει άσχετες</label>
      <div className="row">
        <Field label="Μοντέλο" hint="Δοκιμασμένο: gemini-3.8-flash">
          <input value={cfg.ai.model} onChange={(e) => setCfg({ ...cfg, ai: { ...cfg.ai, model: e.target.value.trim() } })} />
        </Field>
        <Field label="Μέγιστες αναλύσεις ανά ημέρα">
          <input type="number" min={0} value={cfg.ai.maxPerDay} onChange={(e) => setCfg({ ...cfg, ai: { ...cfg.ai, maxPerDay: Number(e.target.value) } })} />
        </Field>
      </div>
      <AiUsage />

      <h3>Αυτοψίες</h3>
      <Field label="Εργασία αυτοψίας μετά από (μήνες χωρίς επιβεβαίωση)">
        <input type="number" min={1} value={cfg.staleVerificationMonths} onChange={(e) => setCfg({ ...cfg, staleVerificationMonths: Number(e.target.value) })} />
      </Field>
      <div className="actions"><button onClick={save}>Αποθήκευση ρυθμίσεων</button></div>
      {msg && <p className="notice">{msg}</p>}
    </section>
  );
}

interface MonitorState {
  diavgeiaCheckedUntil?: string;
  backfill?: { from: string; to: string; months: number; done: number; current?: string; running: boolean; scanned: number; created: number; errors: number };
}

/** Αναζήτηση στη Διαύγεια προς τα πίσω, ανά μήνα ανάρτησης. */
function DiavgeiaBackfill() {
  const state = useDoc<MonitorState>('config/monitorState');
  const [from, setFrom] = useState(region.fire.date);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const b = state?.backfill;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await httpsCallable(functions, 'backfillDiavgeiaNow', { timeout: 1_800_000 })({ from, to });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <strong>Αναζήτηση προς τα πίσω</strong>
      <p className="hint">
        Ψάχνει αποφάσεις που αναρτήθηκαν στο διάστημα (και εκδόθηκαν έως 6 μήνες νωρίτερα), ανά μήνα. Οι νέες
        εργασίες <em>δεν</em> αναλύονται αυτόματα με AI — αναλύστε τες μία-μία από τη Λίστα δράσεων. Διαρκεί
        μερικά λεπτά· οι εργασίες εμφανίζονται όσο προχωρά.
        {state?.diavgeiaCheckedUntil && ` Τελευταίος καθημερινός έλεγχος: ${state.diavgeiaCheckedUntil}.`}
      </p>
      <div className="row">
        <Field label="Από"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Έως"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="actions"><button className="secondary" onClick={run} disabled={busy}>{busy ? 'Αναζήτηση…' : 'Αναζήτηση'}</button></div>
      {b && (
        <p className={b.errors ? 'error' : 'notice'}>
          {b.running ? `${busy ? 'Σε εξέλιξη' : 'Σε εξέλιξη ή διακόπηκε'}: μήνας ${b.done + 1} από ${b.months}${b.current ? ` (${b.current})` : ''}` : `Ολοκληρώθηκε (${b.from} – ${b.to})`}
          {` · ${b.scanned} αποφάσεις, ${b.created} νέες εργασίες`}
          {b.errors ? ` · ${b.errors} αναζητήσεις απέτυχαν — ξανατρέξτε την αναζήτηση (οι υπάρχουσες εργασίες δεν διπλασιάζονται)` : ''}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function AiUsage() {
  const month = new Date().toISOString().slice(0, 7);
  const usage = useDoc<{ analyses?: number; inputTokens?: number; outputTokens?: number }>(`aiUsage/${month}`);
  if (!usage?.analyses) return <p className="hint">Καμία ανάλυση αυτόν τον μήνα.</p>;
  return (
    <p className="hint">
      Αυτόν τον μήνα: {usage.analyses} αναλύσεις, {Math.round((usage.inputTokens ?? 0) / 1000)}k tokens εισόδου και{' '}
      {Math.round((usage.outputTokens ?? 0) / 1000)}k εξόδου (μαζί με τα thinking tokens). Το ακριβές κόστος φαίνεται στο Billing του Google Cloud.
    </p>
  );
}

// --- Διαχειριστές ---------------------------------------------------------------

function AdminsSection() {
  const { user, refresh } = useAuth();
  const [admins, setAdmins] = useState<{ uid: string; email: string | null; name: string | null }[]>([]);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = () =>
    httpsCallable<unknown, { admins: typeof admins }>(functions, 'listAdmins')()
      .then((r) => setAdmins(r.data.admins))
      .catch((err) => setMsg(errorMessage(err)));
  useEffect(() => {
    load();
  }, []);

  async function setRole(targetEmail: string, admin: boolean) {
    setMsg(null);
    try {
      await httpsCallable(functions, 'setAdminRole')({ email: targetEmail, admin });
      setEmail('');
      await load();
      await refresh();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <section className="card">
      <h2>Διαχειριστές</h2>
      <ul className="plain">
        {admins.map((a) => (
          <li key={a.uid}>
            {a.name ?? a.email} <span className="muted">{a.email}</span>{' '}
            {a.uid !== user?.uid && a.email && <button className="link danger" onClick={() => setRole(a.email!, false)}>Αφαίρεση</button>}
          </li>
        ))}
      </ul>
      <form className="actions" onSubmit={(e) => { e.preventDefault(); setRole(email, true); }}>
        <input type="email" required placeholder="email (έχει συνδεθεί ήδη μία φορά)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button type="submit">Προσθήκη διαχειριστή</button>
      </form>
      {msg && <p className="error">{msg}</p>}
    </section>
  );
}
