import type { ReactNode } from 'react';
import { useStorageUrl } from '../data/hooks';
import { STATUS_COLORS } from '../map/MapView';
import { VERIFICATION_LABELS, type VerificationState } from '../map/geo';
import { STATUS_LABELS, type AreaStatus } from '../types';

export function StatusBadge({ status }: { status: AreaStatus }) {
  return (
    <span className="badge" style={{ background: STATUS_COLORS[status] }}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function VerificationBadge({ state }: { state: VerificationState }) {
  return <span className={`badge outline v-${state}`}>{VERIFICATION_LABELS[state]}</span>;
}

export function Photo({ path, alt }: { path: string; alt: string }) {
  const url = useStorageUrl(path);
  if (!url) return <div className="photo placeholder" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="photo">
      <img src={url} alt={alt} loading="lazy" />
    </a>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return d ? `${d}/${m}/${y}` : iso;
}

export function linesToList(s: string): string[] {
  return s.split('\n').map((x) => x.trim()).filter(Boolean);
}

/** Κατανοητό μήνυμα για σφάλματα, ιδίως από callable functions (όπου το «internal» σημαίνει συνήθως ότι το αίτημα δεν έφτασε). */
export function errorMessage(err: unknown): string {
  const e = err as { code?: string; message?: string };
  switch (e.code) {
    case 'functions/internal':
    case 'functions/unavailable':
      return 'Δεν ήταν δυνατή η επικοινωνία με τον server (Cloud Functions). Αν επιμένει, δείτε docs/SETUP.md → «Σφάλμα internal / CORS».';
    case 'functions/permission-denied':
    case 'permission-denied':
      return 'Δεν έχετε δικαίωμα. Αν μόλις γίνατε διαχειριστής, αποσυνδεθείτε και συνδεθείτε ξανά.';
    case 'functions/unauthenticated':
      return 'Απαιτείται σύνδεση.';
    default:
      return e.message ?? String(err);
  }
}
