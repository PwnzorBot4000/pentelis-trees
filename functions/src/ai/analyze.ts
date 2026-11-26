import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { db } from '../admin.js';
import type { MonitorConfig } from '../monitor/config.js';
import { region } from '../region.js';
import { generateJson, type Part } from './gemini.js';
import { validatePolygons } from './geometry.js';
import { EXTRACTION_SCHEMA, extractionPrompt, type AiExtraction } from './schema.js';

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PDF_PAGES = 40;
const MAX_ARTICLE_CHARS = 30_000;

interface TaskDoc {
  source: string;
  url: string | null;
  dedupeKey?: string;
  ada?: string;
  status: string;
  ai?: { status?: string };
}

function stripHtml(html: string): string {
  const body = html.match(/<article[\s\S]*<\/article>/i)?.[0] ?? html;
  return body
    .replace(/<(script|style|nav|header|footer)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#?[a-z0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function sourceParts(task: TaskDoc): Promise<Part[]> {
  if (task.source === 'diavgeia') {
    const ada = task.ada ?? task.dedupeKey?.replace(/^diavgeia:/, '');
    if (!ada) throw new Error('Λείπει ο ΑΔΑ');
    const res = await fetch(`https://diavgeia.gov.gr/doc/${encodeURIComponent(ada)}`);
    if (!res.ok) throw new Error(`Διαύγεια HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Η Διαύγεια δεν επέστρεψε PDF');
    if (buf.length > MAX_PDF_BYTES) throw new Error('Το PDF είναι πολύ μεγάλο για αυτόματη ανάλυση');
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    if (pages > MAX_PDF_PAGES) throw new Error(`Το PDF έχει ${pages} σελίδες (όριο ${MAX_PDF_PAGES}) — χειροκίνητος έλεγχος`);
    return [{ inlineData: { mimeType: 'application/pdf', data: buf.toString('base64') } }, { text: extractionPrompt() }];
  }
  if (task.source === 'feed' && task.url) {
    const res = await fetch(task.url, { headers: { 'User-Agent': 'pentelis-trees-monitor/1.0' } });
    if (!res.ok) throw new Error(`Άρθρο HTTP ${res.status}`);
    const text = stripHtml(await res.text()).slice(0, MAX_ARTICLE_CHARS);
    return [{ text: `${extractionPrompt()}\n\nΚείμενο άρθρου (${task.url}):\n${text}` }];
  }
  throw new Error('Η εργασία δεν έχει έγγραφο για ανάλυση');
}

/** Δεσμεύει μία ανάλυση από το ημερήσιο όριο· false αν έχει εξαντληθεί. */
async function reserveDailySlot(maxPerDay: number): Promise<boolean> {
  const ref = db.collection('aiUsage').doc(new Date().toISOString().slice(0, 10));
  return db.runTransaction(async (tx) => {
    const count = ((await tx.get(ref)).get('count') as number | undefined) ?? 0;
    if (count >= maxPerDay) return false;
    tx.set(ref, { count: count + 1 }, { merge: true });
    return true;
  });
}

/** Αναλύει το έγγραφο μιας εργασίας με Gemini και αποθηκεύει πρόταση στο task.ai. */
export async function analyzeTask(taskId: string, cfg: MonitorConfig['ai'], force = false): Promise<void> {
  const ref = db.collection('tasks').doc(taskId);
  const task = (await ref.get()).data() as TaskDoc | undefined;
  if (!task || (task.source !== 'diavgeia' && task.source !== 'feed')) return;
  if (!force && task.ai?.status === 'done') return;

  if (!(await reserveDailySlot(cfg.maxPerDay))) {
    await ref.update({ ai: { status: 'skipped', error: `Ημερήσιο όριο αναλύσεων (${cfg.maxPerDay}) — δοκιμάστε αύριο ή αυξήστε το στις Ρυθμίσεις`, at: FieldValue.serverTimestamp() } });
    return;
  }
  await ref.update({ ai: { status: 'running', model: cfg.model, at: FieldValue.serverTimestamp() } });

  try {
    const parts = await sourceParts(task);
    const { data, usage } = await generateJson<AiExtraction>(cfg.model, parts, EXTRACTION_SCHEMA);
    const validation = validatePolygons(data.polygons ?? [], data.statedAreaSquareMeters, region.bbox);
    const update: Record<string, unknown> = {
      ai: { status: 'done', model: cfg.model, at: FieldValue.serverTimestamp(), result: data, validation, usage },
    };
    if (!data.relevant && cfg.autoDismissIrrelevant && task.status === 'open') {
      Object.assign(update, { status: 'dismissed', closedBy: 'ai', closedAt: FieldValue.serverTimestamp() });
    }
    await ref.update(update);
    const month = new Date().toISOString().slice(0, 7);
    await db.collection('aiUsage').doc(month).set({
      analyses: FieldValue.increment(1),
      inputTokens: FieldValue.increment(usage.inputTokens),
      outputTokens: FieldValue.increment(usage.outputTokens + usage.thinkingTokens),
    }, { merge: true });
  } catch (err) {
    logger.warn('Αποτυχία ανάλυσης AI', { taskId, err: String(err) });
    await ref.update({ ai: { status: 'error', model: cfg.model, error: (err as Error).message, at: FieldValue.serverTimestamp() } });
  }
}
