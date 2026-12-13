import 'server-only';
import type { Env } from '../../env';
import type { Lang } from '../../types';
import type { PaperRecord, StoredAnswer } from '../../submit';
import type { FetchLike } from '../types';
import { DONE_KEEP_MS, earlier, iso, LIST_MAX, sameTime, ttlMs } from './rules';
import { keyringFrom, openContent, sealForm, submitKey, type Keyring } from './sealing';
import { failingStore } from './mock';
import { StoreError, type Submission, type SubmissionMeta, type SubmissionStatus, type SubmissionStore } from './types';

/**
 * The Supabase store: Supabase's REST API (PostgREST at `${SUPABASE_URL}/rest/v1`) with plain fetch and the service-role
 * key. The table (supabase/migrations) has row level security on and no policies, so only that key can read or write it.
 * A save is one call to the database function counter_submit_sealed; every other method is one or two table requests.
 */

/** A request to Supabase that has not answered after this long fails as 'unavailable'. */
const REQUEST_TIMEOUT_MS = 8_000;
/** Expired rows are deleted at most this often from one process, when the desk lists or opens forms. */
const PURGE_EVERY_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLE = 'counter_submissions';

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
const SUBMIT_RPC = 'counter_submit_sealed';

export type SupabaseEnv = Pick<Env, 'supabaseUrl' | 'supabaseServiceKey' | 'submissionTtlHours' | 'formDataKey' | 'formDataKeyPrevious'>;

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
      res = await doFetch(url, { ...init, headers: headers(init.headers), cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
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
