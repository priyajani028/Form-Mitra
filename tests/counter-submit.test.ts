import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import type { Session } from '../lib/types';
import { expectsYesNo, newSession, promptFor, skillOf, step } from '../lib/engine';
import { localInterpret } from '../lib/intents';
import { mergeReply, prepareTurn } from '../lib/turn';
import { getSkill } from '../lib/skills';
import type { Lang } from '../lib/types';
import { t } from '../lib/i18n';
import { kindLabel } from '../lib/papers';
import { SESSION_KEY, wipeStored } from '../lib/tabStorage';
import {
  buildPayload, checkSubmission, loadSubmitState, newSubmissionId, paperCounts, paperLabel, papersForRecord, payloadSig,
  saveSubmitState, editOpen, EDIT_WINDOW_SECS, sendForm, sendSession, spacedToken, spokenToken, SUBMIT_KEY, TOKEN_RE,
  type SubmitPayload,
} from '../lib/submit';
import { TOKEN_RETURN_MS } from '../lib/thresholds';
import { middleware } from '../middleware';
import { resetRateLimits, SUBMIT_ALL_PER_HOUR, SUBMIT_ALL_PER_MIN, SUBMIT_PER_HOUR, SUBMIT_PER_MIN } from '../lib/rateLimit';
import { getStore } from '../lib/adapters/store';
import { readEnv } from '../lib/env';

/** The applicant's side of the counter: the payload, the server's check, the token and POST /api/submit. Dummy data only. */

const { POST: submit } = await import('../app/api/submit/route');

/** A confirmed income certificate form, as the review leaves it. */
const done = (over: Partial<Session> = {}): Session => ({
  ...newSession('gu'),
  step: 'PRINT',
  skillId: 'income-certificate',
  docs: { aadhaar: true, address_proof: false },
  answers: {
    applicant_name: { value: 'Ramesh Patel', latin: 'Ramesh Patel', local: 'રમેશ પટેલ', confirmed: true },
    annual_income: { value: '120000', confirmed: true },
    purpose: { value: 'scholarship', confirmed: true },
  },
  ...over,
});
const ID = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
/** Every field of the birth certificate copy, confirmed. */
const COPY_ANSWERS = {
  copy_name: { value: 'Aarav Shah', confirmed: true }, copy_dob: { value: '2019-08-15', confirmed: true },
  copy_parent: { value: 'Mehul Shah', confirmed: true }, copy_place: { value: 'Ahmedabad', confirmed: true },
};
const payload = (over: Partial<SubmitPayload> = {}): SubmitPayload => ({ ...buildPayload(done(), ID)!, ...over });

describe('papers for the counter', () => {
  it('maps what the person said to have, missing or not asked, in the form\'s order, with optional papers marked', () => {
    expect(papersForRecord(done())).toEqual([
      { id: 'aadhaar', status: 'have' },
      { id: 'address_proof', status: 'missing' },
      { id: 'income_proof', status: 'unknown' },
    ]);
    const copy = papersForRecord({ ...done(), skillId: 'birth-certificate-copy', docs: { aadhaar: true, old_copy: false } });
    expect(copy).toEqual([{ id: 'aadhaar', status: 'have' }, { id: 'old_copy', status: 'missing', optional: true }]);
    // An optional paper is never counted as missing.
    expect(paperCounts(copy)).toEqual({ missing: 0, alt: 0, total: 2 });
    expect(paperCounts([{ id: 'a', status: 'missing' }, { id: 'b', status: 'alt', alt: 'x' }])).toEqual({ missing: 1, alt: 1, total: 2 });
    expect(papersForRecord({ ...done(), skillId: 'no-such-form' })).toEqual([]);
    expect(paperLabel('en', 'aadhaar')).toBe(t('en', 'doc.aadhaar'));
    // A paper kind uses its own label; an id the app does not know is made readable.
    expect(paperLabel('gu', 'electricity_bill')).toBe(kindLabel('gu', 'electricity_bill'));
    expect(paperLabel('gu', 'some_new_paper')).toBe('some new paper');
  });

  it('carries the paper brought instead, as the papers step heard it', () => {
    const s = { ...done(), docs: { aadhaar: true, address_proof: true }, alts: { address_proof: 'ration_card' } };
    const rec = papersForRecord(s);
    expect(rec.find((p) => p.id === 'address_proof')).toEqual({ id: 'address_proof', status: 'alt', alt: 'ration_card' });
  });
});

describe('the payload the browser sends', () => {
  it('holds only confirmed, non-skipped answers, both spellings of a name, the papers and a random id', () => {
    const s = done();
    s.answers.purpose = { value: 'half heard', confirmed: false };
    s.answers.annual_income = { value: '', confirmed: true, skipped: true };
    const p = buildPayload(s, ID)!;
    expect(p).toEqual({
      id: ID,
      skillId: 'income-certificate',
      lang: 'gu',
      answers: { applicant_name: { value: 'Ramesh Patel', latin: 'Ramesh Patel', local: 'રમેશ પટેલ', confirmed: true } },
      papers: papersForRecord(s),
    });
    expect(buildPayload({ ...s, skillId: null }, ID)).toBeNull();
    expect(newSubmissionId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newSubmissionId()).not.toBe(newSubmissionId());
  });
  it('signs the answers, not the id, so a reload with the same answers is not sent twice', () => {
    expect(payloadSig(payload())).toBe(payloadSig(payload({ id: 'another-id-another-id-12' })));
    expect(payloadSig(payload())).not.toBe(payloadSig(payload({ lang: 'en' })));
  });
  it('keeps the id and token in sessionStorage, ignores anything malformed, and is removed by every wipe', () => {
    const m = new Map<string, string>();
    const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    expect(loadSubmitState(st)).toBeNull();
    saveSubmitState(st, { id: ID, token: '4821', sig: 'abc' });
    expect(loadSubmitState(st)).toEqual({ id: ID, token: '4821', sig: 'abc' });
    m.set(SUBMIT_KEY, JSON.stringify({ id: ID, token: '0123' }));
    expect(loadSubmitState(st)).toEqual({ id: ID });
    m.set(SUBMIT_KEY, JSON.stringify({ id: 'short' }));
    expect(loadSubmitState(st)).toBeNull();
    m.set(SUBMIT_KEY, '{oops');
    expect(loadSubmitState(st)).toBeNull();
    m.set(SUBMIT_KEY, '{}');
    m.set(SESSION_KEY, '{}');
    wipeStored(st);
    expect(m.has(SUBMIT_KEY)).toBe(false);
    expect(m.has(SESSION_KEY)).toBe(false);
  });
});

describe('the token', () => {
  it('is four digits that never start with 0, shown spaced and said digit by digit in each language', () => {
    expect(TOKEN_RE.test('4821')).toBe(true);
    for (const bad of ['0821', '482', '48210', 'abcd', ' 4821']) expect(TOKEN_RE.test(bad)).toBe(false);
    expect(spacedToken('4821')).toBe('4 8 2 1');
    expect(spokenToken('en', '4821')).toBe('four, eight, two, one');
    expect(spokenToken('gu', '4821')).toBe('ચાર, આઠ, બે, એક');
    expect(spokenToken('hi', '1090')).toBe('एक, शून्य, नौ, शून्य');
  });
});

describe('the server check', () => {
  const ok = (raw: unknown) => {
    const r = checkSubmission(raw);
    if (!r.ok) throw new Error(`refused: ${r.error}`);
    return r.value;
  };
  const why = (raw: unknown) => {
    const r = checkSubmission(raw);
    return r.ok ? 'accepted' : r.error;
  };
  const withAnswer = (id: string, a: unknown) => ({ ...payload(), answers: { ...payload().answers, [id]: a } });

  it('accepts a confirmed form and keeps only what the counter needs', () => {
    const v = ok({ ...payload(), extra: 'ignored', answers: { ...payload().answers, purpose: { value: 'scholarship', confirmed: true, note: 'dropped' } } });
    expect(v).toEqual({
      submissionId: ID,
      skillId: 'income-certificate',
      lang: 'gu',
      answers: { applicant_name: { value: 'Ramesh Patel', latin: 'Ramesh Patel', local: 'રમેશ પટેલ' }, annual_income: { value: '120000' }, purpose: { value: 'scholarship' } },
      papers: [{ id: 'aadhaar', status: 'have' }, { id: 'address_proof', status: 'missing' }, { id: 'income_proof', status: 'unknown' }],
    });
    // Papers the browser left out are "not asked"; an optional paper stays marked.
    expect(ok({ ...payload(), papers: [] }).papers.map((p) => p.status)).toEqual(['unknown', 'unknown', 'unknown']);
    const copy = ok({ id: ID, skillId: 'birth-certificate-copy', lang: 'en', answers: COPY_ANSWERS, papers: [{ id: 'aadhaar', status: 'alt', alt: 'voter_id' }, { id: 'old_copy', status: 'missing' }] });
    expect(copy.papers).toEqual([{ id: 'aadhaar', status: 'alt', alt: 'voter_id' }, { id: 'old_copy', status: 'missing', optional: true }]);
    // A paper with nothing listed instead cannot be brought "instead".
    expect(why({ id: ID, skillId: 'birth-certificate-copy', lang: 'en', answers: COPY_ANSWERS, papers: [{ id: 'old_copy', status: 'alt', alt: 'school_leaving_certificate' }] })).toBe('bad_paper');
  });

  it('refuses the wrong shape, id, form or language', () => {
    expect(why(null)).toBe('bad_json');
    expect(why([payload()])).toBe('bad_json');
    expect(why({ ...payload(), id: 'short' })).toBe('bad_id');
    expect(why({ ...payload(), id: `${'a'.repeat(30)}/../x` })).toBe('bad_id');
    expect(why({ ...payload(), skillId: 'no-such-form' })).toBe('unknown_skill');
    expect(why({ ...payload(), skillId: 42 })).toBe('unknown_skill');
    expect(why({ ...payload(), lang: 'fr' })).toBe('bad_lang');
    expect(why({ ...payload(), answers: [] })).toBe('bad_answers');
  });

  it('refuses a field of another form, an unconfirmed answer and a value the engine would not have accepted', () => {
    expect(why(withAnswer('reg_no', { value: 'B/2019/04821', confirmed: true }))).toBe('unknown_field');
    expect(why(withAnswer('__proto__', { value: 'x', confirmed: true }))).toBe('unknown_field');
    expect(why(JSON.parse(`{"id":"${ID}","skillId":"income-certificate","lang":"gu","answers":{"__proto__":{"value":"x","confirmed":true}},"papers":[]}`))).toBe('unknown_field');
    expect(why(withAnswer('purpose', { value: 'scholarship' }))).toBe('unconfirmed');
    expect(why(withAnswer('purpose', { value: 'scholarship', confirmed: 'yes' }))).toBe('unconfirmed');
    expect(why(withAnswer('purpose', 'scholarship'))).toBe('bad_answers');
    expect(why(withAnswer('annual_income', { value: 'a lot', confirmed: true }))).toBe('bad_value');
    // Not the form the engine keeps (it keeps plain digits).
    expect(why(withAnswer('annual_income', { value: '1,20,000', confirmed: true }))).toBe('bad_value');
    expect(why(withAnswer('purpose', { value: '', confirmed: true }))).toBe('bad_value');
    expect(why(withAnswer('purpose', { value: 'x'.repeat(121), confirmed: true }))).toBe('bad_value');
    expect(why(withAnswer('purpose', { value: 'line\u0000break', confirmed: true }))).toBe('bad_value');
    expect(why(withAnswer('purpose', { value: 'line break', confirmed: true }))).toBe('bad_value');
    expect(why(withAnswer('applicant_name', { value: 'Ramesh Patel', latin: 'R'.repeat(81), confirmed: true }))).toBe('bad_value');
  });

  it('checks a registration number and a date with the engine\'s parsers and the form\'s pattern', () => {
    const base = { id: ID, skillId: 'birth-cert-name-correction', lang: 'en', papers: [] };
    const full = { reg_no: { value: 'B/2019/04821', confirmed: true }, correct_name: { value: 'Aarav Shah', confirmed: true }, dob: { value: '2019-08-15', confirmed: true } };
    expect(why({ ...base, answers: full })).toBe('accepted');
    expect(why({ ...base, answers: { ...full, reg_no: { value: 'B/2019/4821', confirmed: true } } })).toBe('bad_value');
    expect(why({ ...base, answers: { ...full, dob: { value: '15/08/2019', confirmed: true } } })).toBe('bad_value');
    expect(why({ ...base, answers: { ...full, dob: { value: '2019-02-30', confirmed: true } } })).toBe('bad_value');
  });

  it('refuses an empty or part-filled form: every field the counter keeps must be there and confirmed', () => {
    expect(why({ ...payload(), answers: {} })).toBe('missing_field');
    const { purpose: _p, ...noPurpose } = payload().answers;
    void _p;
    expect(why({ ...payload(), answers: noPurpose })).toBe('missing_field');
    expect(why(withAnswer('purpose', { value: 'scholarship', confirmed: false }))).toBe('unconfirmed');
    expect(why({ id: ID, skillId: 'birth-cert-name-correction', lang: 'en', papers: [], answers: { reg_no: { value: 'B/2019/04821', confirmed: true } } })).toBe('missing_field');
  });

  it('a name and both its spellings must read as a name: no digits, symbols or markup', () => {
    const name = (a: Record<string, unknown>) => why(withAnswer('applicant_name', { value: 'Ramesh Patel', confirmed: true, ...a }));
    expect(name({})).toBe('accepted');
    expect(name({ latin: 'Ramesh Patel', local: 'રમેશ પટેલ' })).toBe('accepted');
    expect(name({ latin: "D'Souza Ramesh-Kumar", local: 'રમેશ' })).toBe('accepted');
    expect(name({ latin: '<b>Ramesh</b>', local: 'રમેશ' })).toBe('bad_value');
    expect(name({ latin: 'Ramesh', local: 'રમેશ #1' })).toBe('bad_value');
    expect(name({ latin: 'R', local: 'રમેશ' })).toBe('bad_value');
    expect(name({ latin: 'one two three four five six', local: 'રમેશ' })).toBe('bad_value');
    expect(name({ value: 'Ramesh = Patel' })).toBe('bad_value');
  });

  it('never keeps an Aadhaar- or mobile-shaped number, in any field or name spelling', () => {
    expect(why(withAnswer('purpose', { value: 'my aadhaar 2345 6789 0123', confirmed: true }))).toBe('private_number');
    expect(why(withAnswer('purpose', { value: 'call 98765 43210', confirmed: true }))).toBe('private_number');
    expect(why(withAnswer('applicant_name', { value: 'Ramesh Patel', latin: 'Ramesh 9876543210', local: 'રમેશ', confirmed: true }))).toBe('private_number');
  });

  it('refuses papers that are not this form\'s, repeated, with an unknown status, or "bring instead" without what', () => {
    expect(why({ ...payload(), papers: 'all' })).toBe('bad_papers');
    expect(why({ ...payload(), papers: [...payload().papers, { id: 'aadhaar', status: 'have' }] })).toBe('bad_papers');
    expect(why({ ...payload(), papers: [{ id: 'sale_deed', status: 'have' }] })).toBe('unknown_paper');
    expect(why({ ...payload(), papers: [{ id: 'aadhaar', status: 'have' }, { id: 'aadhaar', status: 'missing' }] })).toBe('bad_paper');
    expect(why({ ...payload(), papers: [{ id: 'aadhaar', status: 'maybe' }] })).toBe('bad_paper');
    expect(why({ ...payload(), papers: [{ id: 'aadhaar', status: 'alt' }] })).toBe('bad_paper');
    expect(why({ ...payload(), papers: [{ id: 'aadhaar', status: 'have', alt: 'x' }] })).toBe('bad_paper');
    expect(why({ ...payload(), papers: [{ status: 'have' }] })).toBe('bad_paper');
  });

  it('"bring instead" names a paper id only, and never a private number', () => {
    const alt = (v: unknown) => why({ ...payload(), papers: [{ id: 'address_proof', status: 'alt', alt: v }] });
    expect(alt('ration_card')).toBe('accepted');
    // Only a paper the form lists for this one: a known paper of another kind, or a made-up id, is refused.
    expect(alt('water_bill')).toBe('accepted');
    expect(alt('voter_id')).toBe('bad_paper');
    expect(alt('electricity_bill_2024')).toBe('bad_paper');
    for (const bad of ['Ration Card', 'ration card', 'doc.ration_card', 'x'.repeat(41), '', 42, '<script>', 'रेशन_कार्ड']) expect(alt(bad)).toBe('bad_paper');
    expect(alt('aadhaar_234567890123')).toBe('private_number');
    expect(alt('mobile_9876543210')).toBe('private_number');
  });
});

describe('sending from the browser', () => {
  const reply = (status: number, body?: unknown) => async () => new Response(body === undefined ? null : JSON.stringify(body), { status });
  it('gives the token, or names the failure honestly', async () => {
    expect(await sendForm(payload(), { fetch: reply(201, { token: '4821', updated: false }) })).toEqual({ ok: true, token: '4821', updated: false });
    expect(await sendForm(payload(), { fetch: reply(200, { token: '4821', updated: true }) })).toEqual({ ok: true, token: '4821', updated: true });
    expect(await sendForm(payload(), { fetch: reply(429) })).toEqual({ ok: false, reason: 'busy' });
    expect(await sendForm(payload(), { fetch: reply(429, { error: 'rate_limited' }) })).toEqual({ ok: false, reason: 'busy' });
    // The shared caps are full: the service is busy for everyone, which is said differently.
    expect(await sendForm(payload(), { fetch: reply(429, { error: 'busy' }) })).toEqual({ ok: false, reason: 'overloaded' });
    expect(await sendForm(payload(), { fetch: reply(400, { error: 'bad_value' }) })).toEqual({ ok: false, reason: 'invalid' });
    expect(await sendForm(payload(), { fetch: reply(413) })).toEqual({ ok: false, reason: 'invalid' });
    // The server says it saved nothing (no key, no table, no free token): a fault on our side.
    for (const code of ['key', 'schema', 'full']) {
      expect(await sendForm(payload(), { fetch: reply(503, { error: 'store_unavailable', code }) })).toEqual({ ok: false, reason: 'server' });
    }
    // No clear answer: it may have been saved (the database timed out after writing, a gateway gave up, a reply was garbled).
    for (const res of [reply(503, { error: 'store_unavailable', code: 'unavailable' }), reply(503, { error: 'store_unavailable', code: 'bad_reply' }), reply(503), reply(502), reply(504), reply(500), reply(200, { token: '012' }), reply(201)]) {
      expect(await sendForm(payload(), { fetch: res })).toEqual({ ok: false, reason: 'unsure' });
    }
    const down = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await sendForm(payload(), { fetch: down, online: () => false })).toEqual({ ok: false, reason: 'offline' });
    expect(await sendForm(payload(), { fetch: down, online: () => true })).toEqual({ ok: false, reason: 'unsure' });
  });
  it('gives up after the timeout, saying the form may not have been saved', async () => {
    const hang = (_u: string, init: RequestInit) =>
      new Promise<Response>((_, fail) => init.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))));
    expect(await sendForm(payload(), { fetch: hang, timeoutMs: 20 })).toEqual({ ok: false, reason: 'unsure' });
    for (const lang of ['gu', 'hi', 'en'] as const) {
      expect(t(lang, 'token.fail_unsure'), lang).not.toBe('token.fail_unsure');
      expect(t(lang, 'token.fail_offline'), lang).not.toBe('token.fail_offline');
    }
    expect(t('en', 'token.fail_unsure')).toMatch(/may not have been saved.*safe.*not make a second copy/);
    expect(t('en', 'token.fail_offline')).toMatch(/may not have been sent/);
  });
  it('posts JSON to /api/submit', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    await sendForm(payload(), { fetch: async (url, init) => (seen.push({ url, init }), new Response(JSON.stringify({ token: '4821' }), { status: 201 })) });
    expect(seen[0].url).toBe('/api/submit');
    expect(seen[0].init.method).toBe('POST');
    expect(JSON.parse(String(seen[0].init.body))).toEqual(payload());
  });
});


describe('the token screen: send, fail, try again, edit, send again', () => {
  const memoryStorage = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  /** The real POST /api/submit, as the browser's fetch. */
  const route = (u: string, init: RequestInit) =>
    submit(new Request(`http://app.test${u}`, { ...init, headers: { ...(init.headers as Record<string, string>), 'x-forwarded-for': ip } }));
  const noWait = async () => {};
  type Row = { id: string; token: string; resubmitted: boolean };
  const kept = () => [...(rows()?.values() ?? [])] as Row[];
  const online = () => true;

  it('keeps one record and one token through a failure, a lost answer, a retry, a reload and an edit', async () => {
    const storage = memoryStorage();
    let s = done();
    let calls = 0;
    // 1. Nothing comes back, for the quiet retry either: "may not have been saved". The id is kept for the next try.
    const down = async () => {
      calls++;
      throw new TypeError('Failed to fetch');
    };
    expect(await sendSession(s, { storage, fetch: down, online, wait: noWait })).toEqual({ ok: false, reason: 'unsure' });
    expect(calls).toBe(2);
    const id = loadSubmitState(storage)!.id;
    expect(kept()).toHaveLength(0);
    // 2. Saved, but the answer is lost on the way back (both tries): still "may not have been saved", and still one record.
    const lost = async (u: string, init: RequestInit) => {
      await route(u, init);
      throw new TypeError('network changed');
    };
    expect(await sendSession(s, { storage, fetch: lost, online, wait: noWait })).toEqual({ ok: false, reason: 'unsure' });
    expect(kept()).toHaveLength(1);
    // 3. Try again: the same record and its token, never a second copy.
    const r = await sendSession(s, { storage, fetch: route, online, wait: noWait });
    expect(r).toMatchObject({ ok: true, cached: false });
    const token = (r as { token: string }).token;
    expect(kept()).toHaveLength(1);
    expect(kept()[0].token).toBe(token);
    expect(loadSubmitState(storage)).toMatchObject({ id, token });
    // 4. A reload: the same token, nothing sent.
    let sent = 0;
    const counted = async (u: string, init: RequestInit) => (sent++, route(u, init));
    expect(await sendSession(s, { storage, fetch: counted, online })).toEqual({ ok: true, token, updated: false, cached: true });
    expect(sent).toBe(0);
    // 5. Go back to edit, change the purpose, send again: one try fails, the quiet retry saves it, with the same token.
    s = { ...s, answers: { ...s.answers, purpose: { value: 'bank loan', confirmed: true } } };
    let first = true;
    const flaky = async (u: string, init: RequestInit) => (sent++, first ? ((first = false), new Response(null, { status: 502 })) : route(u, init));
    expect(await sendSession(s, { storage, fetch: flaky, online, wait: noWait })).toEqual({ ok: true, token, updated: true, cached: false });
    expect(sent).toBe(2);
    expect(kept()).toHaveLength(1);
    expect(kept()[0]).toMatchObject({ token, resubmitted: true });
    // Kept sealed: the new answer is in the envelope, read back only through the store.
    expect(JSON.stringify(kept())).not.toContain('bank loan');
    expect((await getStore(readEnv()).byId(kept()[0].id))?.answers.purpose.value).toBe('bank loan');
  });

  it('offline: no quiet retry (the screen tries again when the connection is back); a refused form is not retried', async () => {
    let calls = 0;
    const down = async () => (calls++, Promise.reject(new TypeError('Failed to fetch')));
    expect(await sendSession(done(), { storage: memoryStorage(), fetch: down, online: () => false, wait: noWait })).toEqual({ ok: false, reason: 'offline' });
    expect(calls).toBe(1);
    const refused = async () => (calls++, new Response(JSON.stringify({ error: 'bad_value' }), { status: 400 }));
    calls = 0;
    expect(await sendSession(done(), { storage: memoryStorage(), fetch: refused, online, wait: noWait })).toEqual({ ok: false, reason: 'invalid' });
    expect(calls).toBe(1);
  });

  it('stops, saying nothing, once the screen has moved on', async () => {
    let calls = 0;
    let alive = true;
    const down = async () => (calls++, Promise.reject(new TypeError('Failed to fetch')));
    const leave = async () => void (alive = false);
    expect(await sendSession(done(), { storage: memoryStorage(), fetch: down, online, wait: leave, alive: () => alive })).toBeNull();
    expect(calls).toBe(1);
    expect(await sendSession({ ...done(), skillId: null }, { storage: memoryStorage(), fetch: down, online })).toBeNull();
  });

  it('offers "Go back to edit" only in the first minute of the token screen', () => {
    const total = Math.round(TOKEN_RETURN_MS / 1000);
    expect(EDIT_WINDOW_SECS).toBe(60);
    expect(editOpen(total, total)).toBe(true);
    expect(editOpen(total - 59, total)).toBe(true);
    expect(editOpen(total - 60, total)).toBe(false);
    expect(editOpen(5, total)).toBe(false);
    const page = readFileSync(new URL('../app/token/page.tsx', import.meta.url), 'utf8');
    // Both places the button appears are behind the same check.
    expect(page.match(/\{canEdit && <button type="button" className="btn tk-edit" onClick=\{edit\}>/g)).toHaveLength(2);
    expect(page.match(/onClick=\{edit\}/g)).toHaveLength(2);
  });
});

describe('saying "send" at the review', () => {
  const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
  const say = (s: Session, text: string) => step(s, localInterpret(text, ctxOf(s)));
  const run = (s: Session, ...lines: string[]) => lines.reduce((acc, l) => say(acc, l).session, s);
  const birth = getSkill('birth-cert-name-correction')!;
  const atReview = (lang: Lang) =>
    run(newSession(lang), 'birth certificate name change', 'yes', ...birth.gates.map((g) => (g.pass ? 'yes' : 'no')), 'yes', 'B 2019 04821', 'yes', 'Aarav Patel', 'yes', '15 August 2019', 'yes');

  it('sends the form to the counter for plain send, submit, done or print words in Gujarati, Hindi and English', () => {
    const lines: Record<Lang, string[]> = {
      en: ['send it', 'submit', 'done', 'send it to the counter', 'print it', 'everything is fine, send it', "I'm done"],
      hi: ['भेज दो', 'bhej do', 'जमा कर दो', 'काउंटर पर भेज दो', 'सबमिट करो', 'हो गया', 'प्रिंट करो'],
      gu: ['મોકલી દો', 'mokli do', 'કાઉન્ટર પર મોકલો', 'જમા કરો', 'થઈ ગયું', 'છાપો'],
    };
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
      const review = atReview(lang);
      expect(review.step).toBe('REVIEW');
      for (const line of lines[lang]) {
        const out = say(review, line);
        expect({ line, navigate: out.navigate }).toEqual({ line, navigate: 'submit' });
        expect(prepareTurn(review, line, { source: 'voice' }).local.intent).toBe('print');
      }
    }
  });

  it('a form with an answer missing goes to the print sheet for the employee, never to the counter', () => {
    const review = atReview('en');
    const skipped: Session = { ...review, answers: { ...review.answers, dob: { value: '', confirmed: false, skipped: true } } };
    const out = say(skipped, 'yes');
    expect(out.navigate).toBe('print');
    expect(say(review, 'yes').navigate).toBe('submit');
  });

  it('says nothing between the yes and the next screen: the review question carried the declaration', () => {
    const review = atReview('en');
    const skipped: Session = { ...review, answers: { ...review.answers, dob: { value: '', confirmed: false, skipped: true } } };
    for (const [s, to] of [[review, 'submit'], [skipped, 'print']] as const) {
      for (const line of ['yes', 'send it', 'print it']) {
        const out = say(s, line);
        expect({ line, to, navigate: out.navigate, said: out.say }).toEqual({ line, to, navigate: to, said: [] });
      }
    }
    // The question before the yes holds the declaration's meaning, in every language, and the card shows it in full.
    for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
      const asked = promptFor(atReview(lang)).map((x) => x.key);
      expect(asked.at(-1)).toBe('review.done');
    }
    expect(t('en', 'review.done')).toMatch(/correct and true, shall I send it to the counter\? An employee will verify it/);
    expect(t('en', 'review.missing')).toMatch(/correct and true, shall I get the form ready to print\?/);
    const card = readFileSync(new URL('../components/start/ReviewCard.tsx', import.meta.url), 'utf8');
    expect(card).toMatch(/<p className="review-decl">\{t\(lang, 'declaration'\)\}<\/p>/);
    // The page opens the next screen before any speech, and the token page shows the token before waiting for the voices.
    const loop = readFileSync(new URL('../components/start/useTurnLoop.ts', import.meta.url), 'utf8');
    expect(loop.indexOf('if (out.navigate) {')).toBeLessThan(loop.indexOf('const done = await speakAll(out.say'));
    const token = readFileSync(new URL('../app/token/page.tsx', import.meta.url), 'utf8');
    expect(token.indexOf('setPhase(r.ok ?')).toBeLessThan(token.indexOf('const h = await voices;'));
  });

  it('does not send on "not yet", a change, a complaint, a question or a call for the helper', () => {
    const review = atReview('en');
    for (const line of ["don't send it yet", 'wait, do not submit', 'abhi mat bhejo', 'change the date, then send', 'the name is wrong', 'when will you send it?', 'call the employee to send it']) {
      expect({ line, navigate: say(review, line).navigate }).toEqual({ line, navigate: undefined });
    }
    const gu = atReview('gu');
    expect(say(gu, 'હમણાં ના મોકલો, રોકો').navigate).toBeUndefined();
  });

  const NOT_A_SEND: Record<Lang, string[]> = {
    en: [
      'read it again before you send it', 'send me a copy', 'send a copy to my son', 'let me check first, then send', "I haven't finished checking",
      'my address is Jamalpur', 'done?', "ok, don't send it yet", 'yes, send me a copy', 'ok, let me check first', 'yes, but read it again first',
    ],
    hi: ['भेजने से पहले एक बार पढ़कर सुनाओ', 'pehle check karna hai phir bhejna', 'मुझे एक कॉपी भेज दो', 'हाँ, पहले देखना है', 'हो गया?'],
    gu: ['મોકલતા પહેલાં ફરી વાંચી સંભળાવો', 'મારો જમાઈ આવશે', 'થઈ ગયું?', 'મને નકલ મોકલો', 'હા, પહેલાં ચેક કરવું છે'],
  };

  it('does not send on a sequence, a read or check cue, a copy for someone, a question or a word that only contains a send word', () => {
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
      const review = atReview(lang);
      for (const line of NOT_A_SEND[lang]) {
        const out = say(review, line);
        expect({ line, navigate: out.navigate, step: out.session.step === 'PRINT' }).toEqual({ line, navigate: undefined, step: false });
        const p = prepareTurn(review, line, { source: 'voice' });
        expect({ line, local: ['print', 'yes'].includes(p.local.intent), fast: p.fast && p.local.intent === 'print' }).toEqual({ line, local: false, fast: false });
      }
    }
    // "Read it again" reads the form out again; "send me a copy" asks how to send, or what to change.
    const review = atReview('en');
    expect(say(review, 'read it again before you send it').say.map((x) => x.key)).toContain('review.intro');
    expect(say(review, 'send me a copy').say.map((x) => x.key)).toEqual(['review.confirm']);
  });

  it('sends on "nothing to change, send it" in every language, before its "no" is read as a no', () => {
    const lines: Record<Lang, string[]> = {
      en: ['no changes, send it', 'no, everything is correct, send it', 'nothing to change, submit'],
      hi: ['कुछ नहीं बदलना, भेज दो', 'kuch nahi badalna, bhej do'],
      gu: ['કંઈ બદલવું નથી, મોકલી દો', 'kai badalvu nathi, mokli do'],
    };
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
      const review = atReview(lang);
      for (const line of lines[lang]) {
        expect({ line, navigate: say(review, line).navigate }).toEqual({ line, navigate: 'submit' });
        expect({ line, fast: prepareTurn(review, line, { source: 'voice' }).fast }).toEqual({ line, fast: true });
      }
    }
  });

  it('the fast path takes only a short plain send; longer sentences go to the model, whose yes is refused when the words hold it back', () => {
    const review = atReview('en');
    for (const line of ['send it', 'done', 'please send it to the counter', 'भेज दो']) expect({ line, fast: prepareTurn(review, line, { source: 'voice' }).fast }).toEqual({ line, fast: true });
    for (const line of ['done?', 'please send it, the bus is leaving soon', 'bhej do na']) expect({ line, fast: prepareTurn(review, line, { source: 'voice' }).fast }).toEqual({ line, fast: false });
    const yes = (line: string) => {
      const p = prepareTurn(review, line, { source: 'voice' });
      return mergeReply(review, p, { intent: 'yes', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.95 }).intent;
    };
    expect(yes('please send it, the bus is leaving soon')).toBe('yes');
    for (const line of ['ok, read it again first', 'let me check first, then send', 'done?', 'send me a copy', "ok, don't send it yet"]) expect({ line, intent: yes(line) }).not.toEqual({ line, intent: 'yes' });
  });
});

/* -------------------------------------------------------------- POST /api/submit -------------------------------------------------------------- */

const rows = () => (globalThis as unknown as { __formMitraRows?: Map<string, unknown> }).__formMitraRows;
let ip = '';
beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  vi.stubEnv('FORM_DATA_KEY', '');
  vi.stubEnv('FORM_DATA_KEY_PREVIOUS', '');
  rows()?.clear();
  ip = `submit-${Math.random()}`;
});
afterEach(() => vi.unstubAllEnvs());

const post = (body: unknown, headers: Record<string, string> = {}) =>
  submit(new Request('http://app.test/api/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

describe('POST /api/submit', () => {
  it('saves a form and answers 201 with a token; the same form again answers 200 with the same token and nothing changed', async () => {
    const first = await post(payload());
    expect(first.status).toBe(201);
    expect(first.headers.get('cache-control')).toBe('no-store');
    const a = (await first.json()) as { token: string; updated: boolean };
    expect(a.token).toMatch(TOKEN_RE);
    expect(a.updated).toBe(false);
    const again = await post(payload());
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ token: a.token, updated: false });
    expect(rows()?.size).toBe(1);
  });

  it('after "Go back to edit", changed answers keep the token and are marked as updated', async () => {
    const { token } = (await (await post(payload())).json()) as { token: string };
    const edited = buildPayload(done({ docs: { aadhaar: true, address_proof: true, income_proof: true } }), ID)!;
    const res = await post(edited);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token, updated: true });
    // Another browser (another id) gets another token.
    const other = (await (await post({ ...payload(), id: 'a'.repeat(32) })).json()) as { token: string };
    expect(other.token).not.toBe(token);
  });

  it('refuses a bad form with 400 and its reason, and saves nothing', async () => {
    const res = await post({ ...payload(), answers: { reg_no: { value: 'B/2019/04821', confirmed: true } } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'unknown_field' });
    expect((await post('{not json')).status).toBe(400);
    expect(rows()?.size ?? 0).toBe(0);
  });

  it('refuses a body that is not JSON (415) or too large (413)', async () => {
    expect((await post(payload(), { 'content-type': 'text/plain' })).status).toBe(415);
    const big = await post({ ...payload(), pad: 'x'.repeat(20_000) });
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ error: 'too_large' });
  });

  it('allows SUBMIT_PER_MIN sends a minute per address, then 429; another address is not affected', async () => {
    for (let i = 0; i < SUBMIT_PER_MIN; i++) expect((await post(payload())).status).not.toBe(429);
    const over = await post(payload());
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: 'rate_limited' });
    ip = `${ip}-b`;
    expect((await post(payload())).status).toBe(200);
  });

  it('a new X-Forwarded-For on every send does not lift the per-address limit', async () => {
    // As middleware.ts leaves it: the incoming header in x-fm-forwarded-for, X-Forwarded-For the connection's own address.
    for (let i = 0; i < SUBMIT_PER_MIN; i++) expect((await post(payload(), { 'x-fm-forwarded-for': `203.0.113.${i}` })).status).not.toBe(429);
    expect((await post(payload(), { 'x-fm-forwarded-for': '198.51.100.1' })).status).toBe(429);
    // A direct call with a client-written list: the right end counts, not the left.
    ip = `${ip}-c`;
    for (let i = 0; i < SUBMIT_PER_MIN; i++) expect((await post(payload(), { 'x-forwarded-for': `203.0.113.${i}, ${ip}` })).status).not.toBe(429);
    expect((await post(payload(), { 'x-forwarded-for': `198.51.100.2, ${ip}` })).status).toBe(429);
  });

  it(`caps sends from all addresses together: ${SUBMIT_ALL_PER_MIN} a minute and ${SUBMIT_ALL_PER_HOUR} an hour`, async () => {
    vi.useFakeTimers({ now: Date.now() + 2 * 3_600_000, toFake: ['Date'] });
    try {
      const sendFrom = (i: number) => {
        ip = `many-${i}-${Math.random()}`;
        return post({ ...payload(), id: `${String(i).padStart(4, '0')}${'c'.repeat(28)}` });
      };
      for (let i = 0; i < SUBMIT_ALL_PER_MIN; i++) expect((await sendFrom(i)).status).toBe(201);
      const over = await sendFrom(SUBMIT_ALL_PER_MIN);
      expect(over.status).toBe(429);
      expect(await over.json()).toEqual({ error: 'busy' });
      // A resend of a form already saved is not counted, and still goes through.
      expect((await sendFrom(0)).status).toBe(200);
      // A refused form does not count: junk cannot use up the shared limit.
      ip = `junk-${Math.random()}`;
      expect((await post({ ...payload(), lang: 'xx' })).status).toBe(400);
      vi.setSystemTime(Date.now() + 61_000);
      expect((await sendFrom(SUBMIT_ALL_PER_MIN + 1)).status).toBe(201);
      // The hourly cap: fill it a minute at a time.
      let n = SUBMIT_ALL_PER_MIN + 2;
      while (n <= SUBMIT_ALL_PER_HOUR) {
        vi.setSystemTime(Date.now() + 61_000);
        for (let i = 0; i < SUBMIT_ALL_PER_MIN - 1 && n <= SUBMIT_ALL_PER_HOUR; i++, n++) expect((await sendFrom(n)).status).toBe(201);
      }
      vi.setSystemTime(Date.now() + 61_000);
      expect((await sendFrom(n + 1)).status).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });

  it(`allows ${SUBMIT_PER_HOUR} new forms an hour per address; resends do not count, and other addresses are not affected`, async () => {
    resetRateLimits();
    vi.useFakeTimers({ now: Date.now() + 5 * 3_600_000, toFake: ['Date'] });
    try {
      const send = (i: number) => post({ ...payload(), id: `${String(i).padStart(4, '0')}${'d'.repeat(28)}` });
      let n = 0;
      while (n < SUBMIT_PER_HOUR) {
        for (let i = 0; i < SUBMIT_PER_MIN && n < SUBMIT_PER_HOUR; i++, n++) expect((await send(n)).status).toBe(201);
        vi.setSystemTime(Date.now() + 61_000);
      }
      const over = await send(n);
      expect(over.status).toBe(429);
      expect(await over.json()).toEqual({ error: 'rate_limited' });
      expect((await send(0)).status).toBe(200);
      // Well below the shared hourly cap, so everyone else can still send.
      expect(SUBMIT_PER_HOUR * 5).toBeLessThanOrEqual(SUBMIT_ALL_PER_HOUR);
      ip = `${ip}-d`;
      expect((await send(n)).status).toBe(201);
      // An hour on, the first address can send new forms again.
      vi.setSystemTime(Date.now() + 3_600_000);
      ip = ip.slice(0, -2);
      expect((await send(n + 1)).status).toBe(201);
    } finally {
      vi.useRealTimers();
      resetRateLimits();
    }
  });

  it('answers 503 with a code (never the form) when the store is down, and logs only the code', async () => {
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:9');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'dummy-key-for-test');
    vi.stubEnv('FORM_DATA_KEY', Buffer.from(Array.from({ length: 32 }, (_, i) => i * 3)).toString('base64'));
    vi.stubEnv('NODE_ENV', 'production');
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
    try {
      const res = await post(payload());
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'store_unavailable', code: 'unavailable' });
    } finally {
      spy.mockRestore();
    }
    expect(logs).toEqual(['[store] unavailable']);
  });

  it('Supabase set but no FORM_DATA_KEY: nothing is sent anywhere, the answer is 503 seal_key, and the browser says "not saved"', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://demo-project.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'dummy-key-for-test');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      for (const key of ['', 'not-a-key', Buffer.alloc(32, 1).toString('base64'), Buffer.from('x'.repeat(16)).toString('base64')]) {
        vi.stubEnv('FORM_DATA_KEY', key);
        const res = await post(payload());
        expect(res.status).toBe(503);
        const body = await res.json();
        expect(body).toEqual({ error: 'store_unavailable', code: 'seal_key' });
        // The token screen tells the person the form was not saved (it was not), not "maybe".
        const said = await sendForm(payload(), { fetch: async () => new Response(JSON.stringify(body), { status: 503 }) });
        expect(said).toEqual({ ok: false, reason: 'server' });
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
    expect(rows()?.size ?? 0).toBe(0);
  });

  it('sits behind the origin check: another site cannot post a form; our page and tools without Origin can', () => {
    const req = (origin?: string) => new NextRequest('http://app.test/api/submit', { method: 'POST', headers: { host: 'app.test', ...(origin ? { origin } : {}) } });
    expect(middleware(req('http://evil.test')).status).toBe(403);
    expect(middleware(req('http://app.test')).status).toBe(200);
    expect(middleware(req()).status).toBe(200);
    const counter = new NextRequest('http://app.test/desk-k7f3q/api/done', { method: 'POST', headers: { host: 'app.test', origin: 'http://evil.test' } });
    expect(middleware(counter).status).toBe(403);
  });
});
