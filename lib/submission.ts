import type { Lang, Session, SkillField } from './types';
import { getSkill, SKILLS } from './skills';
import { parseByType, parseName, nameForms } from './parsers';
import { keypadOnly, maskPrivateNumbers } from './privacy';
import { digitWords, t } from './i18n';
import { paperStatus } from './engine';
import { altsOf, kindLabel } from './papers';
import { paperKind } from './skills';

/**
 * A confirmed form sent to the counter (POST /api/submit): what the browser sends, how the server checks it again, and the
 * token number the person tells the counter staff. Shared by the browser and the server. Nothing here touches the network
 * except sendForm, which is given its fetch.
 *
 * What is kept: the form's id, the language, the confirmed answers (never a private number) and the papers list. Nothing
 * the person said is kept: no audio, no transcript, no unconfirmed value.
 */

/* --------------------------------- papers --------------------------------- */

export type PaperStatus = 'have' | 'alt' | 'missing' | 'unknown';
/** One paper as the counter sees it: has it, brings `alt` instead, does not have it, or was never asked. */
export interface PaperRecord {
  id: string;
  status: PaperStatus;
  /** With 'alt': the paper brought instead, as a paper id (lower-case letters, digits and underscores; ALT_ID). */
  alt?: string;
  /** A paper the form needs only if the person has one: never counted as missing. */
  optional?: true;
}
export const PAPER_STATUSES: readonly PaperStatus[] = ['have', 'alt', 'missing', 'unknown'];

/**
 * Every paper of the form, with what the person said about it. The one place the session's papers become the counter's
 * record: when the papers step learns "bring this other paper instead", map it here (and only here).
 */
export function papersForRecord(s: Session): PaperRecord[] {
  const sk = getSkill(s.skillId);
  if (!sk) return [];
  // The papers step's own view (lib/engine.ts paperStatus): has it, brings a listed alternative instead, missing, or never asked.
  const byId = new Map(paperStatus(s).map((p) => [p.id, p]));
  return sk.documents.map((d) => {
    const p = byId.get(d.id);
    const status: PaperStatus = p?.status ?? 'unknown';
    return { id: d.id, status, ...(status === 'alt' && p?.alt ? { alt: p.alt } : {}), ...(d.required === false ? { optional: true as const } : {}) };
  });
}

/** A paper's name in a language: a paper id of any form, else a text key, else the words as they came. */
export function paperLabel(lang: Lang, id: string): string {
  for (const sk of SKILLS) {
    const d = sk.documents.find((x) => x.id === id);
    if (d) return t(lang, d.labelKey);
  }
  // A kind of paper brought instead (skills/papers.json): its own name.
  if (paperKind(id)) return kindLabel(lang, id);
  // Anything else: its id, readable ("electricity_bill" as "electricity bill").
  const text = t(lang, id);
  return text === id ? id.replace(/_/g, ' ') : text;
}

/** How many papers are missing (an optional one never is) and how many come as another paper. */
export function paperCounts(papers: readonly PaperRecord[]): { missing: number; alt: number; total: number } {
  return {
    missing: papers.filter((p) => p.status === 'missing' && !p.optional).length,
    alt: papers.filter((p) => p.status === 'alt').length,
    total: papers.length,
  };
}

/* ------------------------------- the payload ------------------------------- */

/** A kept answer: the value as confirmed, and for a name both spellings. */
export interface StoredAnswer {
  value: string;
  latin?: string;
  local?: string;
}

export interface SubmitPayload {
  /** The browser's random submission id. Sending the same id again updates the same record and keeps its token. */
  id: string;
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer & { confirmed: true }>;
  papers: PaperRecord[];
}

/** What the server keeps after checking a payload. */
export interface CleanSubmission {
  submissionId: string;
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
}

/** A whole request body may be at most this long (a full form is about 2 KB). */
export const MAX_BODY_BYTES = 16_384;
const MAX_VALUE = 120;
const MAX_NAME_FORM = 80;
/** The paper brought instead: an id such as `ration_card`, never free text. */
export const ALT_ID = /^[a-z0-9_]{1,40}$/;
/** The only characters a kept name (and its two spellings) may hold: letters, their marks, spaces, dot, apostrophe, dash. */
const NAME_CHARS = /^[\p{L}\p{M}\s.'-]+$/u;
const SUBMISSION_ID = /^[A-Za-z0-9_-]{22,64}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** A field whose value may be kept for the counter: never a private number (Aadhaar, mobile), which stays in this tab only. */
const keepable = (f: SkillField): boolean => !f.sensitive && !keypadOnly(f);

/** The confirmed answers and the papers, for POST /api/submit. Skipped, unconfirmed and private values are left out. */
export function buildPayload(s: Session, id: string): SubmitPayload | null {
  const sk = getSkill(s.skillId);
  if (!sk) return null;
  const answers: SubmitPayload['answers'] = {};
  for (const f of sk.fields) {
    const a = s.answers[f.id];
    if (!a || !a.confirmed || a.skipped || !a.value || !keepable(f)) continue;
    answers[f.id] = { value: a.value, confirmed: true, ...(f.type === 'person_name' && a.latin ? { latin: a.latin } : {}), ...(f.type === 'person_name' && a.local ? { local: a.local } : {}) };
  }
  return { id, skillId: sk.id, lang: s.lang, answers, papers: papersForRecord(s) };
}

/** A random submission id (32 hex characters). getRandomValues works on plain http too, where randomUUID does not. */
export function newSubmissionId(fill: (a: Uint8Array) => Uint8Array = (a) => globalThis.crypto.getRandomValues(a)): string {
  return Array.from(fill(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/* ----------------------------- server-side check ----------------------------- */

export type Rejection =
  | 'bad_json' | 'too_large' | 'bad_id' | 'unknown_skill' | 'bad_lang' | 'bad_answers' | 'unknown_field' | 'unconfirmed'
  | 'bad_value' | 'private_field' | 'private_number' | 'bad_papers' | 'unknown_paper' | 'bad_paper' | 'missing_field';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const cleanStr = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').trim();
  return s && s.length <= max && !CONTROL.test(s) ? s : null;
};
/** Types whose parser gives one exact form: the value kept must be that form, as the engine stored it. */
const EXACT = new Set(['regno', 'date', 'amount', 'digits']);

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
  if (raw.lang !== 'gu' && raw.lang !== 'hi' && raw.lang !== 'en') return no('bad_lang');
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

/* --------------------------------- the token --------------------------------- */

/** Four digits, never starting with 0 (people drop a leading zero when they say a number): 1000 to 9999. */
export const TOKEN_RE = /^[1-9]\d{3}$/;
export const TOKEN_MIN = 1000;
export const TOKEN_MAX = 9999;

/** "4 8 2 1": the token as shown on screen, one digit at a time. */
export const spacedToken = (token: string): string => token.split('').join(' ');

/** The token said digit by digit in the person's language ("ચાર, આઠ, બે, એક"), so no voice reads it as "four thousand…". */
export function spokenToken(lang: Lang, token: string): string {
  const words = digitWords(lang);
  return token.split('').map((d) => words[Number(d)] ?? d).join(', ');
}

/* ------------------------------ the browser side ------------------------------ */

/**
 * Why sending failed, as the person is told: no network here, a fault the server reported before saving, too many sends
 * from this address (`busy`), the service busy for everyone (`overloaded`), a form it refused, or `unsure`: no clear answer came back (a timeout, a dropped connection, a gateway error, an
 * unreadable reply), so the form may or may not have been saved. Sending again is always safe: the same submission id
 * updates the same record and keeps its token.
 */
export type SendFailure = 'offline' | 'server' | 'busy' | 'overloaded' | 'invalid' | 'unsure';
export type SendResult = { ok: true; token: string; updated: boolean } | { ok: false; reason: SendFailure };

/**
 * Store failures the server reports before anything was written (lib/adapters/store.ts StoreError codes). 'seal_key': the
 * server has no key to encrypt the form with, so it refused to store it at all.
 */
const NOT_SAVED = new Set(['key', 'schema', 'full', 'seal_key']);

/** POST /api/submit once. Every failure is named, so the token screen can say honestly what happened. */
export async function sendForm(
  payload: SubmitPayload,
  deps: { fetch: (url: string, init: RequestInit) => Promise<Response>; timeoutMs?: number; online?: () => boolean },
): Promise<SendResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs ?? 10_000);
  try {
    const res = await deps.fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
      cache: 'no-store',
    });
    if (res.status === 400 || res.status === 413 || res.status === 422) return { ok: false, reason: 'invalid' };
    const j = (await res.json().catch(() => null)) as { token?: unknown; updated?: unknown; code?: unknown; error?: unknown } | null;
    // 'busy' from the server: the shared caps are full, so the service is busy for everyone, not just this address.
    if (res.status === 429) return { ok: false, reason: j?.error === 'busy' ? 'overloaded' : 'busy' };
    if (!res.ok) return { ok: false, reason: res.status === 503 && NOT_SAVED.has(String(j?.code)) ? 'server' : 'unsure' };
    if (!j || typeof j.token !== 'string' || !TOKEN_RE.test(j.token)) return { ok: false, reason: 'unsure' };
    return { ok: true, token: j.token, updated: j.updated === true };
  } catch {
    // Nothing came back: a timeout or a dropped connection. The server may have saved it.
    return { ok: false, reason: deps.online?.() === false ? 'offline' : 'unsure' };
  } finally {
    clearTimeout(timer);
  }
}

/** Kept in sessionStorage next to the session: the submission id, and the token and payload signature of the last save. */
export const SUBMIT_KEY = 'formmitra.submit';
export interface SubmitState {
  id: string;
  token?: string;
  /** A short signature of the last payload saved, so a reload does not send the same answers twice. */
  sig?: string;
}

/** FNV-1a of the payload without its id: equal answers and papers give the same signature. Not a security measure. */
export function payloadSig(p: SubmitPayload): string {
  const text = JSON.stringify({ s: p.skillId, l: p.lang, a: p.answers, p: p.papers });
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadSubmitState(store: Store): SubmitState | null {
  try {
    const v = JSON.parse(store.getItem(SUBMIT_KEY) ?? 'null') as Partial<SubmitState> | null;
    if (!v || typeof v.id !== 'string' || !SUBMISSION_ID.test(v.id)) return null;
    return {
      id: v.id,
      ...(typeof v.token === 'string' && TOKEN_RE.test(v.token) ? { token: v.token } : {}),
      ...(typeof v.sig === 'string' ? { sig: v.sig } : {}),
    };
  } catch {
    return null;
  }
}

export function saveSubmitState(store: Store, st: SubmitState): void {
  try {
    store.setItem(SUBMIT_KEY, JSON.stringify(st));
  } catch {
    /* storage blocked: a reload sends again, and the server keeps the same token for the same id only if it was kept */
  }
}

/** What the token screen gets from one send: the token (or the same token found already saved), or the failure. */
export type SessionSend = { ok: true; token: string; updated: boolean; cached: boolean } | { ok: false; reason: SendFailure };

/** One quiet retry after a failure that sending again may fix, before the person is told. */
export const RETRY_AFTER_MS = 1200;

/**
 * The token screen's send (app/token/page.tsx), step by step: keep the submission id before the first try, so a retry, a
 * reload or a send after editing is the same form, never a second one; skip the network when exactly these answers were
 * already saved; send, and once more after a short wait if nothing clear came back. `alive` false (the screen moved on)
 * stops it between steps and gives null. Null too when the session cannot make a form.
 */
export async function sendSession(
  sess: Session,
  deps: {
    storage: Store;
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    online: () => boolean;
    wait?: (ms: number) => Promise<void>;
    alive?: () => boolean;
    newId?: () => string;
  },
): Promise<SessionSend | null> {
  const alive = deps.alive ?? (() => true);
  const st = loadSubmitState(deps.storage) ?? { id: (deps.newId ?? newSubmissionId)() };
  saveSubmitState(deps.storage, st);
  const payload = buildPayload(sess, st.id);
  if (!payload) return null;
  const sig = payloadSig(payload);
  if (st.token && st.sig === sig) return { ok: true, token: st.token, updated: false, cached: true };
  const go = () => sendForm(payload, { fetch: deps.fetch, online: deps.online });
  let r = await go();
  if (!r.ok && (r.reason === 'server' || r.reason === 'unsure' || r.reason === 'offline') && deps.online()) {
    await (deps.wait ?? ((ms) => new Promise<void>((ok) => setTimeout(ok, ms))))(RETRY_AFTER_MS);
    if (!alive()) return null;
    r = await go();
  }
  if (!alive()) return null;
  if (!r.ok) return r;
  saveSubmitState(deps.storage, { id: st.id, token: r.token, sig });
  return { ok: true, token: r.token, updated: st.token === r.token, cached: false };
}

/** "Go back to edit" on the token screen: only in its first minute, so the next person at a shared tablet cannot reopen it. */
export const EDIT_WINDOW_SECS = 60;
export const editOpen = (secsLeft: number, totalSecs: number): boolean => secsLeft > totalSecs - EDIT_WINDOW_SECS;
