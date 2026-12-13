import 'server-only';
import { createHash } from 'node:crypto';
import type { Lang } from '../../types';
import { contentMacs, keyringFrom, randomKeyring, seal, SealError, unseal, type Keyring } from '../../seal';
import { PAPER_STATUSES, type CleanSubmission, type PaperRecord, type StoredAnswer } from '../../submit';
import { isLang } from '../../i18n';
import { isObj } from '../../submit/check';

/**
 * The store's side of encryption at rest (lib/seal.ts), the only file of the store that imports it. Everything about the
 * person is sealed into one envelope bound to the row's submit key (sealForm), and opened again only for the desk
 * (openContent), which also reads the plain columns of rows written before encryption. A form that cannot be opened is
 * shown as unreadable and logged once, by its reason code only.
 */

export { keyringFrom, randomKeyring, type Keyring };

/** A skill id longer than this is not one: the content is unreadable. */
const MAX_SKILL_ID = 80;
/** An unreadable form is remembered by its reason and the last characters of its envelope (or submit key). */
const REPORT_ID_CHARS = 48;
/** At most this many unreadable forms are remembered; then the list starts again. */
const MAX_REPORTED = 1000;

/** The browser's submission id is never stored: only its SHA-256, so the counter's data cannot be used to rewrite a form. */
export const submitKey = (submissionId: string): string => createHash('sha256').update(`form-mitra:${submissionId}`).digest('hex');

/** What is sealed: everything about the person, as one envelope. */
export interface FormContent {
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
}
/** A form, sealed for the row with this submit key, and its content MACs (current key first, then the previous one, if any). */
interface SealedForm {
  sealed: string;
  macs: string[];
}

export function sealForm(ring: Keyring, key: string, f: CleanSubmission): SealedForm {
  const content: FormContent = { skillId: f.skillId, lang: f.lang, answers: f.answers, papers: f.papers };
  return { sealed: seal(ring, key, JSON.stringify(content)), macs: contentMacs(ring, key, content) };
}

const optStr = (v: unknown) => v === undefined || typeof v === 'string';
/** True when decrypted (or legacy) content has the shape the desk reads; anything else is shown as unreadable. */
function isContent(c: unknown): c is FormContent {
  if (!isObj(c) || typeof c.skillId !== 'string' || !c.skillId || c.skillId.length > MAX_SKILL_ID || !isLang(c.lang)) return false;
  if (!isObj(c.answers) || !Array.isArray(c.papers)) return false;
  const answersOk = Object.values(c.answers).every((a) => isObj(a) && typeof a.value === 'string' && optStr(a.latin) && optStr(a.local));
  const papersOk = c.papers.every((p) => isObj(p) && typeof p.id === 'string' && PAPER_STATUSES.includes(p.status as never) && optStr(p.alt));
  return answersOk && papersOk;
}

const UNREADABLE: FormContent = { skillId: '', lang: 'en', answers: {}, papers: [] };
/** The forms already reported as unreadable (by a short piece of the envelope): the desk lists every few seconds. */
const reported = new Set<string>();
/**
 * Logged when a kept form cannot be decrypted: the reason code only, never the row or a value. Once per form in this
 * process, so a desk polling its list does not repeat it every few seconds for a day.
 */
function unreadableLog(code: string, which: string): void {
  const id = `${code}:${which.slice(-REPORT_ID_CHARS)}`;
  if (reported.has(id)) return;
  if (reported.size >= MAX_REPORTED) reported.clear();
  reported.add(id);
  if (process.env.NODE_ENV !== 'test') console.error(`[store] a kept form could not be decrypted (${code})`);
}

/** The person's data of a row: decrypted from its envelope, or from the plain columns of a row written before encryption. */
export function openContent(ring: Keyring, key: string, sealed: string | null | undefined, legacy: unknown): { content: FormContent; unreadable: boolean } {
  if (sealed == null) {
    if (isContent(legacy)) return { content: legacy, unreadable: false };
    unreadableLog('legacy', key);
    return { content: UNREADABLE, unreadable: true };
  }
  try {
    const c: unknown = JSON.parse(unseal(ring, key, sealed));
    if (isContent(c)) return { content: c, unreadable: false };
    unreadableLog('shape', sealed);
  } catch (e) {
    unreadableLog(e instanceof SealError ? e.code : 'json', sealed);
  }
  return { content: UNREADABLE, unreadable: true };
}
