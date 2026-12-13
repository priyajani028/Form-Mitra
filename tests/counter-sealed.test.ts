import { describe, expect, it } from 'vitest';
import { memoryStore, submitKey, supabaseStore, type SubmissionStore } from '../lib/adapters/store';
import type { FetchLike } from '../lib/adapters/types';
import { checkSubmission, paperLabel, type CleanSubmission, type PaperRecord } from '../lib/submission';
import { getSkill, SKILLS } from '../lib/skills';
import { altsOf } from '../lib/papers';
import { ENVELOPE_RE, keyring, unseal } from '../lib/seal';
import type { Lang, SkillField } from '../lib/types';

/**
 * "No plaintext leaves the server": a realistic, fully filled form of every ready skill, with names in Gujarati, Hindi and
 * Latin script, registration numbers, dates and papers brought instead, goes through both stores: saved, saved again,
 * changed, listed, opened, seen, done and expired. Every request body and URL sent to Supabase (a PostgREST stand-in that
 * keeps rows as the database would), every row it keeps, and every row of the memory store is captured, and none may
 * hold an answer, a name in either spelling, a paper id or name, or the form's id. The desk still reads every value back.
 * Dummy data and dummy keys only.
 */

const DATA_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 13 + 1) & 0xff));
const DATA_KEY_B64 = DATA_KEY.toString('base64');
const RING = keyring(DATA_KEY);
const NOW = new Date('2026-12-12T09:00:00.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);

const NAMES = ['પૂજા શાહ', 'रुद्र पटेल', 'Meera Desai', 'ધ્રુવ મહેતા', 'अनीता शर्मा', 'Kavya Iyer', 'હેતલ પંડ્યા', 'सुरेश यादव'];
const DATES = ['2019-08-15', '1987-01-26', '2024-11-03', '2001-03-09', '1995-12-31'];
const REGNOS = ['B/2019/04821', 'D/2021/13579', 'B/2018/00427'];
const TENEMENTS = ['4512003487', '3301984576'];
/** Realistic values for the free-text fields, in all three scripts. Anything not listed gets a generic Gujarati address. */
const TEXTS: Record<string, string> = {
  copy_place: 'Ahmedabad', death_place: 'સિવિલ હોસ્પિટલ અસારવા', death_relation: 'पुत्र', purpose: 'scholarship for college',
  marriage_place: 'Surat Arya Samaj', nac_event: 'birth', nac_place: 'वडोदरा', taxpay_ward: 'Maninagar', taxpay_period: '2024-25',
  shop_address: 'શોપ 12 સી.જી. રોડ નવરંગપુરા', shop_business: 'tailoring and alterations', water_kind: 'new water connection',
  welfare_bank: 'State Bank of India Navrangpura',
};

function valueFor(f: SkillField, i: number): string {
  switch (f.type) {
    case 'person_name':
      return NAMES[i % NAMES.length];
    case 'date':
      return DATES[i % DATES.length];
    case 'regno':
      return REGNOS[i % REGNOS.length];
    case 'amount':
      return String(1_250_000 + i * 1_111);
    case 'digits':
      return TENEMENTS[i % TENEMENTS.length];
    default:
      return TEXTS[f.id] ?? 'નારણપુરા વિસ્તાર અમદાવાદ';
  }
}

/** A filled form of one skill, checked by the server's own check, as /api/submit keeps it. `variant` changes every value. */
function filled(skillId: string, n: number, variant = 0): CleanSubmission {
  const sk = getSkill(skillId)!;
  const lang = (['gu', 'hi', 'en'] as Lang[])[(n + variant) % 3];
  const answers = Object.fromEntries(sk.fields.map((f, k) => [f.id, { value: valueFor(f, n + k + variant), confirmed: true }]));
  const papers = sk.documents.map((d, k) => {
    const alts = altsOf(d);
    if (alts.length && (k + variant) % 2 === 0) return { id: d.id, status: 'alt', alt: alts[(n + variant) % alts.length] };
    return { id: d.id, status: (['have', 'missing', 'have'] as const)[(k + variant) % 3] };
  });
  const id = `sealed-${String(n).padStart(2, '0')}-${'x'.repeat(24)}`;
  const r = checkSubmission({ id, skillId, lang, answers, papers });
  if (!r.ok) throw new Error(`${skillId}: the server refused the test form (${r.error})`);
  return r.value;
}

/** Everything about the person in a form: what must never be seen outside the envelope. */
function secretsOf(f: CleanSubmission): string[] {
  const out = new Set<string>([f.skillId, f.submissionId]);
  for (const a of Object.values(f.answers)) for (const v of [a.value, a.latin, a.local]) if (v) out.add(v);
  for (const p of f.papers) {
    out.add(p.id);
    if (p.alt) out.add(p.alt);
    for (const l of ['gu', 'hi', 'en'] as Lang[]) {
      out.add(paperLabel(l, p.id));
      if (p.alt) out.add(paperLabel(l, p.alt));
    }
  }
  // Two or three letters could turn up by chance inside base64 text; every value here is longer.
  return [...out].filter((s) => s.length >= 4);
}

const READY = SKILLS.filter((s) => s.status === 'ready').map((s) => s.id);

/* ------------------------------------------------------- a PostgREST stand-in ------------------------------------------------------- */

interface DbRow {
  id: string;
  submit_key: string;
  token: string;
  sealed: string | null;
  content_mac: string | null;
  skill_id: string | null;
  lang: string | null;
  answers: unknown;
  papers: unknown;
  status: string;
  created_at: string;
  updated_at: string;
  seen_at: string | null;
  done_at: string | null;
  handled_by: string | null;
  expires_at: string;
  resubmitted: boolean;
}
const HIDE = ['submit_key', 'sealed', 'content_mac', 'skill_id', 'lang', 'answers', 'papers'];

/**
 * Enough of Supabase's REST API for the store: counter_submit_sealed (as the migration writes it, with the database's
 * checks), and select, update and delete with eq/neq/gt/gte/lt/lte filters, order and limit. Records every request.
 */
function postgrest(clock: () => Date) {
  const table = new Map<string, DbRow>();
  const requests: { method: string; url: string; body: string }[] = [];
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const check = (r: DbRow) => {
    const plainEmpty = r.skill_id === null && r.lang === null && JSON.stringify(r.answers) === '{}' && JSON.stringify(r.papers) === '[]';
    if (r.sealed !== null && (!ENVELOPE_RE.test(r.sealed) || !plainEmpty)) throw new Error('check violation: counter_submissions_sealed_only_check');
    if ((r.sealed === null) !== (r.content_mac === null)) throw new Error('check violation: counter_submissions_sealed_pair_check');
  };
  const pick = (r: DbRow, cols: string[]) => Object.fromEntries(cols.map((c) => [c, (r as unknown as Record<string, unknown>)[c]]));
  const matches = (u: URL) => (r: DbRow) =>
    [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit'].includes(k)).every(([col, cond]) => {
      const dot = cond.indexOf('.');
      const op = cond.slice(0, dot);
      const want = cond.slice(dot + 1);
      const have = (r as unknown as Record<string, unknown>)[col];
      const cmp = col.endsWith('_at') ? Date.parse(String(have)) - Date.parse(want) : String(have) === want ? 0 : String(have) < want ? -1 : 1;
      return { eq: cmp === 0, neq: cmp !== 0, gt: cmp > 0, gte: cmp >= 0, lt: cmp < 0, lte: cmp <= 0 }[op] ?? false;
    });
  let seq = 0;
  const fetch: FetchLike = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : '';
    requests.push({ method, url, body });
    const u = new URL(url);
    const now = clock().toISOString();
    if (u.pathname === '/rest/v1/rpc/counter_submit_sealed') {
      const p = JSON.parse(body) as { p_submit_key: string; p_sealed: string; p_content_mac: string; p_previous_mac: string | null; p_ttl_seconds: number };
      const expires = new Date(Date.parse(now) + p.p_ttl_seconds * 1000).toISOString();
      for (const [id, r] of table) if (r.submit_key === p.p_submit_key && Date.parse(r.expires_at) <= Date.parse(now)) table.delete(id);
      const cur = [...table.values()].find((r) => r.submit_key === p.p_submit_key);
      const out = (outcome: string, r: DbRow) => reply(200, { outcome, row: Object.fromEntries(Object.entries(r).filter(([k]) => !HIDE.includes(k))) });
      if (cur && cur.content_mac !== null && [p.p_content_mac, p.p_previous_mac].includes(cur.content_mac)) return out('same', cur);
      if (cur) {
        const next = { ...cur, sealed: p.p_sealed, content_mac: p.p_content_mac, skill_id: null, lang: null, answers: {}, papers: [], status: 'new', updated_at: now, seen_at: null, done_at: null, handled_by: null, expires_at: expires, resubmitted: true };
        check(next);
        table.set(cur.id, next);
        return out('updated', next);
      }
      const taken = new Set([...table.values()].map((r) => r.token));
      const token = String(1000 + ((seq * 7919) % 9000));
      seq++;
      if (taken.has(token)) throw new Error('test stand-in: token clash');
      const r: DbRow = {
        id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`, submit_key: p.p_submit_key, token, sealed: p.p_sealed, content_mac: p.p_content_mac,
        skill_id: null, lang: null, answers: {}, papers: [], status: 'new', created_at: now, updated_at: now, seen_at: null, done_at: null, handled_by: null,
        expires_at: expires, resubmitted: false,
      };
      check(r);
      table.set(r.id, r);
      return out('created', r);
    }
    if (u.pathname !== '/rest/v1/counter_submissions') return reply(404, { code: 'PGRST205' });
    const hit = [...table.values()].filter(matches(u));
    const cols = (u.searchParams.get('select') ?? '').split(',').filter(Boolean);
    if (method === 'GET') {
      const desc = u.searchParams.get('order') === 'created_at.desc';
      if (desc) hit.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      return reply(200, hit.slice(0, Number(u.searchParams.get('limit') ?? 1e9)).map((r) => pick(r, cols)));
    }
    if (method === 'PATCH') {
      const patch = JSON.parse(body) as Partial<DbRow>;
      const done = hit.map((r) => {
        const next = { ...r, ...patch };
        check(next);
        table.set(r.id, next);
        return next;
      });
      return reply(200, done.map((r) => pick(r, cols)));
    }
    if (method === 'DELETE') {
      for (const r of hit) table.delete(r.id);
      return reply(204, null, { 'content-range': `*/${hit.length}` });
    }
    return reply(405, {});
  };
  return { fetch, table, requests };
}

/* ------------------------------------------------------------- the flow ------------------------------------------------------------- */

const contentOf = (f: CleanSubmission) => ({ skillId: f.skillId, lang: f.lang, answers: f.answers, papers: f.papers });

/**
 * Sends, resends, changes, lists, opens and closes one form; checks what the desk reads back at each step. `tick` moves the
 * database's clock (the save function dates rows by it) to the moment of each call.
 */
async function flow(store: SubmissionStore, f1: CleanSubmission, f2: CleanSubmission, t0: number, tick: (d: Date) => void = () => {}) {
  const when = (ms: number) => (tick(at(t0 + ms)), at(t0 + ms));
  const first = await store.submit(f1, when(0));
  expect(first.created).toBe(true);
  expect(first.submission).not.toHaveProperty('answers');
  const again = await store.submit(f1, when(1000));
  expect(again).toMatchObject({ created: false, updated: false, submission: { token: first.submission.token, resubmitted: false } });
  const changed = await store.submit(f2, when(2000));
  expect(changed).toMatchObject({ created: false, updated: true, submission: { id: first.submission.id, token: first.submission.token, resubmitted: true } });
  const listed = (await store.list({}, when(3000))).find((s) => s.id === first.submission.id)!;
  expect(listed).toMatchObject({ ...contentOf(f2), unreadable: false, status: 'new' });
  const opened = (await store.byToken(first.submission.token, when(3000)))!;
  expect(opened).toMatchObject({ ...contentOf(f2), unreadable: false });
  const seen = (await store.markSeen(opened.id, 'desk1', when(4000)))!;
  expect(seen).toMatchObject({ status: 'seen', handledBy: 'desk1', ...contentOf(f2) });
  const done = await store.markDone(opened.id, 'desk1', seen.updatedAt, when(5000));
  expect(done).toMatchObject({ status: 'done', submission: { status: 'done', ...contentOf(f2) } });
  return first.submission.token;
}

const leaks = (haystack: string, secrets: string[]) => secrets.filter((s) => haystack.includes(s) || haystack.includes(JSON.stringify(s).slice(1, -1)) || haystack.includes(encodeURIComponent(s)));

describe('no plaintext leaves the server: every ready form, in every script', () => {
  it('there are 12 ready forms, and each test form passes the server\'s own check with every field filled', () => {
    expect(READY).toHaveLength(12);
    for (const [n, id] of READY.entries()) {
      const f = filled(id, n);
      expect(Object.keys(f.answers)).toHaveLength(getSkill(id)!.fields.length);
      expect(f.papers.length).toBeGreaterThan(0);
      expect(filled(id, n, 1)).not.toEqual(f);
    }
    // Names in all three scripts, registration numbers, dates and papers brought instead are all in the set.
    const all = JSON.stringify(READY.map((id, n) => [filled(id, n), filled(id, n, 1)]));
    for (const s of ['પૂજા', 'रुद्र', 'Meera', 'B/2019/04821', '2019-08-15', '"alt"']) expect(all).toContain(s);
  });

  it('Supabase: no request and no stored row holds a value, a name, a paper or the form\'s id; the desk reads every value back', async () => {
    let clock = NOW;
    const db = postgrest(() => clock);
    const store = supabaseStore({ supabaseUrl: 'https://demo-project.supabase.co', supabaseServiceKey: 'dummy-service-key', submissionTtlHours: 24, formDataKey: DATA_KEY_B64, formDataKeyPrevious: '' }, db.fetch);
    const secrets: string[] = [];
    for (const [n, id] of READY.entries()) {
      const f1 = filled(id, n);
      const f2 = filled(id, n, 1);
      secrets.push(...secretsOf(f1), ...secretsOf(f2));
      await flow(store, f1, f2, n * 10_000, (d) => (clock = d));
    }
    expect(db.table.size).toBe(12);
    const kept = JSON.stringify([...db.table.values()]);
    expect(leaks(kept, secrets)).toEqual([]);
    // The language is not sent either: no request names it, and every kept row's plain columns are empty.
    for (const r of db.requests) expect(r.body).not.toMatch(/"p_(?:lang|skill_id|answers|papers)"|"(?:lang|skill_id|answers|papers)":/);
    for (const r of db.table.values()) {
      expect(r).toMatchObject({ skill_id: null, lang: null, answers: {}, papers: [] });
      expect(r.sealed).toMatch(ENVELOPE_RE);
      expect(r.content_mac).toMatch(/^[0-9a-f]{64}$/);
    }
    // Each envelope opens only for its own row: bound to the submit key.
    const rowsList = [...db.table.values()];
    expect(() => unseal(RING, rowsList[1].submit_key, rowsList[0].sealed)).toThrow();
    expect(JSON.parse(unseal(RING, rowsList[0].submit_key, rowsList[0].sealed))).toHaveProperty('answers');
    // A done form goes an hour later: the purge deletes every row. Then every request of the whole run is checked.
    clock = at(2 * 3_600_000);
    expect(await store.list({}, clock)).toEqual([]);
    expect(db.table.size).toBe(0);
    expect(db.requests.length).toBeGreaterThan(12 * 7);
    expect(leaks(JSON.stringify(db.requests), secrets)).toEqual([]);
  });

  it('memory store: every kept row holds only the envelope and its MAC; the desk reads every value back; expiry deletes all', async () => {
    const rows = new Map();
    const store = memoryStore({ submissionTtlHours: 24, formDataKey: DATA_KEY_B64, formDataKeyPrevious: '' }, rows);
    const secrets: string[] = [];
    for (const [n, id] of READY.entries()) {
      const f1 = filled(id, n);
      const f2 = filled(id, n, 1);
      secrets.push(...secretsOf(f1), ...secretsOf(f2));
      await flow(store, f1, f2, n * 10_000);
    }
    expect(rows.size).toBe(12);
    const kept = JSON.stringify([...rows.values()]);
    expect(leaks(kept, secrets)).toEqual([]);
    const keys = ['contentMac', 'createdAt', 'doneAt', 'expiresAt', 'handledBy', 'id', 'resubmitted', 'sealed', 'seenAt', 'status', 'submitKey', 'token', 'updatedAt'];
    for (const r of rows.values()) expect(Object.keys(r).sort()).toEqual(keys);
    expect(await store.list({}, at(25 * 3_600_000))).toEqual([]);
    expect(rows.size).toBe(0);
  });

  it('the same form sent again is "the same" by its MAC alone, even though every envelope differs', async () => {
    const db = postgrest(() => NOW);
    const store = supabaseStore({ supabaseUrl: 'https://demo-project.supabase.co', supabaseServiceKey: 'dummy-service-key', submissionTtlHours: 24, formDataKey: DATA_KEY_B64, formDataKeyPrevious: '' }, db.fetch);
    const f = filled('marriage-registration', 3);
    for (let i = 0; i < 5; i++) await store.submit(f, NOW);
    const bodies = db.requests.map((r) => JSON.parse(r.body) as { p_sealed: string; p_content_mac: string });
    expect(new Set(bodies.map((b) => b.p_sealed)).size).toBe(5);
    expect(new Set(bodies.map((b) => b.p_content_mac)).size).toBe(1);
    expect(db.table.size).toBe(1);
    expect([...db.table.values()][0]).toMatchObject({ resubmitted: false, submit_key: submitKey(f.submissionId) });
  });
});

describe('papers kept sealed include what was brought instead', () => {
  it('a paper brought instead and a missing one come back exactly as sent', async () => {
    const store = memoryStore({ submissionTtlHours: 24, formDataKey: DATA_KEY_B64, formDataKeyPrevious: '' });
    const f = filled('income-certificate', 0);
    const expected: PaperRecord[] = f.papers;
    expect(expected.some((p) => p.status === 'alt')).toBe(true);
    const { submission } = await store.submit(f, NOW);
    expect((await store.byId(submission.id, NOW))?.papers).toEqual(expected);
  });
});
