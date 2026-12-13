import type { Lang, SkillField } from '../types';
import { getSkill } from '../skills';
import { nameForms, parseByType, parseName } from '../parsers';
import { maskPrivateNumbers } from '../privacy';
import { altsOf } from '../papers';
import { PAPER_STATUSES, type PaperRecord, type PaperStatus } from './papers';
import { keepable, SUBMISSION_ID, type CleanSubmission, type StoredAnswer } from './payload';

/**
 * The server's check of a sent form (app/api/submit): checkSubmission takes the parsed request body and gives the form
 * to keep, or why it was refused. The browser is never trusted: every value is parsed again with the engine's own parsers.
 * isObj and isLang are the shape checks the store reuses on what it decrypts (lib/adapters/store/sealing.ts).
 */

/** A whole request body may be at most this long (a full form is about 2 KB). */
export const MAX_BODY_BYTES = 16_384;
const MAX_VALUE = 120;
const MAX_NAME_FORM = 80;
/** The paper brought instead: an id such as `ration_card`, never free text. */
const ALT_ID = /^[a-z0-9_]{1,40}$/;
/** The only characters a kept name (and its two spellings) may hold: letters, their marks, spaces, dot, apostrophe, dash. */
const NAME_CHARS = /^[\p{L}\p{M}\s.'-]+$/u;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** Types whose parser gives one exact form: the value kept must be that form, as the engine stored it. */
const EXACT = new Set(['regno', 'date', 'amount', 'digits']);

export type Rejection =
  | 'bad_json' | 'too_large' | 'bad_id' | 'unknown_skill' | 'bad_lang' | 'bad_answers' | 'unknown_field' | 'unconfirmed'
  | 'bad_value' | 'private_field' | 'private_number' | 'bad_papers' | 'unknown_paper' | 'bad_paper' | 'missing_field';

/** A plain object: not null, not an array. */
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** One of the app's three languages. */
export const isLang = (v: unknown): v is Lang => v === 'gu' || v === 'hi' || v === 'en';
const own = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const cleanStr = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').trim();
  return s && s.length <= max && !CONTROL.test(s) ? s : null;
};

/** One answer checked again with the engine's own parsers and the skill's pattern. A string is the reason it was refused. */
function cleanAnswer(f: SkillField, raw: unknown): StoredAnswer | Rejection {
  if (!isObj(raw)) return 'bad_answers';
  if (raw.confirmed !== true) return 'unconfirmed';
  if (!keepable(f)) return 'private_field';
  const value = cleanStr(raw.value, MAX_VALUE);
  if (!value) return 'bad_value';
  // An Aadhaar- or mobile-shaped number is never kept, in any field (a field that takes long numbers keeps other long ones).
  if (maskPrivateNumbers(value, { allowLong: !!f.allowLongNumbers }).masked) return 'private_number';
  const parsed = parseByType(f.type, value);
  if (!parsed) return 'bad_value';
  if (EXACT.has(f.type) && parsed.value !== value) return 'bad_value';
  if (f.pattern && !new RegExp(f.pattern).test(value)) return 'bad_value';
  if (f.type !== 'person_name') return { value };
  const forms = nameForms(value);
  const latin = raw.latin === undefined ? forms.latin : cleanStr(raw.latin, MAX_NAME_FORM);
  const local = raw.local === undefined ? forms.local : cleanStr(raw.local, MAX_NAME_FORM);
  if (!latin || !local) return 'bad_value';
  if (maskPrivateNumbers(`${latin} ${local}`).masked) return 'private_number';
  // The name and both spellings must each read as a name to the engine's own parser, with nothing but name characters.
  if (![value, latin, local].every((n) => NAME_CHARS.test(n) && parseName(n) !== null)) return 'bad_value';
  return { value, latin, local };
}

/** The papers list in the skill's order, one entry per paper; a paper the browser left out is 'unknown'. */
function cleanPapers(skillId: string, raw: unknown): PaperRecord[] | Rejection {
  const sk = getSkill(skillId)!;
  if (!Array.isArray(raw) || raw.length > sk.documents.length) return 'bad_papers';
  const seen = new Map<string, PaperRecord>();
  for (const p of raw) {
    if (!isObj(p) || typeof p.id !== 'string') return 'bad_paper';
    const doc = sk.documents.find((d) => d.id === p.id);
    if (!doc) return 'unknown_paper';
    if (seen.has(doc.id) || !PAPER_STATUSES.includes(p.status as PaperStatus)) return 'bad_paper';
    const status = p.status as PaperStatus;
    let alt: string | null = null;
    if (status === 'alt') {
      alt = typeof p.alt === 'string' && ALT_ID.test(p.alt) ? p.alt : null;
      if (!alt) return 'bad_paper';
      if (maskPrivateNumbers(alt.replace(/_/g, ' ')).masked) return 'private_number';
      // Only a kind of paper this form's paper lists as accepted instead (docs/papers-sources.md, skills/*.json).
      if (!altsOf(doc).includes(alt)) return 'bad_paper';
    } else if (p.alt !== undefined) return 'bad_paper';
    seen.set(doc.id, { id: doc.id, status, ...(alt ? { alt } : {}) });
  }
  return sk.documents.map((d) => ({ ...(seen.get(d.id) ?? { id: d.id, status: 'unknown' as const }), ...(d.required === false ? { optional: true as const } : {}) }));
}

/**
 * The server's check of a submitted form. Never trusts the browser: a known form that Mitra can fill, only that form's
 * fields, every field the counter may keep present and confirmed (a form with answers missing is printed for an employee
 * instead, never sent), every value parsed again by the engine's parsers (and the skill's pattern), no private number
 * anywhere, known papers only, and short strings. Unknown keys inside an answer are dropped; anything else wrong refuses
 * the whole form.
 */
export function checkSubmission(raw: unknown): { ok: true; value: CleanSubmission } | { ok: false; error: Rejection } {
  const no = (error: Rejection) => ({ ok: false as const, error });
  if (!isObj(raw)) return no('bad_json');
  if (typeof raw.id !== 'string' || !SUBMISSION_ID.test(raw.id)) return no('bad_id');
  const sk = typeof raw.skillId === 'string' ? getSkill(raw.skillId) : null;
  if (!sk || sk.status !== 'ready') return no('unknown_skill');
  if (!isLang(raw.lang)) return no('bad_lang');
  if (!isObj(raw.answers)) return no('bad_answers');
  const answers: Record<string, StoredAnswer> = {};
  for (const id of Object.keys(raw.answers)) {
    const f = sk.fields.find((x) => x.id === id);
    if (!f) return no('unknown_field');
    const a = cleanAnswer(f, own(raw.answers, id) ? raw.answers[id] : undefined);
    if (typeof a === 'string') return no(a);
    answers[f.id] = a;
  }
  if (sk.fields.some((f) => keepable(f) && !answers[f.id])) return no('missing_field');
  const papers = cleanPapers(sk.id, raw.papers);
  if (typeof papers === 'string') return no(papers);
  return { ok: true, value: { submissionId: raw.id, skillId: sk.id, lang: raw.lang, answers, papers } };
}
