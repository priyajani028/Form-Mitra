// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { createHash, randomInt } from 'node:crypto';
import type { Env } from '../env';
import type { Lang } from '../types';
import { contentMacs, keyringFrom, randomKeyring, seal, SealError, unseal, type Keyring } from '../seal';
import { PAPER_STATUSES, TOKEN_MAX, TOKEN_MIN, type CleanSubmission, type PaperRecord, type StoredAnswer } from '../submission';
import type { FetchLike } from './types';

/**
 * Where confirmed forms wait for the counter. Server only: the browser never talks to the database.
 * - supabaseStore: Supabase's REST API (PostgREST at `${SUPABASE_URL}/rest/v1`) with plain fetch and the service-role key.
 *   The table (supabase/migrations) has row level security on and no policies, so only that key can read or write it.
 * - memoryStore: the no-key fallback, a Map in this server process (kept on globalThis so a dev reload keeps it). Lost on
 *   restart, and not shared between server instances: fine for one container, not for a serverless deployment.
 * - failingStore: a test double whose every call fails.
 *
 * Rows live until `expires_at` (SUBMISSION_TTL_HOURS after the last send, or DONE_KEEP_MS after the counter marks one done).
 * Every query skips expired rows. Expired rows are deleted when the counter lists or opens forms (at most once a minute per
 * process), and by the database's own pg_cron job where it is on (supabase/migrations). Saving a form never waits for that.
 *
 * Encrypted at rest (lib/seal.ts). Everything about the person (the form's id, the language, the answers and the papers) is
 * sealed into one AES-256-GCM envelope, bound to the row's submit key, before it leaves this module; both stores keep only
 * that envelope, its content MAC and what the store needs to work (the token, the status, the times, the clerk's name). It is
 * decrypted only by the read methods, which only the desk's signed-in routes call (lib/counter.ts). Saving returns the
 * token and the times, never the form. With Supabase and no usable FORM_DATA_KEY, every call fails with 'seal_key'.
 */

export type SubmissionStatus = 'new' | 'seen' | 'done';

/** What the store keeps in the clear: nothing about the person. */
export interface SubmissionMeta {
  id: string;
  token: string;
  status: SubmissionStatus;
  createdAt: string;
  updatedAt: string;
  seenAt: string | null;
  doneAt: string | null;
  handledBy: string | null;
  expiresAt: string;
  /** Sent again after "Go back to edit": the same record and token, with the new answers. */
  resubmitted: boolean;
}

/**
 * A form as the counter sees it, decrypted on the server for a signed-in clerk. `unreadable`: it could not be decrypted (it
 * was changed in storage, or written with a key this server does not have); the form's own fields are then empty and only
 * the token, status and times are known.
 */
export interface Submission extends SubmissionMeta {
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
  unreadable: boolean;
}

/** `created`: a new record and token. `updated`: an earlier record took changed answers. Neither: the same form again. */
export interface SubmitResult {
  /** The token and times only: saving never decrypts, so nothing of the form comes back. */
  submission: SubmissionMeta;
  created: boolean;
  updated: boolean;
}

/**
 * Mark done, for the version the clerk saw. 'done': it is done now (or already was). 'changed': it was sent again since the
 * clerk opened it, so it was not marked, and `submission` is the new version to look at. 'gone': no such live form.
 */
export type DoneResult = { status: 'done' | 'changed'; submission: Submission } | { status: 'gone' };

export interface ListQuery {
  /** Only rows changed after this moment (ISO). Used by the counter's poll. */
  since?: string;
  /** Only rows sent at or after this moment (ISO): the start of the counter's day. */
  from?: string;
  limit?: number;
}

export interface SubmissionStore {
  readonly kind: 'supabase' | 'memory' | 'test';
  /**
   * Saves a checked form. The same submission id (the browser's) updates its record and keeps the token, with the status
   * back to new and the record marked as sent again; otherwise a new record gets a fresh token.
   */
  submit(form: CleanSubmission, now?: Date): Promise<SubmitResult>;
  list(q: ListQuery, now?: Date): Promise<Submission[]>;
  byToken(token: string, now?: Date): Promise<Submission | null>;
  byId(id: string, now?: Date): Promise<Submission | null>;
  /** Opened at the counter: new becomes seen (a done one stays done), and who opened it is kept. */
  markSeen(id: string, by: string, now?: Date): Promise<Submission | null>;
  /** Marks done only if the form is still the version the clerk saw (`seenUpdatedAt`, its updatedAt then). */
  markDone(id: string, by: string, seenUpdatedAt: string, now?: Date): Promise<DoneResult>;
  /** Deletes expired rows. Returns how many went, or -1 when the store cannot tell. */
  purgeExpired(now?: Date): Promise<number>;
}

/**
 * Thrown when the store cannot be used. `code` only: never a value from a form. 'seal_key': Supabase is set but
 * FORM_DATA_KEY is missing or not a valid key, so nothing is saved or opened (nothing is ever stored unencrypted).
 */
export type StoreCode = 'unavailable' | 'key' | 'schema' | 'full' | 'bad_reply' | 'seal_key';
export class StoreError extends Error {
  constructor(public readonly code: StoreCode, public readonly status?: number) {
    super(`store ${code}${status ? ` ${status}` : ''}`);
    this.name = 'StoreError';
  }
}

/** A done form stays for the counter this long (to reopen or print it again), then goes, even if its TTL is longer. */
export const DONE_KEEP_MS = 60 * 60 * 1000;
/** How many random tokens to try before giving up: with 9,000 tokens, failing 25 times needs the table nearly full. */
export const TOKEN_TRIES = 25;
export const LIST_MAX = 300;
const PURGE_EVERY_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLE = 'counter_submissions';

/** The browser's submission id is never stored: only its SHA-256, so the counter's data cannot be used to rewrite a form. */
export const submitKey = (submissionId: string): string => createHash('sha256').update(`form-mitra:${submissionId}`).digest('hex');
export const newToken = (): string => String(randomInt(TOKEN_MIN, TOKEN_MAX + 1));
const ttlMs = (env: Pick<Env, 'submissionTtlHours'>) => env.submissionTtlHours * 3_600_000;
const iso = (d: Date) => d.toISOString();
const earlier = (a: string, b: string) => (Date.parse(a) <= Date.parse(b) ? a : b);
/** The same moment to the millisecond (the database keeps microseconds; the app's times have milliseconds). */
const sameTime = (a: string, b: string) => Math.floor(Date.parse(a)) === Math.floor(Date.parse(b));

/* ------------------------------------------------------------------ sealing ------------------------------------------------------------------ */

/** What is sealed: everything about the person, as one envelope. */
interface FormContent {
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

function sealForm(ring: Keyring, key: string, f: CleanSubmission): SealedForm {
  const content: FormContent = { skillId: f.skillId, lang: f.lang, answers: f.answers, papers: f.papers };
  return { sealed: seal(ring, key, JSON.stringify(content)), macs: contentMacs(ring, key, content) };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const optStr = (v: unknown) => v === undefined || typeof v === 'string';
const LANGS: readonly string[] = ['gu', 'hi', 'en'];
/** True when decrypted (or legacy) content has the shape the desk reads; anything else is shown as unreadable. */
function isContent(c: unknown): c is FormContent {
  if (!isObj(c) || typeof c.skillId !== 'string' || !c.skillId || c.skillId.length > 80 || !LANGS.includes(c.lang as string)) return false;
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
  const id = `${code}:${which.slice(-48)}`;
  if (reported.has(id)) return;
  if (reported.size >= 1000) reported.clear();
  reported.add(id);
  if (process.env.NODE_ENV !== 'test') console.error(`[store] a kept form could not be decrypted (${code})`);
}

/** The person's data of a row: decrypted from its envelope, or from the plain columns of a row written before encryption. */
function openContent(ring: Keyring, key: string, sealed: string | null | undefined, legacy: unknown): { content: FormContent; unreadable: boolean } {
  if (sealed == null) return isContent(legacy) ? { content: legacy, unreadable: false } : (unreadableLog('legacy', key), { content: UNREADABLE, unreadable: true });
  try {
    const c: unknown = JSON.parse(unseal(ring, key, sealed));
    if (isContent(c)) return { content: c, unreadable: false };
    unreadableLog('shape', sealed);
  } catch (e) {
    unreadableLog(e instanceof SealError ? e.code : 'json', sealed);
  }
  return { content: UNREADABLE, unreadable: true };
}

/* ------------------------------------------------------------------ Supabase ------------------------------------------------------------------ */

interface Row {
  id: string;
  submit_key?: string;
  token: string;
  /** The envelope (lib/seal.ts). Null only on a row written before encryption, which still has the plain columns below. */
  sealed?: string | null;
  /** Legacy plain columns, filled only on rows written before encryption (supabase/migrations/20261212000000_*). */
  skill_id?: string | null;
  lang?: Lang | null;
  answers?: Record<string, StoredAnswer> | null;
  papers?: PaperRecord[] | null;
  status: SubmissionStatus;
  created_at: string;
  updated_at: string;
  seen_at: string | null;
  done_at: string | null;
  handled_by: string | null;
  expires_at: string;
  resubmitted: boolean;
}

const normTime = (v: string | null): string | null => (v ? new Date(v).toISOString() : null);
function metaFromRow(r: Row): SubmissionMeta {
  return {
    id: r.id,
    token: r.token,
    status: r.status,
    createdAt: normTime(r.created_at)!,
    updatedAt: normTime(r.updated_at)!,
    seenAt: normTime(r.seen_at),
    doneAt: normTime(r.done_at),
    handledBy: r.handled_by,
    expiresAt: normTime(r.expires_at)!,
    resubmitted: !!r.resubmitted,
  };
}
function fromRow(ring: Keyring, r: Row): Submission {
  const legacy = { skillId: r.skill_id, lang: r.lang, answers: r.answers ?? {}, papers: Array.isArray(r.papers) ? r.papers : [] };
  const { content, unreadable } = openContent(ring, r.submit_key ?? '', r.sealed, legacy);
  return { ...metaFromRow(r), ...content, unreadable };
}
/**
 * What the desk reads: the envelope, the submit key it is bound to, and the meta. LEGACY_COLUMNS are the plain columns of
 * rows written before encryption; remove them here (and deploy) before dropping them from the table (see the migration).
 */
const LEGACY_COLUMNS = 'skill_id,lang,answers,papers';
const COLUMNS = `id,submit_key,token,sealed,${LEGACY_COLUMNS},status,created_at,updated_at,seen_at,done_at,handled_by,expires_at,resubmitted`;

/** A new Supabase secret key (sb_secret_...) goes in `apikey` only; a legacy service_role key is a JWT and also goes as Bearer. */
const isJwt = (k: string) => /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(k);

/** What counter_submit_sealed (the migration's function) did: a new row, changed answers on the same row, or the same form again. */
type SubmitOutcome = 'created' | 'updated' | 'same';
/** The database function that saves a sealed form in one transaction (supabase/migrations/20261212000000_counter_sealed.sql). */
export const SUBMIT_RPC = 'counter_submit_sealed';

type SupabaseEnv = Pick<Env, 'supabaseUrl' | 'supabaseServiceKey' | 'submissionTtlHours' | 'formDataKey' | 'formDataKeyPrevious'>;

/** Fail closed: with no usable FORM_DATA_KEY the Supabase store refuses every call, before any request, so nothing plain is ever written. */
export function supabaseStore(env: SupabaseEnv, doFetch: FetchLike = fetch): SubmissionStore {
  const keys = keyringFrom(env);
  if (!keys.ok) return failingStore('seal_key', 'supabase');
  const ring = keys.keyring;
  const rest = `${env.supabaseUrl}/rest/v1`;
  const base = `${rest}/${TABLE}`;
  const key = env.supabaseServiceKey;
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    apikey: key,
    ...(isJwt(key) ? { Authorization: `Bearer ${key}` } : {}),
    Accept: 'application/json',
    ...extra,
  });
  let lastPurge = 0;

  async function call(path: string, init: RequestInit & { headers?: Record<string, string> } = {}, url = `${base}${path}`): Promise<Response> {
    let res: Response;
    try {
      res = await doFetch(url, { ...init, headers: headers(init.headers), cache: 'no-store', signal: AbortSignal.timeout(8_000) });
    } catch {
      throw new StoreError('unavailable');
    }
    if (res.ok) return res;
    if (res.status === 401 || res.status === 403) throw new StoreError('key', res.status);
    // PostgREST answers 404 when the table (PGRST205) or the function (PGRST202) is missing: the migration has not been run.
    if (res.status === 404) throw new StoreError('schema', res.status);
    const j = (await res.json().catch(() => null)) as { message?: string } | null;
    if (j?.message === 'counter_full') throw new StoreError('full', res.status);
    throw new StoreError('unavailable', res.status);
  }
  async function rows(res: Response): Promise<Row[]> {
    const j = await res.json().catch(() => null);
    if (!Array.isArray(j)) throw new StoreError('bad_reply', res.status);
    return j as Row[];
  }
  const live = (now: Date) => `expires_at=gt.${encodeURIComponent(iso(now))}`;
  const json = { 'Content-Type': 'application/json', Prefer: 'return=representation' };

  async function maybePurge(now: Date): Promise<void> {
    if (now.getTime() - lastPurge < PURGE_EVERY_MS) return;
    lastPurge = now.getTime();
    await store.purgeExpired(now).catch(() => undefined);
  }
  async function patch(id: string, body: Record<string, unknown>, filter = ''): Promise<Submission | null> {
    const res = await call(`?id=eq.${encodeURIComponent(id)}${filter}&select=${COLUMNS}`, { method: 'PATCH', headers: json, body: JSON.stringify(body) });
    const r = await rows(res);
    return r[0] ? fromRow(ring, r[0]) : null;
  }

  const store: SubmissionStore = {
    kind: 'supabase',
    // One call: the database function does the look-up, the update or the insert with a free token in one transaction, and
    // two sends of the same form at once wait for each other there (supabase/migrations). Its clock dates the row.
    // Only the envelope and its MACs are sent: "the same form again" is a MAC that matches (the current key's, or the
    // previous key's for a form saved before a rotation). The reply is the row without the form.
    async submit(form) {
      const key = submitKey(form.submissionId);
      const { sealed, macs } = sealForm(ring, key, form);
      const res = await call('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_submit_key: key, p_sealed: sealed, p_content_mac: macs[0], p_previous_mac: macs[1] ?? null, p_ttl_seconds: Math.round(ttlMs(env) / 1000) }),
      }, `${rest}/rpc/${SUBMIT_RPC}`);
      const j = (await res.json().catch(() => null)) as { outcome?: SubmitOutcome; row?: Row } | null;
      if (!j || !j.row || typeof j.row !== 'object' || !['created', 'updated', 'same'].includes(j.outcome ?? '')) throw new StoreError('bad_reply', res.status);
      return { submission: metaFromRow(j.row), created: j.outcome === 'created', updated: j.outcome === 'updated' };
    },
    async list(q, now = new Date()) {
      await maybePurge(now);
      const parts = [`select=${COLUMNS}`, live(now), `order=created_at.desc`, `limit=${Math.min(q.limit ?? LIST_MAX, LIST_MAX)}`];
      if (q.since) parts.push(`updated_at=gt.${encodeURIComponent(q.since)}`);
      if (q.from) parts.push(`created_at=gte.${encodeURIComponent(q.from)}`);
      return (await rows(await call(`?${parts.join('&')}`))).map((r) => fromRow(ring, r));
    },
    async byToken(token, now = new Date()) {
      await maybePurge(now);
      const r = await rows(await call(`?token=eq.${encodeURIComponent(token)}&${live(now)}&select=${COLUMNS}&limit=1`));
      return r[0] ? fromRow(ring, r[0]) : null;
    },
    async byId(id, now = new Date()) {
      if (!UUID.test(id)) return null;
      const r = await rows(await call(`?id=eq.${id}&${live(now)}&select=${COLUMNS}&limit=1`));
      return r[0] ? fromRow(ring, r[0]) : null;
    },
    async markSeen(id, by, now = new Date()) {
      const cur = await store.byId(id, now);
      if (!cur) return null;
      if (cur.status !== 'new') return cur;
      return (await patch(id, { status: 'seen', seen_at: iso(now), updated_at: iso(now), handled_by: by }, `&status=eq.new&${live(now)}`)) ?? (await store.byId(id, now));
    },
    async markDone(id, by, seenUpdatedAt, now = new Date()) {
      const cur = await store.byId(id, now);
      if (!cur) return { status: 'gone' };
      if (cur.status === 'done') return { status: 'done', submission: cur };
      if (!sameTime(cur.updatedAt, seenUpdatedAt)) return { status: 'changed', submission: cur };
      // Only if nobody changed it since that read: the row must still carry the version the clerk saw, to the millisecond.
      const seen = Math.floor(Date.parse(seenUpdatedAt));
      const version = `&updated_at=gte.${encodeURIComponent(iso(new Date(seen)))}&updated_at=lt.${encodeURIComponent(iso(new Date(seen + 1)))}&status=neq.done`;
      const expires = earlier(cur.expiresAt, iso(new Date(now.getTime() + DONE_KEEP_MS)));
      const done = await patch(id, { status: 'done', done_at: iso(now), updated_at: iso(now), handled_by: by, expires_at: expires }, `${version}&${live(now)}`);
      if (done) return { status: 'done', submission: done };
      const after = await store.byId(id, now);
      if (!after) return { status: 'gone' };
      return { status: after.status === 'done' ? 'done' : 'changed', submission: after };
    },
    async purgeExpired(now = new Date()) {
      const res = await call(`?expires_at=lte.${encodeURIComponent(iso(now))}`, { method: 'DELETE', headers: { Prefer: 'return=minimal,count=exact' } });
      const n = Number(res.headers.get('content-range')?.split('/')[1]);
      return Number.isFinite(n) ? n : -1;
    },
  };
  return store;
}

/* ------------------------------------------------------------------- memory ------------------------------------------------------------------- */

/** A kept form in memory: the meta, the submit key and the envelope with its MAC, as in the database. Never the form itself. */
interface MemoryRow extends SubmissionMeta {
  submitKey: string;
  sealed: string;
  contentMac: string;
}

type MemoryEnv = Pick<Env, 'submissionTtlHours'> & Partial<Pick<Env, 'formDataKey' | 'formDataKeyPrevious'>>;

/**
 * The no-key fallback: everything in one Map, with the same rules as the database (unique live token and submission key),
 * sealed the same way. The key is FORM_DATA_KEY when it is valid, else `fallback`: a random key for this process (the
 * forms die with it anyway), so the app keeps working with no settings at all.
 */
export function memoryStore(env: MemoryEnv, rows: Map<string, MemoryRow> = new Map(), fallback: Keyring = randomKeyring()): SubmissionStore {
  const keys = keyringFrom({ formDataKey: env.formDataKey ?? '', formDataKeyPrevious: env.formDataKeyPrevious ?? '' });
  const ring = keys.ok ? keys.keyring : fallback;
  const isLive = (r: MemoryRow, now: Date) => Date.parse(r.expiresAt) > now.getTime();
  const meta = (r: MemoryRow): SubmissionMeta => ({
    id: r.id, token: r.token, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt, seenAt: r.seenAt, doneAt: r.doneAt,
    handledBy: r.handledBy, expiresAt: r.expiresAt, resubmitted: r.resubmitted,
  });
  /** Decrypted for the desk: a fresh object each time, so changing it never changes the kept form. */
  const pub = (r: MemoryRow): Submission => {
    const { content, unreadable } = openContent(ring, r.submitKey, r.sealed, null);
    return { ...meta(r), ...content, unreadable };
  };
  const find = (pred: (r: MemoryRow) => boolean) => Array.from(rows.values()).find(pred) ?? null;
  const store: SubmissionStore = {
    kind: 'memory',
    async submit(form, now = new Date()) {
      await store.purgeExpired(now);
      const hash = submitKey(form.submissionId);
      const { sealed, macs } = sealForm(ring, hash, form);
      const expiresAt = iso(new Date(now.getTime() + ttlMs(env)));
      // By the key alone, as in the database: only an expired row is ever dropped (by the purge above), never a live one.
      // The same form again: its MAC matches (under the current key or the previous one).
      const cur = find((r) => r.submitKey === hash);
      if (cur && macs.includes(cur.contentMac)) return { submission: meta(cur), created: false, updated: false };
      if (cur) {
        Object.assign(cur, { sealed, contentMac: macs[0], status: 'new', updatedAt: iso(now), seenAt: null, doneAt: null, handledBy: null, expiresAt, resubmitted: true });
        return { submission: meta(cur), created: false, updated: true };
      }
      for (let i = 0; i < TOKEN_TRIES; i++) {
        const token = newToken();
        if (find((r) => r.token === token)) continue;
        const row: MemoryRow = {
          id: globalThis.crypto.randomUUID(), submitKey: hash, token, sealed, contentMac: macs[0],
          status: 'new', createdAt: iso(now), updatedAt: iso(now), seenAt: null, doneAt: null, handledBy: null, expiresAt, resubmitted: false,
        };
        rows.set(row.id, row);
        return { submission: meta(row), created: true, updated: false };
      }
      throw new StoreError('full');
    },
    async list(q, now = new Date()) {
      await store.purgeExpired(now);
      return Array.from(rows.values())
        .filter((r) => isLive(r, now) && (!q.since || Date.parse(r.updatedAt) > Date.parse(q.since)) && (!q.from || Date.parse(r.createdAt) >= Date.parse(q.from)))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, Math.min(q.limit ?? LIST_MAX, LIST_MAX))
        .map(pub);
    },
    async byToken(token, now = new Date()) {
      await store.purgeExpired(now);
      const r = find((x) => x.token === token && isLive(x, now));
      return r ? pub(r) : null;
    },
    async byId(id, now = new Date()) {
      const r = rows.get(id);
      return r && isLive(r, now) ? pub(r) : null;
    },
    async markSeen(id, by, now = new Date()) {
      const r = rows.get(id);
      if (!r || !isLive(r, now)) return null;
      if (r.status === 'new') Object.assign(r, { status: 'seen', seenAt: iso(now), updatedAt: iso(now), handledBy: by });
      return pub(r);
    },
    async markDone(id, by, seenUpdatedAt, now = new Date()) {
      const r = rows.get(id);
      if (!r || !isLive(r, now)) return { status: 'gone' };
      if (r.status === 'done') return { status: 'done', submission: pub(r) };
      if (!sameTime(r.updatedAt, seenUpdatedAt)) return { status: 'changed', submission: pub(r) };
      Object.assign(r, { status: 'done', doneAt: iso(now), updatedAt: iso(now), handledBy: by, expiresAt: earlier(r.expiresAt, iso(new Date(now.getTime() + DONE_KEEP_MS))) });
      return { status: 'done', submission: pub(r) };
    },
    async purgeExpired(now = new Date()) {
      let n = 0;
      for (const [id, r] of rows) if (!isLive(r, now)) (rows.delete(id), n++);
      return n;
    },
  };
  return store;
}

/* ------------------------------------------------------------------ doubles ------------------------------------------------------------------ */

/**
 * Every call fails with the given code, as a database that is down or refuses the key would. A test double, and the
 * Supabase store with no usable FORM_DATA_KEY ('seal_key').
 */
export function failingStore(code: StoreCode = 'unavailable', kind: SubmissionStore['kind'] = 'test'): SubmissionStore {
  const fail = async (): Promise<never> => {
    throw new StoreError(code);
  };
  return { kind, submit: fail, list: fail, byToken: fail, byId: fail, markSeen: fail, markDone: fail, purgeExpired: fail };
}

/* ------------------------------------------------------------------ choosing ------------------------------------------------------------------ */

const g = globalThis as unknown as {
  __formMitraRows?: Map<string, MemoryRow>;
  __formMitraStore?: { key: string; store: SubmissionStore };
  __formMitraRandomKey?: Keyring;
};

type StoreEnv = SupabaseEnv;

/**
 * Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both set (lib/env.ts checks them), else the in-memory store.
 * The memory Map and its random key sit on globalThis, so a dev reload of this module keeps what was sent, still readable.
 */
export function createStore(env: StoreEnv, doFetch?: FetchLike): SubmissionStore {
  if (env.supabaseUrl && env.supabaseServiceKey) return supabaseStore(env, doFetch);
  g.__formMitraRows ??= new Map();
  g.__formMitraRandomKey ??= randomKeyring();
  return memoryStore(env, g.__formMitraRows, g.__formMitraRandomKey);
}

/** The store for this server process, made once per configuration (so the Supabase store's purge timer is shared). */
export function getStore(env: StoreEnv): SubmissionStore {
  const secret = (v: string) => (v ? submitKey(v) : '');
  const key = `${env.supabaseUrl}|${secret(env.supabaseServiceKey)}|${env.submissionTtlHours}|${secret(env.formDataKey)}|${secret(env.formDataKeyPrevious)}`;
  if (g.__formMitraStore?.key !== key) g.__formMitraStore = { key, store: createStore(env) };
  return g.__formMitraStore.store;
}
