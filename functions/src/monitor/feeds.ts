import { XMLParser } from 'fast-xml-parser';
import { logger } from 'firebase-functions';
import { createTaskOnce } from '../tasks.js';
import { containsAny, truncate } from '../text.js';
import type { MonitorConfig } from './config.js';

interface FeedItem {
  title: string;
  link: string;
  summary: string;
  date: string | null;
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'object' && v && '#text' in v ? String((v as { '#text': unknown })['#text']) : '';
const stripHtml = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

/** Διαβάζει RSS 2.0 ή Atom (π.χ. Google Alerts). */
export function parseFeed(xml: string): FeedItem[] {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(xml);
  if (doc.rss) {
    return asArray(doc.rss.channel?.item).map((it: Record<string, unknown>) => ({
      title: stripHtml(text(it.title)),
      link: text(it.link).trim(),
      summary: stripHtml(text(it.description)),
      date: text(it.pubDate) || null,
    }));
  }
  if (doc.feed) {
    return asArray(doc.feed.entry).map((it: Record<string, unknown>) => {
      const links = asArray(it.link as Record<string, string> | Record<string, string>[]);
      const href = links.find((l) => !l['@rel'] || l['@rel'] === 'alternate')?.['@href'] ?? '';
      return {
        title: stripHtml(text(it.title)),
        link: unwrapGoogleRedirect(href),
        summary: stripHtml(text(it.content) || text(it.summary)),
        date: text(it.published) || text(it.updated) || null,
      };
    });
  }
  return [];
}

/** Τα Google Alerts τυλίγουν τους συνδέσμους σε google.com/url?url=... */
function unwrapGoogleRedirect(href: string): string {
  try {
    const u = new URL(href);
    if (u.hostname.endsWith('google.com') && u.pathname === '/url') return u.searchParams.get('url') ?? href;
  } catch {
    /* όχι έγκυρο URL */
  }
  return href;
}

export async function checkFeeds(cfg: MonitorConfig['feeds']): Promise<{ scanned: number; created: number }> {
  if (!cfg.enabled) return { scanned: 0, created: 0 };
  let scanned = 0;
  let created = 0;
  for (const feedUrl of cfg.urls) {
    let items: FeedItem[];
    try {
      const res = await fetch(feedUrl, { headers: { 'User-Agent': 'pentelis-trees-monitor/1.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      items = parseFeed(await res.text());
    } catch (err) {
      logger.warn('Αποτυχία ανάγνωσης ροής', { feedUrl, err: String(err) });
      continue;
    }
    scanned += items.length;
    for (const it of items) {
      if (!it.link || !containsAny(`${it.title} ${it.summary}`, cfg.keywords)) continue;
      const host = new URL(feedUrl).hostname;
      const ok = await createTaskOnce(`feed:${it.link}`, {
        source: 'feed',
        title: `Είδηση (${host}): ${truncate(it.title, 140)}`,
        body:
          `${truncate(it.summary, 600)}\n\n` +
          'Ελέγξτε αν αναφέρει φύτευση/δέσμευση έκτασης με συγκεκριμένη θέση, φορέα ή αριθμό φυτών. ' +
          'Αν ναι, καταχωρίστε τη στον χάρτη με πηγή τον σύνδεσμο. Αν η θέση δεν είναι σαφής, ' +
          'καταχωρίστε την ως «κατά προσέγγιση» και ζητήστε όρια από τον φορέα.',
        url: it.link,
      });
      if (ok) created++;
    }
  }
  return { scanned, created };
}
