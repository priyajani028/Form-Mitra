import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  createStore, DONE_KEEP_MS, failingStore, LIST_MAX, memoryStore, StoreError, submitKey, supabaseStore,
  type Submission, type SubmissionStore,
} from '../lib/adapters/store';
import type { CleanSubmission } from '../lib/submission';
import type { FetchLike } from '../lib/adapters/types';
import { contentMac, ENVELOPE_RE, keyring, seal, unseal } from '../lib/seal';

/**
 * Contract tests for the counter's store (lib/adapters/store.ts). The Supabase adapter is driven by a fake fetch that checks
 * the exact PostgREST requests: URLs, headers and bodies. All values are dummy data; no key here is real.
 */

const URL_ = 'https://demo-project.supabase.co';
const BASE = `${URL_}/rest/v1/counter_submissions`;
const RPC = `${URL_}/rest/v1/rpc/counter_submit_sealed`;
const COLUMNS = 'id,submit_key,token,sealed,skill_id,lang,answers,papers,status,created_at,updated_at,seen_at,done_at,handled_by,expires_at,resubmitted';
// Built from parts so the commit guard's key patterns never see a whole key in this file.
const NEW_KEY = ['sb', 'secret', 'dummy0000000000000000'].join('_');
const JWT_KEY = ['eyJhbGciOiJIUzI1NiJ9', 'eyJyb2xlIjoic2VydmljZV9yb2xlIn0', 'dummysignature0000000000'].join('.');
/** A dummy FORM_DATA_KEY: 32 fixed, different bytes. */
const DATA_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff));
const RING = keyring(DATA_KEY);
const env = (key = NEW_KEY) => ({ supabaseUrl: URL_, supabaseServiceKey: key, submissionTtlHours: 24, formDataKey: DATA_KEY.toString('base64'), formDataKeyPrevious: '' });

const NOW = new Date('2026-12-09T10:00:00.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);
const enc = encodeURIComponent;

const form = (over: Partial<CleanSubmission> = {}): CleanSubmission => ({
  submissionId: 'abcdefabcdefabcdefabcdefabcdef12',
  skillId: 'income-certificate',
  lang: 'gu',
  answers: { applicant_name: { value: 'Ramesh Patel', latin: 'Ramesh Patel', local: 'રમેશ પટેલ' }, annual_income: { value: '120000' } },
  papers: [{ id: 'aadhaar', status: 'have' }, { id: 'address_proof', status: 'missing' }, { id: 'income_proof', status: 'unknown' }],
  ...over,
});

const KEY_HASH = submitKey(form().submissionId);
/** The sealed content of a form, as the store seals it for the row with this submit key. */
const sealedOf = (f: CleanSubmission = form(), key = KEY_HASH) => seal(RING, key, JSON.stringify({ skillId: f.skillId, lang: f.lang, answers: f.answers, papers: f.papers }));
/** A row as PostgREST returns it (Postgres writes times with +00:00): sealed, with the legacy plain columns empty. */
const row = (over: Record<string, unknown> = {}) => ({
  id: '0b6f3c1e-2a4d-4c8e-9f10-1234567890ab',
  submit_key: KEY_HASH,
  token: '4821',
  sealed: sealedOf(),
  skill_id: null,
  lang: null,
  answers: {},
  papers: [],
  status: 'new',
  created_at: '2026-12-09T10:00:00+00:00',
  updated_at: '2026-12-09T10:00:00+00:00',
  seen_at: null,
  done_at: null,
  handled_by: null,
  expires_at: '2026-12-10T10:00:00+00:00',
  resubmitted: false,
  ...over,
});

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}
type Reply = Response | (() => Response) | Error;

/** A fetch that answers from a queue and records each request. */
function fakeFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const fn: FetchLike = async (url, init = {}) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const r = replies.shift();
    if (!r) throw new Error(`unexpected request ${init.method ?? 'GET'} ${url}`);
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r() : r;
  };
  return { fn, calls };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const empty = (status = 204, headers: Record<string, string> = {}) => new Response(null, { status, headers });
const clash = (index: string) =>
  json(409, { code: '23505', message: `duplicate key value violates unique constraint "${index}"`, details: 'Key already exists.' });
const purged = (n = 0) => empty(204, { 'content-range': `*/${n}` });

/** The row the save function sends back: no submit key, envelope, MAC or plain column (supabase/migrations/20261212000000_*). */
const meta = (over: Record<string, unknown> = {}) => {
  const { submit_key: _k, sealed: _s, skill_id: _i, lang: _l, answers: _a, papers: _p, ...m } = row(over);
  void [_k, _s, _i, _l, _a, _p];
  return m;
};

describe('Supabase store: requests', () => {
  it('saves a form with one call to the counter_submit_sealed function: exact URL, headers and body, and no purge on the way', async () => {
    const { fn, calls } = fakeFetch([json(200, { outcome: 'created', row: meta() })]);
    const store = supabaseStore(env(), fn);
    const out = await store.submit(form(), NOW);
    const hash = submitKey(form().submissionId);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`POST ${RPC}`]);
    // The new secret key goes in apikey only; never as a Bearer token.
    expect(calls[0].headers).toEqual({ apikey: NEW_KEY, Accept: 'application/json', 'Content-Type': 'application/json' });
    const body = calls[0].body as Record<string, unknown>;
    // Only the envelope, its MAC and the submit key: the form, its id and its language never leave in the clear.
    expect(Object.keys(body).sort()).toEqual(['p_content_mac', 'p_previous_mac', 'p_sealed', 'p_submit_key', 'p_ttl_seconds']);
    expect(body).toMatchObject({ p_submit_key: hash, p_previous_mac: null, p_ttl_seconds: 24 * 3600 });
    expect(body.p_sealed).toMatch(ENVELOPE_RE);
    const content = { skillId: 'income-certificate', lang: 'gu', answers: form().answers, papers: form().papers };
    expect(JSON.parse(unseal(RING, hash, body.p_sealed))).toEqual(content);
    expect(body.p_content_mac).toBe(contentMac(RING, hash, content));
    for (const plain of ['Ramesh', 'રમેશ', '120000', 'income-certificate', 'aadhaar', 'address_proof']) expect(JSON.stringify(calls)).not.toContain(plain);
    // The browser's submission id itself is never sent to the database.
    expect(JSON.stringify(calls)).not.toContain(form().submissionId);
    expect(out).toMatchObject({ created: true, updated: false });
    // Saving gives the token and times back, never the form.
    expect(out.submission).toEqual({
      id: row().id, token: '4821', status: 'new', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), seenAt: null, doneAt: null, handledBy: null,
      expiresAt: '2026-12-10T10:00:00.000Z', resubmitted: false,
    });
    const short = fakeFetch([json(200, { outcome: 'created', row: meta() })]);
    await supabaseStore({ ...env(), submissionTtlHours: 1 }, short.fn).submit(form(), NOW);
    expect((short.calls[0].body as { p_ttl_seconds: number }).p_ttl_seconds).toBe(3600);
  });

  it('sends a legacy service_role JWT as apikey and as a Bearer token', async () => {
    const { fn, calls } = fakeFetch([purged(), json(200, [row()])]);
    await supabaseStore(env(JWT_KEY), fn).byToken('4821', NOW);
    expect(calls).toHaveLength(2);
    for (const c of calls) expect(c.headers).toMatchObject({ apikey: JWT_KEY, Authorization: `Bearer ${JWT_KEY}` });
  });

  it('reads what the function did: the same form again changes nothing; changed answers keep the token', async () => {
    const same = fakeFetch([json(200, { outcome: 'same', row: meta({ status: 'seen', handled_by: 'desk1' }) })]);
    expect(await supabaseStore(env(), same.fn).submit(form(), NOW)).toMatchObject({ created: false, updated: false, submission: { token: '4821', status: 'seen' } });
    const edited = form({ answers: { ...form().answers, annual_income: { value: '150000' } } });
    const changed = fakeFetch([json(200, { outcome: 'updated', row: meta({ resubmitted: true }) })]);
    expect(await supabaseStore(env(), changed.fn).submit(edited, NOW)).toMatchObject({ created: false, updated: true, submission: { token: '4821', resubmitted: true } });
    expect(changed.calls).toHaveLength(1);
    // The same form gives the same MAC (a random IV makes the envelopes differ); a changed one another MAC.
    const again = fakeFetch([json(200, { outcome: 'same', row: meta() })]);
    await supabaseStore(env(), again.fn).submit(form(), NOW);
    const b1 = changed.calls[0].body as Record<string, string>;
    const b2 = again.calls[0].body as Record<string, string>;
    expect(b2.p_content_mac).not.toBe(b1.p_content_mac);
    const third = fakeFetch([json(200, { outcome: 'same', row: meta() })]);
    await supabaseStore(env(), third.fn).submit(form(), NOW);
    const b3 = third.calls[0].body as Record<string, string>;
    expect(b3.p_content_mac).toBe(b2.p_content_mac);
    expect(b3.p_sealed).not.toBe(b2.p_sealed);
  });

  it('says "full" when the database finds no free token, and "schema" when the function is missing (migration not run)', async () => {
    const full = fakeFetch([json(503, { code: '53400', message: 'counter_full' })]);
    await expect(supabaseStore(env(), full.fn).submit(form(), NOW)).rejects.toMatchObject({ code: 'full' });
    const missingFn = fakeFetch([json(404, { code: 'PGRST202', message: 'Could not find the function public.counter_submit' })]);
    await expect(supabaseStore(env(), missingFn.fn).submit(form(), NOW)).rejects.toMatchObject({ code: 'schema', status: 404 });
    for (const reply of [json(200, [meta()]), json(200, { outcome: 'maybe', row: meta() }), json(200, { outcome: 'created' }), new Response('ok', { status: 200 })]) {
      const odd = fakeFetch([reply]);
      await expect(supabaseStore(env(), odd.fn).submit(form(), NOW)).rejects.toMatchObject({ code: 'bad_reply' });
    }
  });

  it('a slow store: concurrent sends each make exactly one call, so the app holds no read-then-write window of its own', async () => {
    // A stand-in for the function: one send per key at a time (the advisory lock), each reply after a delay.
    const byKey = new Map<string, { token: string; mac: string }>();
    const locks = new Map<string, Promise<unknown>>();
    let calls = 0;
    const fn: FetchLike = async (_url, init = {}) => {
      calls++;
      const b = JSON.parse(String(init.body)) as { p_submit_key: string; p_content_mac: string };
      const run = async () => {
        await new Promise((r) => setTimeout(r, 5 + Math.random() * 20));
        const cur = byKey.get(b.p_submit_key);
        const mac = b.p_content_mac;
        if (cur && cur.mac === mac) return json(200, { outcome: 'same', row: meta({ token: cur.token }) });
        if (cur) return (cur.mac = mac), json(200, { outcome: 'updated', row: meta({ token: cur.token }) });
        const token = String(1000 + byKey.size);
        byKey.set(b.p_submit_key, { token, mac });
        return json(200, { outcome: 'created', row: meta({ token }) });
      };
      const prev = locks.get(b.p_submit_key) ?? Promise.resolve();
      const next = prev.then(run);
      locks.set(b.p_submit_key, next.catch(() => undefined));
      return next;
    };
    const store = supabaseStore(env(), fn);
    const taps = await Promise.all(Array.from({ length: 20 }, () => store.submit(form(), NOW)));
    expect(calls).toBe(20);
    expect(taps.filter((t) => t.created)).toHaveLength(1);
    expect(new Set(taps.map((t) => t.submission.token)).size).toBe(1);
    const others = await Promise.all(Array.from({ length: 30 }, (_, i) => store.submit(form({ submissionId: `x${String(i).padStart(31, '0')}` }), NOW)));
    expect(new Set(others.map((t) => t.submission.token)).size).toBe(30);
  });

  it('lists live rows newest first, with the since and from filters, at most LIST_MAX', async () => {
    const { fn, calls } = fakeFetch([purged(), json(200, [row(), row({ id: '1b6f3c1e-2a4d-4c8e-9f10-1234567890ab', token: '1234' })])]);
    const since = '2026-12-09T09:59:55.000Z';
    const from = '2026-12-08T18:30:00.000Z';
    const list = await supabaseStore(env(), fn).list({ since, from }, NOW);
    expect(calls[1].url).toBe(`${BASE}?select=${COLUMNS}&expires_at=gt.${enc(NOW.toISOString())}&order=created_at.desc&limit=${LIST_MAX}&updated_at=gt.${enc(since)}&created_at=gte.${enc(from)}`);
    expect(list.map((s) => s.token)).toEqual(['4821', '1234']);
  });

  it('opens by token and by id; an id that is not a UUID never reaches the database', async () => {
    const { fn, calls } = fakeFetch([purged(), json(200, [row()]), json(200, [])]);
    const store = supabaseStore(env(), fn);
    expect((await store.byToken('4821', NOW))?.id).toBe(row().id);
    expect(calls[1].url).toBe(`${BASE}?token=eq.4821&expires_at=gt.${enc(NOW.toISOString())}&select=${COLUMNS}&limit=1`);
    expect(await store.byId('9b6f3c1e-2a4d-4c8e-9f10-1234567890ab', NOW)).toBeNull();
    expect(await store.byId("x' or 1=1", NOW)).toBeNull();
    expect(calls).toHaveLength(3);
  });

  it('marks seen only a new form, and marks done with a deletion an hour later (or the original expiry if sooner)', async () => {
    const seen = fakeFetch([json(200, [row()]), json(200, [row({ status: 'seen', handled_by: 'desk1' })])]);
    const s = await supabaseStore(env(), seen.fn).markSeen(row().id, 'desk1', NOW);
    expect(seen.calls[1].url).toBe(`${BASE}?id=eq.${row().id}&status=eq.new&expires_at=gt.${enc(NOW.toISOString())}&select=${COLUMNS}`);
    expect(seen.calls[1].body).toEqual({ status: 'seen', seen_at: NOW.toISOString(), updated_at: NOW.toISOString(), handled_by: 'desk1' });
    expect(s).toMatchObject({ status: 'seen', handledBy: 'desk1' });

    const already = fakeFetch([json(200, [row({ status: 'done' })])]);
    expect((await supabaseStore(env(), already.fn).markSeen(row().id, 'desk2', NOW))?.status).toBe('done');
    expect(already.calls).toHaveLength(1);

    const seenAt = '2026-12-09T10:00:00.000Z';
    const done = fakeFetch([json(200, [row({ status: 'seen' })]), json(200, [row({ status: 'done' })])]);
    expect(await supabaseStore(env(), done.fn).markDone(row().id, 'desk1', seenAt, NOW)).toMatchObject({ status: 'done', submission: { status: 'done' } });
    // Only the version the clerk saw, to the millisecond, and not one already done.
    expect(done.calls[1].url).toBe(
      `${BASE}?id=eq.${row().id}&updated_at=gte.${enc(seenAt)}&updated_at=lt.${enc('2026-12-09T10:00:00.001Z')}&status=neq.done&expires_at=gt.${enc(NOW.toISOString())}&select=${COLUMNS}`,
    );
    expect(done.calls[1].body).toEqual({ status: 'done', done_at: NOW.toISOString(), updated_at: NOW.toISOString(), handled_by: 'desk1', expires_at: at(DONE_KEEP_MS).toISOString() });

    const soon = fakeFetch([json(200, [row({ expires_at: at(10 * 60_000).toISOString() })]), json(200, [row({ status: 'done' })])]);
    await supabaseStore(env(), soon.fn).markDone(row().id, 'desk1', seenAt, NOW);
    expect((soon.calls[1].body as { expires_at: string }).expires_at).toBe(at(10 * 60_000).toISOString());
  });

  it('does not mark done a form sent again since the clerk opened it, even if the change lands between the read and the write', async () => {
    const seenAt = '2026-12-09T10:00:00.000Z';
    const resent = row({ updated_at: '2026-12-09T10:04:00.123456+00:00', resubmitted: true });
    // Already changed when read: no write at all.
    const before = fakeFetch([json(200, [resent])]);
    expect(await supabaseStore(env(), before.fn).markDone(row().id, 'desk1', seenAt, NOW)).toMatchObject({ status: 'changed', submission: { updatedAt: '2026-12-09T10:04:00.123Z', resubmitted: true } });
    expect(before.calls).toHaveLength(1);
    // Changed between the read and the write: the conditional PATCH matches nothing, and the new version comes back.
    const between = fakeFetch([json(200, [row()]), json(200, []), json(200, [resent])]);
    expect(await supabaseStore(env(), between.fn).markDone(row().id, 'desk1', seenAt, NOW)).toMatchObject({ status: 'changed', submission: { resubmitted: true } });
    expect(between.calls.map((c) => c.method)).toEqual(['GET', 'PATCH', 'GET']);
    // Database times carry microseconds; the clerk's has milliseconds: still the same version.
    const micro = fakeFetch([json(200, [row({ updated_at: '2026-12-09T10:00:00.000789+00:00' })]), json(200, [row({ status: 'done' })])]);
    expect((await supabaseStore(env(), micro.fn).markDone(row().id, 'desk1', seenAt, NOW)).status).toBe('done');
    const gone = fakeFetch([json(200, [])]);
    expect(await supabaseStore(env(), gone.fn).markDone(row().id, 'desk1', seenAt, NOW)).toEqual({ status: 'gone' });
  });

  it('purges expired rows, reports the count, and does it at most once a minute per process', async () => {
    const { fn, calls } = fakeFetch([purged(3), json(200, []), json(200, []), purged(0), json(200, [])]);
    const store = supabaseStore(env(), fn);
    await store.list({}, NOW);
    await store.list({}, at(30_000));
    await store.list({}, at(61_000));
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2);
    const direct = fakeFetch([purged(7)]);
    expect(await supabaseStore(env(), direct.fn).purgeExpired(NOW)).toBe(7);
    const unknown = fakeFetch([empty(204)]);
    expect(await supabaseStore(env(), unknown.fn).purgeExpired(NOW)).toBe(-1);
  });
});

describe('Supabase store: failures', () => {
  const failsWith = async (reply: Reply) => {
    const { fn } = fakeFetch([reply]);
    try {
      await supabaseStore(env(), fn).byId(row().id, NOW);
    } catch (e) {
      return e;
    }
    return null;
  };
  it('names each failure with a code and never a value', async () => {
    expect(await failsWith(new TypeError('fetch failed'))).toMatchObject({ code: 'unavailable' });
    expect(await failsWith(json(401, { message: 'Invalid API key' }))).toMatchObject({ code: 'key', status: 401 });
    expect(await failsWith(json(403, { message: 'permission denied' }))).toMatchObject({ code: 'key', status: 403 });
    expect(await failsWith(json(404, { code: 'PGRST205', message: 'Could not find the table' }))).toMatchObject({ code: 'schema', status: 404 });
    expect(await failsWith(json(500, { message: 'boom' }))).toMatchObject({ code: 'unavailable', status: 500 });
    expect(await failsWith(json(503, {}))).toMatchObject({ code: 'unavailable', status: 503 });
    expect(await failsWith(new Response('<html>gateway</html>', { status: 200 }))).toMatchObject({ code: 'bad_reply' });
    const e = (await failsWith(json(500, { message: 'Ramesh Patel 120000' }))) as StoreError;
    expect(e).toBeInstanceOf(StoreError);
    expect(e.message).not.toMatch(/Ramesh|120000/);
  });
  it('a refused save (a check in the table, a timeout) is a failure with its status, never retried by the app', async () => {
    const { fn, calls } = fakeFetch([json(400, { code: '23514', message: 'new row violates check constraint' })]);
    await expect(supabaseStore(env(), fn).submit(form(), NOW)).rejects.toMatchObject({ code: 'unavailable', status: 400 });
    expect(calls).toHaveLength(1);
    const down = fakeFetch([new TypeError('fetch failed')]);
    await expect(supabaseStore(env(), down.fn).submit(form(), NOW)).rejects.toMatchObject({ code: 'unavailable' });
  });
  it('a failed purge does not stop the request it came with', async () => {
    const { fn } = fakeFetch([json(500, {}), json(200, [row()])]);
    expect((await supabaseStore(env(), fn).byToken('4821', NOW))?.token).toBe('4821');
  });
});

describe('Supabase store: encrypted at rest', () => {
  const other = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 11 + 5) & 0xff));
  const read = async (r: Record<string, unknown>, e = env()) => {
    const { fn } = fakeFetch([purged(), json(200, [r])]);
    return (await supabaseStore(e, fn).byToken('4821', NOW))!;
  };

  it('opens a sealed row for the desk: every answer, the papers, the form and the language', async () => {
    expect(await read(row())).toMatchObject({ skillId: 'income-certificate', lang: 'gu', answers: form().answers, papers: form().papers, unreadable: false });
  });

  it('reads a row written before encryption from its plain columns', async () => {
    const legacy = row({ sealed: null, skill_id: 'income-certificate', lang: 'hi', answers: form().answers, papers: form().papers });
    expect(await read(legacy)).toMatchObject({ skillId: 'income-certificate', lang: 'hi', answers: form().answers, papers: form().papers, unreadable: false });
    // A plain row with no form or language is not a form: unreadable, not a crash.
    expect(await read(row({ sealed: null }))).toMatchObject({ unreadable: true, skillId: '', answers: {}, papers: [] });
  });

  it('a row changed in storage, moved to another row, or sealed with an unknown key is unreadable: no crash, no value', async () => {
    const env0 = row().sealed as string;
    const flip = (part: number) => env0.split('.').map((p, i) => (i === part ? Buffer.from(Buffer.from(p, 'base64url').map((b, j) => (j === 0 ? b ^ 1 : b))).toString('base64url') : p)).join('.');
    const cases = [
      row({ sealed: flip(2) }), row({ sealed: flip(3) }), row({ sealed: flip(4) }), row({ sealed: 'v1.not-an-envelope' }),
      row({ submit_key: 'b'.repeat(64) }), row({ sealed: seal(keyring(other), KEY_HASH, JSON.stringify({ skillId: 'x', lang: 'en', answers: {}, papers: [] })) }),
      // Decrypts, but is not a form.
      row({ sealed: seal(RING, KEY_HASH, '"just text"') }), row({ sealed: seal(RING, KEY_HASH, JSON.stringify({ skillId: 'income-certificate', lang: 'xx', answers: {}, papers: [] })) }),
      row({ sealed: seal(RING, KEY_HASH, JSON.stringify({ skillId: 'income-certificate', lang: 'en', answers: { a: { value: 7 } }, papers: [] })) }),
    ];
    for (const r of cases) {
      const got = await read(r);
      expect(got, String(r.sealed).slice(0, 30)).toMatchObject({ unreadable: true, skillId: '', answers: {}, papers: [], token: '4821', status: 'new' });
      expect(JSON.stringify(got)).not.toMatch(/Ramesh|120000|aadhaar/);
    }
  });

  it('after a key rotation, reads rows sealed with FORM_DATA_KEY_PREVIOUS, and seals new ones with the new key', async () => {
    const rotated = { ...env(), formDataKey: other.toString('base64'), formDataKeyPrevious: DATA_KEY.toString('base64') };
    expect(await read(row(), rotated)).toMatchObject({ answers: form().answers, unreadable: false });
    // Without the previous key, the old row cannot be opened.
    expect(await read(row(), { ...rotated, formDataKeyPrevious: '' })).toMatchObject({ unreadable: true });
    const { fn, calls } = fakeFetch([json(200, { outcome: 'same', row: meta() })]);
    await supabaseStore(rotated, fn).submit(form(), NOW);
    const body = calls[0].body as Record<string, string>;
    expect(body.p_sealed.split('.')[1]).toBe(keyring(other).current.kid);
    // The previous key's MAC goes along, so a form saved before the rotation is still "the same form" when sent again.
    const content = { skillId: 'income-certificate', lang: 'gu', answers: form().answers, papers: form().papers };
    expect(body.p_content_mac).toBe(contentMac(keyring(other), KEY_HASH, content));
    expect(body.p_previous_mac).toBe(contentMac(RING, KEY_HASH, content));
  });

  it('fails closed with no usable FORM_DATA_KEY: every call is refused with seal_key and nothing is sent', async () => {
    for (const formDataKey of ['', 'short', Buffer.alloc(32).toString('base64'), DATA_KEY.toString('hex')]) {
      const { fn, calls } = fakeFetch([]);
      const store = supabaseStore({ ...env(), formDataKey }, fn);
      expect(store.kind).toBe('supabase');
      await expect(store.submit(form(), NOW)).rejects.toMatchObject({ code: 'seal_key' });
      await expect(store.list({}, NOW)).rejects.toMatchObject({ code: 'seal_key' });
      await expect(store.byToken('4821', NOW)).rejects.toMatchObject({ code: 'seal_key' });
      await expect(store.byId(row().id, NOW)).rejects.toMatchObject({ code: 'seal_key' });
      await expect(store.markSeen(row().id, 'desk1', NOW)).rejects.toMatchObject({ code: 'seal_key' });
      await expect(store.markDone(row().id, 'desk1', NOW.toISOString(), NOW)).rejects.toMatchObject({ code: 'seal_key' });
      await expect(store.purgeExpired(NOW)).rejects.toMatchObject({ code: 'seal_key' });
      expect(calls).toHaveLength(0);
    }
    // The previous key alone is not enough to save.
    const { fn, calls } = fakeFetch([]);
    await expect(supabaseStore({ ...env(), formDataKey: '', formDataKeyPrevious: DATA_KEY.toString('base64') }, fn).submit(form(), NOW)).rejects.toMatchObject({ code: 'seal_key' });
    expect(calls).toHaveLength(0);
    expect(String(new StoreError('seal_key'))).toBe('StoreError: store seal_key');
  });
});

/* ------------------------------------------------------------------ memory ------------------------------------------------------------------ */

describe('memory store (the no-key fallback)', () => {
  const mk = (hours = 24) => memoryStore({ submissionTtlHours: hours });
  const many = (n: number) => Array.from({ length: n }, (_, i) => form({ submissionId: `id${String(i).padStart(30, '0')}` }));

  it('gives every live form its own 4-digit token, and the same id keeps its token', async () => {
    const store = mk();
    const out = await Promise.all(many(300).map((f) => store.submit(f, NOW)));
    const tokens = out.map((o) => o.submission.token);
    expect(new Set(tokens).size).toBe(300);
    for (const t of tokens) expect(t).toMatch(/^[1-9]\d{3}$/);
    const again = await store.submit(many(1)[0], at(1000));
    expect(again).toMatchObject({ created: false, submission: { token: tokens[0] } });
  });

  it('an unchanged resend changes nothing; a changed one keeps the token, goes back to new and is marked as sent again', async () => {
    const store = mk();
    const first = (await store.submit(form(), NOW)).submission;
    await store.markSeen(first.id, 'desk1', at(1000));
    const same = await store.submit(form(), at(2000));
    expect(same.updated).toBe(false);
    expect(same.submission).toMatchObject({ status: 'seen', resubmitted: false, updatedAt: at(1000).toISOString() });
    const edited = await store.submit(form({ papers: form().papers.map((p) => ({ ...p, status: 'have' as const })) }), at(3000));
    expect(edited).toMatchObject({ created: false, updated: true, submission: { token: first.token, status: 'new', resubmitted: true, handledBy: null, seenAt: null } });
  });

  it('lists today\'s forms newest first, filters by since and from, and opens by token or id', async () => {
    const store = mk();
    const a = (await store.submit(many(2)[0], NOW)).submission;
    const b = (await store.submit(many(2)[1], at(60_000))).submission;
    expect((await store.list({}, at(61_000))).map((s) => s.id)).toEqual([b.id, a.id]);
    expect((await store.list({ since: at(30_000).toISOString() }, at(61_000))).map((s) => s.id)).toEqual([b.id]);
    expect((await store.list({ from: at(1).toISOString() }, at(61_000))).map((s) => s.id)).toEqual([b.id]);
    expect((await store.byToken(a.token, at(61_000)))?.id).toBe(a.id);
    expect((await store.byId(b.id, at(61_000)))?.token).toBe(b.token);
    expect(await store.byToken('0000', NOW)).toBeNull();
  });

  it('deletes forms at their expiry, and a done form an hour after Mark done; the token is free again', async () => {
    const store = mk(2);
    const a = (await store.submit(many(2)[0], NOW)).submission;
    const b = (await store.submit(many(2)[1], NOW)).submission;
    const done = await store.markDone(b.id, 'desk1', b.updatedAt, at(10 * 60_000));
    expect(done).toMatchObject({ status: 'done', submission: { status: 'done', handledBy: 'desk1', expiresAt: at(10 * 60_000 + DONE_KEEP_MS).toISOString() } });
    expect(await store.byId(b.id, at(10 * 60_000 + DONE_KEEP_MS + 1))).toBeNull();
    expect((await store.byId(a.id, at(90 * 60_000)))?.id).toBe(a.id);
    expect(await store.byToken(a.token, at(2 * 3_600_000 + 1))).toBeNull();
    expect(await store.purgeExpired(at(3 * 3_600_000))).toBe(0);
    expect(await store.list({}, at(3 * 3_600_000))).toEqual([]);
  });

  it('marks seen only once and never undoes done; unknown or expired ids give null', async () => {
    const store = mk();
    const a = (await store.submit(form(), NOW)).submission;
    expect((await store.markSeen(a.id, 'desk1', at(1)))?.handledBy).toBe('desk1');
    expect((await store.markSeen(a.id, 'desk2', at(2)))?.handledBy).toBe('desk1');
    const seen = (await store.byId(a.id, at(2)))!;
    expect((await store.markDone(a.id, 'desk2', seen.updatedAt, at(3))).status).toBe('done');
    expect((await store.markSeen(a.id, 'desk1', at(4)))?.status).toBe('done');
    expect(await store.markSeen('nope', 'desk1', NOW)).toBeNull();
    expect(await store.markDone('nope', 'desk1', NOW.toISOString(), NOW)).toEqual({ status: 'gone' });
  });

  it('Mark done after the form was sent again with changes: not marked, and the new version comes back', async () => {
    const store = mk();
    const a = (await store.submit(form(), NOW)).submission;
    await store.submit(form({ answers: { ...form().answers, annual_income: { value: '150000' } } }), at(60_000));
    const r = await store.markDone(a.id, 'desk1', a.updatedAt, at(120_000));
    expect(r).toMatchObject({ status: 'changed', submission: { status: 'new', resubmitted: true, answers: { annual_income: { value: '150000' } } } });
    expect((await store.byId(a.id, at(121_000)))?.status).toBe('new');
    if (r.status !== 'changed') throw new Error('expected changed');
    expect((await store.markDone(a.id, 'desk1', r.submission.updatedAt, at(130_000))).status).toBe('done');
  });

  it('looks a form up by its key alone: the same id under another form updates that row and never deletes a live one', async () => {
    const store = mk();
    const first = (await store.submit(form(), NOW)).submission;
    const other = await store.submit(form({ skillId: 'birth-certificate-copy', answers: { copy_place: { value: 'Surat' } }, papers: [] }), at(1000));
    expect(other).toMatchObject({ created: false, updated: true, submission: { id: first.id, token: first.token, resubmitted: true } });
    expect((await store.byId(first.id, at(1000)))?.skillId).toBe('birth-certificate-copy');
    expect(await store.list({}, at(2000))).toHaveLength(1);
  });

  it('many sends at once: a double tap makes one row, other forms each get their own token, and edits are never lost', async () => {
    const store = mk();
    const taps = await Promise.all(Array.from({ length: 50 }, () => store.submit(form(), NOW)));
    expect(taps.filter((t) => t.created)).toHaveLength(1);
    expect(new Set(taps.map((t) => t.submission.id)).size).toBe(1);
    const incomes = Array.from({ length: 20 }, (_, i) => String(100000 + i));
    await Promise.all(incomes.map((v) => store.submit(form({ answers: { ...form().answers, annual_income: { value: v } } }), at(1000))));
    const [only] = await store.list({}, at(2000));
    expect(incomes).toContain(only.answers.annual_income.value);
    expect(only.token).toBe(taps[0].submission.token);
  });

  it('returns copies: changing an answer from the store does not change the stored form', async () => {
    const store = mk();
    const { id } = (await store.submit(form(), NOW)).submission;
    const a = (await store.byId(id, NOW))!;
    a.answers.annual_income.value = '1';
    a.papers[0].status = 'missing';
    expect((await store.byId(id, NOW))?.answers.annual_income.value).toBe('120000');
    expect((await store.byId(id, NOW))?.papers[0].status).toBe('have');
    expect(JSON.stringify(await store.byId(id, NOW))).not.toMatch(/submitKey|sealed|contentMac/);
  });

  it('says "full" when no token is free', async () => {
    const rows = new Map();
    const store = memoryStore({ submissionTtlHours: 24 }, rows);
    for (let t = 1000; t <= 9999; t++) rows.set(`r${t}`, { id: `r${t}`, token: String(t), expiresAt: at(3_600_000).toISOString(), submitKey: `k${t}` } as unknown as Submission & { submitKey: string });
    await expect(store.submit(form(), NOW)).rejects.toMatchObject({ code: 'full' });
  });
});

describe('memory store: encrypted too', () => {
  const b64 = (b: Buffer) => b.toString('base64');
  const other = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 11 + 5) & 0xff));

  it('keeps only the envelope and its MAC in its rows, sealed with FORM_DATA_KEY when it is set', async () => {
    const rows = new Map<string, Record<string, unknown>>();
    const store = memoryStore({ submissionTtlHours: 24, formDataKey: b64(DATA_KEY), formDataKeyPrevious: '' }, rows as never);
    const { submission } = await store.submit(form(), NOW);
    const kept = rows.get(submission.id)!;
    expect(JSON.stringify(kept)).not.toMatch(/Ramesh|રમેશ|120000|income-certificate|aadhaar|address_proof/);
    expect(String(kept.sealed).split('.')[1]).toBe(RING.current.kid);
    expect(JSON.parse(unseal(RING, KEY_HASH, kept.sealed))).toMatchObject({ skillId: 'income-certificate', answers: form().answers });
  });

  it('with no key, uses a random key of its own: a reload of the module (same rows, same key) still reads them', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const g = globalThis as unknown as { __formMitraRows?: Map<string, unknown>; __formMitraRandomKey?: unknown };
    const noKey = { supabaseUrl: '', supabaseServiceKey: '', submissionTtlHours: 24, formDataKey: '', formDataKeyPrevious: '' };
    const a = createStore(noKey);
    const { submission } = await a.submit(form({ submissionId: 'reload-test-0000000000000000' }), NOW);
    const b = createStore(noKey);
    expect(b).not.toBe(a);
    expect(await b.byId(submission.id, NOW)).toMatchObject({ answers: form().answers, unreadable: false });
    expect(g.__formMitraRandomKey).toBeDefined();
    g.__formMitraRows?.delete(submission.id);
    // Two stores with their own random keys cannot read each other's rows.
    const rows = new Map();
    await memoryStore({ submissionTtlHours: 24 }, rows).submit(form(), NOW);
    const [id] = rows.keys();
    expect(await memoryStore({ submissionTtlHours: 24 }, rows).byId(id, NOW)).toMatchObject({ unreadable: true, answers: {} });
    vi.unstubAllEnvs();
  });

  it('a changed row is unreadable, not a crash; it can still be marked done', async () => {
    const rows = new Map<string, Record<string, unknown>>();
    const store = memoryStore({ submissionTtlHours: 24, formDataKey: b64(DATA_KEY) }, rows as never);
    const { submission } = await store.submit(form(), NOW);
    const r = rows.get(submission.id)!;
    const parts = String(r.sealed).split('.');
    parts[3] = Buffer.from(Buffer.from(parts[3], 'base64url').map((b, i) => (i === 5 ? b ^ 0x20 : b))).toString('base64url');
    r.sealed = parts.join('.');
    const got = (await store.byToken(submission.token, NOW))!;
    expect(got).toMatchObject({ unreadable: true, skillId: '', answers: {}, papers: [], token: submission.token });
    expect((await store.list({}, NOW))[0]).toMatchObject({ unreadable: true });
    expect((await store.markDone(submission.id, 'desk1', got.updatedAt, at(1000))).status).toBe('done');
  });

  it('rotation: written with the old key, read with FORM_DATA_KEY_PREVIOUS; the same form again is "the same"; a change is sealed with the new key', async () => {
    const rows = new Map<string, Record<string, unknown>>();
    const before = memoryStore({ submissionTtlHours: 24, formDataKey: b64(DATA_KEY) }, rows as never);
    const first = (await before.submit(form(), NOW)).submission;
    const after = memoryStore({ submissionTtlHours: 24, formDataKey: b64(other), formDataKeyPrevious: b64(DATA_KEY) }, rows as never);
    expect(await after.byId(first.id, NOW)).toMatchObject({ answers: form().answers, unreadable: false });
    expect(await after.submit(form(), at(1000))).toMatchObject({ created: false, updated: false });
    expect(String(rows.get(first.id)!.sealed).split('.')[1]).toBe(RING.current.kid);
    const changed = await after.submit(form({ answers: { ...form().answers, annual_income: { value: '135000' } } }), at(2000));
    expect(changed).toMatchObject({ updated: true, submission: { token: first.token } });
    expect(String(rows.get(first.id)!.sealed).split('.')[1]).toBe(keyring(other).current.kid);
    expect((await after.byId(first.id, at(2000)))?.answers.annual_income.value).toBe('135000');
    // Once the previous key is dropped, nothing sealed with it is left to read.
    const later = memoryStore({ submissionTtlHours: 24, formDataKey: b64(other) }, rows as never);
    expect((await later.byId(first.id, at(3000)))?.unreadable).toBe(false);
  });
});

describe('choosing the store', () => {
  it('uses Supabase only with both settings, else memory; the failing double fails every call', async () => {
    expect(createStore(env()).kind).toBe('supabase');
    expect(createStore({ ...env(), supabaseUrl: '', supabaseServiceKey: '' }).kind).toBe('memory');
    const f: SubmissionStore = failingStore('schema');
    await expect(f.submit(form())).rejects.toMatchObject({ code: 'schema' });
    await expect(f.list({})).rejects.toBeInstanceOf(StoreError);
  });
});

describe('the migration', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261209000000_counter_submissions.sql', import.meta.url), 'utf8');

  it('schedules the purge with pg_cron, replacing its own job, and never fails where pg_cron is missing', () => {
    const purge = sql.slice(sql.indexOf('-- The purge.'));
    expect(purge).toMatch(/to_regprocedure\('cron\.schedule\(text,text,text\)'\) is null/);
    expect(purge).toMatch(/create extension if not exists pg_cron[^;]*;\s*exception when others then\s*raise notice[^;]*;\s*return;/);
    expect(purge).toMatch(/perform cron\.unschedule\(jobid\) from cron\.job where jobname = 'form-mitra-purge';/);
    expect(purge).toMatch(/perform cron\.schedule\('form-mitra-purge', '\*\/15 \* \* \* \*', 'delete from public\.counter_submissions where expires_at <= now\(\)'\);/);
    // The whole block is guarded: a failure to schedule is a notice, not an error that stops the migration.
    expect(purge).toMatch(/exception when others then\s*raise notice 'Could not schedule the purge/);
  });

  it('keeps a form at most 24 hours and lets only the service role save one', () => {
    expect(sql).toMatch(/check \(expires_at <= updated_at \+ interval '24 hours 1 minute'\)/);
    expect(sql).toMatch(/p_ttl_seconds < 3600 or p_ttl_seconds > 86400/);
    expect(sql).toMatch(/revoke all on function public\.counter_submit\([^)]*\) from public;/);
    expect(sql).toMatch(/alter table public\.counter_submissions enable row level security;/);
  });
});
