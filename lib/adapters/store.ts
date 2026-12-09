// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { createHash, randomInt } from 'node:crypto';
import type { Env } from '../env';
import type { Lang } from '../types';
import { TOKEN_MAX, TOKEN_MIN, type CleanSubmission, type PaperRecord, type StoredAnswer } from '../submission';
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
 */

export type SubmissionStatus = 'new' | 'seen' | 'done';

export interface Submission {
  id: string;
  token: string;
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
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

/** `created`: a new record and token. `updated`: an earlier record took changed answers. Neither: the same form again. */
export interface SubmitResult {
  submission: Submission;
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

/** Thrown when the store cannot be used. `code` only: never a value from a form. */
export type StoreCode = 'unavailable' | 'key' | 'schema' | 'full' | 'bad_reply';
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
/** JSON with sorted keys: jsonb does not keep key order, so two equal forms compare equal this way. */
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}` : JSON.stringify(v ?? null);
/** The same form, sent again with nothing changed (a double tap, a reload): nothing to update. */
const sameForm = (a: Pick<Submission, 'lang' | 'answers' | 'papers'>, f: CleanSubmission) => a.lang === f.lang && canon(a.answers) === canon(f.answers) && canon(a.papers) === canon(f.papers);
const earlier = (a: string, b: string) => (Date.parse(a) <= Date.parse(b) ? a : b);
/** The same moment to the millisecond (the database keeps microseconds; the app's times have milliseconds). */
const sameTime = (a: string, b: string) => Math.floor(Date.parse(a)) === Math.floor(Date.parse(b));

/* ------------------------------------------------------------------ Supabase ------------------------------------------------------------------ */

interface Row {
  id: string;
  token: string;
  skill_id: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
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
function fromRow(r: Row): Submission {
  return {
    id: r.id,
    token: r.token,
    skillId: r.skill_id,
    lang: r.lang,
    answers: r.answers ?? {},
    papers: Array.isArray(r.papers) ? r.papers : [],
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
const COLUMNS = 'id,token,skill_id,lang,answers,papers,status,created_at,updated_at,seen_at,done_at,handled_by,expires_at,resubmitted';

/** A new Supabase secret key (sb_secret_...) goes in `apikey` only; a legacy service_role key is a JWT and also goes as Bearer. */
const isJwt = (k: string) => /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(k);

/** What counter_submit (the migration's function) did: a new row, changed answers on the same row, or the same form again. */
type SubmitOutcome = 'created' | 'updated' | 'same';
/** The database function that saves a form in one transaction (supabase/migrations). */
export const SUBMIT_RPC = 'counter_submit';

export function supabaseStore(env: Pick<Env, 'supabaseUrl' | 'supabaseServiceKey' | 'submissionTtlHours'>, doFetch: FetchLike = fetch): SubmissionStore {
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
    return r[0] ? fromRow(r[0]) : null;
  }

  const store: SubmissionStore = {
    kind: 'supabase',
    // One call: the database function does the look-up, the update or the insert with a free token in one transaction, and
    // two sends of the same form at once wait for each other there (supabase/migrations). Its clock dates the row.
    async submit(form) {
      const res = await call('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_submit_key: submitKey(form.submissionId), p_skill_id: form.skillId, p_lang: form.lang, p_answers: form.answers, p_papers: form.papers,
          p_ttl_seconds: Math.round(ttlMs(env) / 1000),
        }),
      }, `${rest}/rpc/${SUBMIT_RPC}`);
      const j = (await res.json().catch(() => null)) as { outcome?: SubmitOutcome; row?: Row } | null;
      if (!j || !j.row || typeof j.row !== 'object' || !['created', 'updated', 'same'].includes(j.outcome ?? '')) throw new StoreError('bad_reply', res.status);
      return { submission: fromRow(j.row), created: j.outcome === 'created', updated: j.outcome === 'updated' };
    },
    async list(q, now = new Date()) {
      await maybePurge(now);
      const parts = [`select=${COLUMNS}`, live(now), `order=created_at.desc`, `limit=${Math.min(q.limit ?? LIST_MAX, LIST_MAX)}`];
      if (q.since) parts.push(`updated_at=gt.${encodeURIComponent(q.since)}`);
      if (q.from) parts.push(`created_at=gte.${encodeURIComponent(q.from)}`);
      return (await rows(await call(`?${parts.join('&')}`))).map(fromRow);
    },
    async byToken(token, now = new Date()) {
      await maybePurge(now);
      const r = await rows(await call(`?token=eq.${encodeURIComponent(token)}&${live(now)}&select=${COLUMNS}&limit=1`));
      return r[0] ? fromRow(r[0]) : null;
    },
    async byId(id, now = new Date()) {
      if (!UUID.test(id)) return null;
      const r = await rows(await call(`?id=eq.${id}&${live(now)}&select=${COLUMNS}&limit=1`));
      return r[0] ? fromRow(r[0]) : null;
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

interface MemoryRow extends Submission {
  submitKey: string;
}

/** The no-key fallback: everything in one Map, with the same rules as the database (unique live token and submission key). */
export function memoryStore(env: Pick<Env, 'submissionTtlHours'>, rows: Map<string, MemoryRow> = new Map()): SubmissionStore {
  const isLive = (r: MemoryRow, now: Date) => Date.parse(r.expiresAt) > now.getTime();
  const pub = (r: MemoryRow): Submission => {
    const { submitKey: _k, ...s } = r;
    void _k;
    return JSON.parse(JSON.stringify(s)) as Submission;
  };
  const find = (pred: (r: MemoryRow) => boolean) => Array.from(rows.values()).find(pred) ?? null;
  const store: SubmissionStore = {
    kind: 'memory',
    async submit(form, now = new Date()) {
      await store.purgeExpired(now);
      const hash = submitKey(form.submissionId);
      const expiresAt = iso(new Date(now.getTime() + ttlMs(env)));
      // By the key alone, as in the database: only an expired row is ever dropped (by the purge above), never a live one.
      const cur = find((r) => r.submitKey === hash);
      if (cur && cur.skillId === form.skillId && sameForm(cur, form)) return { submission: pub(cur), created: false, updated: false };
      if (cur) {
        Object.assign(cur, {
          skillId: form.skillId, lang: form.lang, answers: form.answers, papers: form.papers, status: 'new', updatedAt: iso(now), seenAt: null,
          doneAt: null, handledBy: null, expiresAt, resubmitted: true,
        });
        return { submission: pub(cur), created: false, updated: true };
      }
      for (let i = 0; i < TOKEN_TRIES; i++) {
        const token = newToken();
        if (find((r) => r.token === token)) continue;
        const row: MemoryRow = {
          id: globalThis.crypto.randomUUID(), submitKey: hash, token, skillId: form.skillId, lang: form.lang, answers: form.answers, papers: form.papers,
          status: 'new', createdAt: iso(now), updatedAt: iso(now), seenAt: null, doneAt: null, handledBy: null, expiresAt, resubmitted: false,
        };
        rows.set(row.id, row);
        return { submission: pub(row), created: true, updated: false };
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

/** Test double: every call fails with the given code, as a database that is down or refuses the key would. */
export function failingStore(code: StoreCode = 'unavailable'): SubmissionStore {
  const fail = async (): Promise<never> => {
    throw new StoreError(code);
  };
  return { kind: 'test', submit: fail, list: fail, byToken: fail, byId: fail, markSeen: fail, markDone: fail, purgeExpired: fail };
}

/* ------------------------------------------------------------------ choosing ------------------------------------------------------------------ */

const g = globalThis as unknown as { __formMitraRows?: Map<string, MemoryRow>; __formMitraStore?: { key: string; store: SubmissionStore } };

/**
 * Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both set (lib/env.ts checks them), else the in-memory store.
 * The memory Map sits on globalThis, so a dev reload of this module keeps what was sent.
 */
export function createStore(env: Pick<Env, 'supabaseUrl' | 'supabaseServiceKey' | 'submissionTtlHours'>, doFetch?: FetchLike): SubmissionStore {
  if (env.supabaseUrl && env.supabaseServiceKey) return supabaseStore(env, doFetch);
  g.__formMitraRows ??= new Map();
  return memoryStore(env, g.__formMitraRows);
}

/** The store for this server process, made once per configuration (so the Supabase store's purge timer is shared). */
export function getStore(env: Pick<Env, 'supabaseUrl' | 'supabaseServiceKey' | 'submissionTtlHours'>): SubmissionStore {
  const key = `${env.supabaseUrl}|${env.supabaseServiceKey ? submitKey(env.supabaseServiceKey) : ''}|${env.submissionTtlHours}`;
  if (g.__formMitraStore?.key !== key) g.__formMitraStore = { key, store: createStore(env) };
  return g.__formMitraStore.store;
}
