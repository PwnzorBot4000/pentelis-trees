import { logger } from 'firebase-functions';
import { createTaskOnce } from '../tasks.js';
import { containsAny, isoDate, truncate } from '../text.js';
import type { MonitorConfig } from './config.js';

const API = 'https://diavgeia.gov.gr/opendata/search.json';
const PAGE_SIZE = 100;
/** Ασφάλεια: έως 5.000 αποφάσεις ανά όρο και ανά διάστημα */
const MAX_PAGES = 50;
const DAY = 86_400_000;
/**
 * Το API κόβει σιωπηλά το εύρος ημερομηνίας έκδοσης στις ~180 ημέρες (και, αν δεν δοθεί, εφαρμόζει
 * τους τελευταίους 6 μήνες). Αναζητούμε λοιπόν με ημερομηνία ανάρτησης και δεχόμαστε αποφάσεις που
 * εκδόθηκαν έως 179 ημέρες πριν το τέλος του διαστήματος — δηλαδή και όσες αναρτήθηκαν καθυστερημένα.
 */
const ISSUE_WINDOW_DAYS = 179;

interface Decision {
  ada: string;
  subject: string;
  issueDate: number;
  organizationId: string;
  decisionTypeId: string;
}

/** Διάστημα ημερομηνιών ανάρτησης [from, to) */
export interface DateRange {
  from: Date;
  to: Date;
}

export interface CheckResult {
  scanned: number;
  created: number;
  errors: number;
}

export function isRelevant(subject: string, cfg: MonitorConfig['diavgeia']): boolean {
  if (containsAny(subject, cfg.alwaysInclude)) return true;
  return containsAny(subject, cfg.placeKeywords) && containsAny(subject, cfg.topicKeywords);
}

/** Οι παράμετροι ημερομηνιών μιας αναζήτησης (ανάρτηση στο range, έκδοση έως 179 ημέρες πριν το τέλος). */
export function dateParams(range: DateRange): Record<string, string> {
  return {
    from_date: isoDate(range.from),
    to_date: isoDate(range.to),
    from_issue_date: isoDate(new Date(range.to.getTime() - ISSUE_WINDOW_DAYS * DAY)),
    to_issue_date: isoDate(range.to),
  };
}

async function search(term: string, range: DateRange): Promise<Decision[]> {
  const out: Decision[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(API);
    url.searchParams.set('subject', term);
    for (const [k, v] of Object.entries(dateParams(range))) url.searchParams.set(k, v);
    url.searchParams.set('size', String(PAGE_SIZE));
    url.searchParams.set('page', String(page));
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Διαύγεια ${res.status} για «${term}»`);
    const body = (await res.json()) as { decisions?: Decision[] };
    const decisions = body.decisions ?? [];
    out.push(...decisions);
    if (decisions.length < PAGE_SIZE) return out;
    await new Promise((r) => setTimeout(r, 150)); // ευγένεια προς το δημόσιο API
  }
  logger.warn('Διαύγεια: έφτασε το όριο σελίδων', { term, range: dateParams(range) });
  return out;
}

/**
 * Ψάχνει στη Διαύγεια αποφάσεις που αναρτήθηκαν στο διάστημα και ανοίγει εργασία για κάθε νέα σχετική.
 * Με skipAi οι εργασίες δεν αναλύονται αυτόματα με AI (π.χ. μαζική αναζήτηση προς τα πίσω).
 */
export async function checkDiavgeia(cfg: MonitorConfig['diavgeia'], range: DateRange, opts: { skipAi?: boolean } = {}): Promise<CheckResult> {
  const seen = new Map<string, Decision>();
  let errors = 0;
  for (const term of cfg.searchTerms) {
    try {
      for (const d of await search(term, range)) seen.set(d.ada, d);
    } catch (err) {
      errors++;
      logger.warn('Αποτυχία αναζήτησης στη Διαύγεια', { term, err: String(err) });
    }
  }

  let created = 0;
  for (const d of seen.values()) {
    const subject = d.subject.replace(/\s+/g, ' ').trim();
    if (!isRelevant(subject, cfg)) continue;
    const ok = await createTaskOnce(`diavgeia:${d.ada}`, {
      source: 'diavgeia',
      title: `Διαύγεια: ${truncate(subject, 140)}`,
      body:
        `Νέα απόφαση (ΑΔΑ ${d.ada}, ${isoDate(new Date(d.issueDate))}).\n\n${subject}\n\n` +
        'Ελέγξτε αν αφορά φύτευση, σποροφύτευση, παραχώρηση έκτασης ή κήρυξη αναδασωτέας. ' +
        'Αν ναι, καταχωρίστε την έκταση/το γεγονός στον χάρτη (με σύνδεσμο στην απόφαση ως πηγή). ' +
        'Αν το ΦΕΚ ή η μελέτη έχει συνημμένο τοπογραφικό, χρησιμοποιήστε το για τα όρια.',
      url: `https://diavgeia.gov.gr/decision/view/${encodeURIComponent(d.ada)}`,
      ada: d.ada,
      ...(opts.skipAi ? { skipAi: true } : {}),
    });
    if (ok) created++;
  }
  return { scanned: seen.size, created, errors };
}

/** Χωρίζει ένα διάστημα σε ημερολογιακούς μήνες (για την αναζήτηση προς τα πίσω). */
export function monthChunks(range: DateRange): DateRange[] {
  const chunks: DateRange[] = [];
  let from = range.from;
  while (from < range.to) {
    const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
    const to = next < range.to ? next : range.to;
    chunks.push({ from, to });
    from = to;
  }
  return chunks;
}
