import { logger } from 'firebase-functions';
import { createTaskOnce } from '../tasks.js';
import { containsAny, isoDate, truncate } from '../text.js';
import type { MonitorConfig } from './config.js';

const API = 'https://diavgeia.gov.gr/opendata/search.json';
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

interface Decision {
  ada: string;
  subject: string;
  issueDate: number;
  organizationId: string;
  decisionTypeId: string;
}

export function isRelevant(subject: string, cfg: MonitorConfig['diavgeia']): boolean {
  if (containsAny(subject, cfg.alwaysInclude)) return true;
  return containsAny(subject, cfg.placeKeywords) && containsAny(subject, cfg.topicKeywords);
}

async function search(term: string, fromDate: string): Promise<Decision[]> {
  const out: Decision[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(API);
    url.searchParams.set('subject', term);
    url.searchParams.set('from_issue_date', fromDate);
    url.searchParams.set('size', String(PAGE_SIZE));
    url.searchParams.set('page', String(page));
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Διαύγεια ${res.status} για «${term}»`);
    const body = (await res.json()) as { decisions?: Decision[]; info?: { total?: number } };
    const decisions = body.decisions ?? [];
    out.push(...decisions);
    if (decisions.length < PAGE_SIZE) break;
  }
  return out;
}

/** Ψάχνει στη Διαύγεια και ανοίγει εργασία για κάθε νέα σχετική απόφαση. */
export async function checkDiavgeia(cfg: MonitorConfig['diavgeia'], now = new Date()): Promise<{ scanned: number; created: number }> {
  if (!cfg.enabled) return { scanned: 0, created: 0 };
  const fromDate = isoDate(new Date(now.getTime() - cfg.lookbackDays * 86_400_000));
  const seen = new Map<string, Decision>();
  for (const term of cfg.searchTerms) {
    try {
      for (const d of await search(term, fromDate)) seen.set(d.ada, d);
    } catch (err) {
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
    });
    if (ok) created++;
  }
  return { scanned: seen.size, created };
}
