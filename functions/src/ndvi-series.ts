/**
 * Εποχική σύγκριση NDVI: η βλάστηση αλλάζει πολύ μέσα στη χρονιά (στην Αττική το φθινόπωρο είναι
 * σχεδόν πάντα πιο πράσινο από το καλοκαίρι), οπότε συγκρίνουμε το τρέχον παράθυρο με το ΙΔΙΟ
 * ημερολογιακό παράθυρο των ετών πριν την πυρκαγιά.
 */

export type Window = [start: string, end: string];

/** Πόσα έτη πριν την πυρκαγιά αποτελούν τη βάση σύγκρισης. */
export const BASELINE_YEARS = 5;
export const CURRENT_WINDOW_DAYS = 60;

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

function shiftYears(d: Date, years: number): Date {
  const out = new Date(d);
  out.setUTCFullYear(d.getUTCFullYear() + years);
  return out;
}

/** Το τρέχον παράθυρο και το ίδιο παράθυρο για κάθε έτος από (έτος πυρκαγιάς − 5) έως φέτος. */
export function seasonalWindows(now: Date, fireDate: string): { current: Window; years: { year: number; window: Window }[] } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end.getTime() - CURRENT_WINDOW_DAYS * DAY);
  const fireYear = Number(fireDate.slice(0, 4));
  const thisYear = end.getUTCFullYear();
  const years = [];
  for (let y = fireYear - BASELINE_YEARS; y <= thisYear; y++) {
    const delta = y - thisYear;
    years.push({ year: y, window: [iso(shiftYears(start, delta)), iso(shiftYears(end, delta))] as Window });
  }
  return { current: [iso(start), iso(end)], years };
}

export interface NdviSummary {
  current: number | null;
  currentWindow: Window;
  /** Μέσος όρος, ελάχιστο και μέγιστο της ίδιας εποχής στα έτη πριν την πυρκαγιά */
  baseline: { mean: number; min: number; max: number; years: number[] } | null;
  /** current − baseline.mean */
  difference: number | null;
  series: { year: number; value: number | null }[];
  fireYear: number;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export function summarizeSeries(series: { year: number; value: number | null }[], currentWindow: Window, fireDate: string): NdviSummary {
  const fireYear = Number(fireDate.slice(0, 4));
  const before = series.filter((s) => s.year < fireYear && typeof s.value === 'number') as { year: number; value: number }[];
  const current = series[series.length - 1]?.value ?? null;
  const baseline = before.length
    ? {
        mean: round(before.reduce((a, s) => a + s.value, 0) / before.length),
        min: Math.min(...before.map((s) => s.value)),
        max: Math.max(...before.map((s) => s.value)),
        years: before.map((s) => s.year),
      }
    : null;
  return {
    current,
    currentWindow,
    baseline,
    difference: current !== null && baseline ? round(current - baseline.mean) : null,
    series,
    fireYear,
  };
}
