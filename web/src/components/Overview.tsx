import { useAuth } from '../auth';
import { region } from '../region';
import { href } from '../route';
import { FIRE_COLOR, OLD_FIRE_COLOR, STATUS_COLORS, UNCOVERED_COLOR } from '../map/MapView';
import { formatStremmata, verificationState, VERIFICATION_LABELS, type Coverage, type VerificationState } from '../map/geo';
import { STATUS_LABELS, type Area, type AreaStatus, type Layer } from '../types';
import { StatusBadge, VerificationBadge } from './common';

export interface Filters {
  statuses: Set<AreaStatus>;
  verification: Set<VerificationState>;
  organization: string;
  showUncovered: boolean;
}

interface Props {
  areas: Area[];
  totalAreas: number;
  error: string | null;
  coverage: Coverage;
  hasFire: boolean;
  organizations: string[];
  filters: Filters;
  onFilters: (f: Filters) => void;
  fireLayers: Layer[];
  hiddenLayers: Set<string>;
  onToggleLayer: (id: string) => void;
  onNewArea: () => void;
  onReport: () => void;
}

function toggle<T>(set: Set<T>, v: T): Set<T> {
  const n = new Set(set);
  if (n.has(v)) n.delete(v); else n.add(v);
  return n;
}

export function Overview(p: Props) {
  const { user, isAdmin, signIn } = useAuth();
  const f = p.filters;
  const sorted = [...p.areas].sort((a, b) => a.name.localeCompare(b.name, 'el'));

  return (
    <div className="panel">
      <p className="intro">{region.intro}</p>

      {p.hasFire && (
        <div className="stats">
          <div><strong>{formatStremmata(p.coverage.burnedM2)}</strong><span>καμένη έκταση</span></div>
          <div><strong>{formatStremmata(p.coverage.plantedM2)}</strong><span>φυτεμένες (με όρια)</span></div>
          <div><strong>{formatStremmata(p.coverage.committedM2)}</strong><span>δεσμευμένες</span></div>
          <div><strong>{formatStremmata(p.coverage.uncoveredM2)}</strong><span>χωρίς καταγραφή</span></div>
        </div>
      )}

      <div className="actions">
        {isAdmin && <button onClick={p.onNewArea}>+ Νέα έκταση</button>}
        {user ? (
          <button className="secondary" onClick={p.onReport}>Αναφορά αυτόπτη</button>
        ) : (
          <button className="secondary" onClick={() => signIn().catch((e) => alert(e.message))}>Σύνδεση για αναφορά αυτόπτη</button>
        )}
      </div>

      <details className="filters" open>
        <summary>Φίλτρα και επίπεδα</summary>
        <fieldset>
          <legend>Κατάσταση</legend>
          {(Object.keys(STATUS_LABELS) as AreaStatus[]).map((s) => (
            <label key={s} className="check">
              <input type="checkbox" checked={f.statuses.has(s)} onChange={() => p.onFilters({ ...f, statuses: toggle(f.statuses, s) })} />
              <span className="swatch" style={{ background: STATUS_COLORS[s] }} />
              {STATUS_LABELS[s]}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Οπτική επιβεβαίωση</legend>
          {(Object.keys(VERIFICATION_LABELS) as VerificationState[]).map((v) => (
            <label key={v} className="check">
              <input type="checkbox" checked={f.verification.has(v)} onChange={() => p.onFilters({ ...f, verification: toggle(f.verification, v) })} />
              {VERIFICATION_LABELS[v]}
            </label>
          ))}
          <p className="hint">Στον χάρτη, οι επιβεβαιωμένες εκτάσεις έχουν έντονο χρώμα και περίγραμμα, οι υπόλοιπες αχνό.</p>
        </fieldset>
        {p.organizations.length > 0 && (
          <fieldset>
            <legend>Φορέας</legend>
            <select value={f.organization} onChange={(e) => p.onFilters({ ...f, organization: e.target.value })}>
              <option value="">Όλοι</option>
              {p.organizations.map((o) => <option key={o}>{o}</option>)}
            </select>
          </fieldset>
        )}
        <fieldset>
          <legend>Επίπεδα</legend>
          {p.fireLayers.map((l, i) => (
            <label key={l.id} className="check">
              <input type="checkbox" checked={!p.hiddenLayers.has(l.id)} onChange={() => p.onToggleLayer(l.id)} />
              <span className="swatch hatch" style={{ color: i === 0 ? FIRE_COLOR : OLD_FIRE_COLOR }} />
              {l.name}
            </label>
          ))}
          {p.fireLayers.length > 1 && (
            <div className="check legend">
              <span className="swatch hatch cross" style={{ color: FIRE_COLOR, ['--cross' as string]: OLD_FIRE_COLOR }} />
              Κάηκε περισσότερες από μία φορές
            </div>
          )}
          {p.hasFire && (
            <label className="check">
              <input type="checkbox" checked={f.showUncovered} onChange={() => p.onFilters({ ...f, showUncovered: !f.showUncovered })} />
              <span className="swatch" style={{ background: UNCOVERED_COLOR, opacity: 0.5 }} />
              Καμένο χωρίς καταγεγραμμένη φύτευση/δέσμευση
            </label>
          )}
          <p className="hint">
            «Χωρίς καταγραφή» δεν σημαίνει ότι επιτρέπεται φύτευση: κάθε εξόρμηση χρειάζεται έγκριση της
            αρμόδιας δασικής υπηρεσίας ({region.forestService}), που ορίζει και τα είδη. Σε εκτάσεις που κάηκαν μία φορά το πεύκο συχνά
            αναγεννάται μόνο του· προτεραιότητα έχουν όσες έχουν καεί επανειλημμένα.
          </p>
        </fieldset>
      </details>

      <h2>Εκτάσεις ({p.areas.length}{p.areas.length !== p.totalAreas ? ` από ${p.totalAreas}` : ''})</h2>
      {p.error && <p className="error">{p.error}</p>}
      <ul className="area-list">
        {sorted.map((a) => (
          <li key={a.id}>
            <a href={href({ areaId: a.id })}>
              <span className="name">{a.name}{a.precision === 'approximate' && <span className="muted"> · κατά προσέγγιση</span>}</span>
              <span className="meta">
                <StatusBadge status={a.summary?.status ?? 'unassigned'} />
                <VerificationBadge state={verificationState(a)} />
                {a.summary?.declaredDate && <span className="badge outline">Αναδασωτέα</span>}
              </span>
              {a.summary?.organizations.length ? <span className="orgs">{a.summary.organizations.join(', ')}</span> : null}
            </a>
          </li>
        ))}
      </ul>
      {!user && <p className="hint">Οι διαχειριστές και οι αυτόπτες συνδέονται με λογαριασμό Google.</p>}
    </div>
  );
}
