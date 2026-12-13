import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readEnv } from '../lib/env';
import {
  clearCookie, COOKIE, cookieFrom, counterUsers, hashPassword, isHttps, makeSession, parseUsers, readSession, SESSION_MS,
  sessionCookie, sessionKey, verifyLogin,
} from '../lib/desk/auth';
import { hashPassword as scriptHash } from '../scripts/hash-password.mjs';
import { buildPayload } from '../lib/submit';
import { newSession } from '../lib/engine';
import { DONE_KEEP_MS } from '../lib/adapters/store';
import { LOGIN_FAILS_ALL, LOGIN_FAILS_PER_NAME, LOGIN_TRIES, LOGIN_WINDOW_MS, resetRateLimits } from '../lib/rateLimit';

/** The counter staff's side: sign-in, the session cookie, and the desk API under its secret address. Dummy names and passwords only. */

const { POST: login } = await import('../app/[desk]/api/login/route');
const { POST: logout } = await import('../app/[desk]/api/logout/route');
const { GET: entries } = await import('../app/[desk]/api/entries/route');
const { POST: open } = await import('../app/[desk]/api/open/route');
const { POST: done } = await import('../app/[desk]/api/done/route');
const { POST: submit } = await import('../app/api/submit/route');
const { deskMetadata: generateMetadataFor, isDeskSegment } = await import('../lib/desk/server');
const { default: MissingPage } = await import('../app/[desk]/[...rest]/page');
const missingApi = await import('../app/[desk]/api/[...rest]/route');
const routeModules = {
  login: await import('../app/[desk]/api/login/route'),
  logout: await import('../app/[desk]/api/logout/route'),
  entries: await import('../app/[desk]/api/entries/route'),
  open: await import('../app/[desk]/api/open/route'),
  done: await import('../app/[desk]/api/done/route'),
};

const USERS = 'desk1:dummy-pass-one,desk2:dummy-pass-two';
/** The desk's secret address in these tests (COUNTER_PATH). */
const PATH = 'desk-test-k7f3q';
const D = `/${PATH}`;

describe('COUNTER_USERS', () => {
  it('reads names with a password or a scrypt hash, and reports bad entries without their passwords', async () => {
    const hash = await hashPassword('dummy-pass-three', randomBytes(16));
    const { users, problems } = parseUsers(` desk1:dummy-pass-one , desk.2:${hash},bad name:x1234567,desk1:again-pass,nopass:, short:abc,desk9:scrypt:zz:yy `);
    expect(users.map((u) => [u.name, u.secret.kind])).toEqual([['desk1', 'plain'], ['desk.2', 'scrypt']]);
    expect(problems).toHaveLength(5);
    expect(problems.find((p) => p.includes('"short"'))).toMatch(/shorter than 12 characters, so "short" cannot sign in/);
    expect(problems.join(' ')).not.toMatch(/x1234567|again-pass|abc|dummy-pass/);
    expect(counterUsers({ counterUsers: '' })).toEqual([]);
    expect(counterUsers({ counterUsers: 'only spaces:' })).toEqual([]);
  });

  it('a password may hold a colon; scripts/hash-password.mjs makes hashes the app accepts', async () => {
    const hash = await scriptHash('pass:with:colons');
    expect(hash).toMatch(/^scrypt:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]{43}$/);
    const users = parseUsers(`desk1:${hash},desk2:x:y:z-long-pass`).users;
    expect(await verifyLogin(users, 'desk1', 'pass:with:colons')).toBe('desk1');
    expect(await verifyLogin(users, 'desk1', 'pass:with:colon')).toBeNull();
    expect(await verifyLogin(users, 'desk2', 'x:y:z-long-pass')).toBe('desk2');
    const salt = randomBytes(16);
    expect(await scriptHash('same', salt)).toBe(await hashPassword('same', salt));
  });

  it('refuses a written-out password under 12 characters, but takes a hash of any password', async () => {
    expect(parseUsers('desk1:elevenchars').users).toEqual([]);
    expect(parseUsers('desk1:twelve-chars').users.map((u) => u.name)).toEqual(['desk1']);
    const users = parseUsers(`desk1:${await hashPassword('short', randomBytes(16))}`).users;
    expect(await verifyLogin(users, 'desk1', 'short')).toBe('desk1');
  });

  it('signs in only with the right name and password', async () => {
    const users = parseUsers(USERS).users;
    expect(await verifyLogin(users, 'desk1', 'dummy-pass-one')).toBe('desk1');
    expect(await verifyLogin(users, ' desk2 ', 'dummy-pass-two')).toBe('desk2');
    expect(await verifyLogin(users, 'desk1', 'dummy-pass-two')).toBeNull();
    expect(await verifyLogin(users, 'desk3', 'dummy-pass-one')).toBeNull();
    expect(await verifyLogin(users, 'DESK1', 'dummy-pass-one')).toBeNull();
    expect(await verifyLogin(users, 'desk1', '')).toBeNull();
    expect(await verifyLogin(users, { toString: () => 'desk1' }, 'dummy-pass-one')).toBeNull();
    expect(await verifyLogin(users, 'desk1', ['dummy-pass-one'])).toBeNull();
    expect(await verifyLogin([], 'desk1', 'dummy-pass-one')).toBeNull();
  });
});

describe('the session cookie', () => {
  const env = { counterUsers: USERS, counterSessionSecret: '' };
  const users = parseUsers(USERS).users;
  const key = sessionKey(env);
  const now = Date.parse('2026-12-09T10:00:00Z');

  it('holds only the name and its times, signed; it lasts 12 hours', () => {
    const value = makeSession('desk1', key, now);
    expect(JSON.parse(Buffer.from(value.split('.')[0], 'base64url').toString())).toEqual({ u: 'desk1', iat: now, exp: now + SESSION_MS });
    expect(SESSION_MS).toBe(12 * 3_600_000);
    expect(readSession(value, key, users, now + 1000)).toBe('desk1');
    expect(readSession(value, key, users, now + SESSION_MS)).toBeNull();
  });

  it('refuses a tampered, foreign, future or oversized cookie, and one for a user no longer listed', () => {
    const value = makeSession('desk1', key, now);
    const [payload, sig] = value.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'desk2', iat: now, exp: now + SESSION_MS })).toString('base64url');
    expect(readSession(`${forged}.${sig}`, key, users, now)).toBeNull();
    expect(readSession(`${payload}.${sig.slice(0, -2)}AA`, key, users, now)).toBeNull();
    expect(readSession(`${payload}.${sig}.x`, key, users, now)).toBeNull();
    expect(readSession(payload, key, users, now)).toBeNull();
    expect(readSession('', key, users, now)).toBeNull();
    expect(readSession('a'.repeat(600), key, users, now)).toBeNull();
    expect(readSession(makeSession('desk1', sessionKey({ counterUsers: USERS, counterSessionSecret: 'x'.repeat(40) }), now), key, users, now)).toBeNull();
    expect(readSession(makeSession('desk1', key, now + 5 * 60_000), key, users, now)).toBeNull();
    expect(readSession(value, key, parseUsers('desk2:dummy-pass-two').users, now)).toBeNull();
  });

  it('a password change signs everyone out; COUNTER_SESSION_SECRET, when set, is the key instead', () => {
    expect(sessionKey({ counterUsers: 'desk1:new-password', counterSessionSecret: '' }).equals(key)).toBe(false);
    const secret = 's'.repeat(40);
    const a = sessionKey({ counterUsers: USERS, counterSessionSecret: secret });
    expect(sessionKey({ counterUsers: 'desk1:other-pass', counterSessionSecret: secret }).equals(a)).toBe(true);
  });

  it('is httpOnly, SameSite=Strict and sent only to the desk\'s address, Secure over https, and cleared on sign-out', () => {
    expect(sessionCookie('v', false, D)).toBe(`${COOKIE}=v; Path=${D}; HttpOnly; SameSite=Strict; Max-Age=43200`);
    expect(sessionCookie('v', true, D)).toBe(`${COOKIE}=v; Path=${D}; HttpOnly; SameSite=Strict; Max-Age=43200; Secure`);
    expect(clearCookie(true, D)).toBe(`${COOKIE}=; Path=${D}; HttpOnly; SameSite=Strict; Max-Age=0; Secure`);
    expect(isHttps(new Request(`https://desk.example${D}/api/login`))).toBe(true);
    expect(isHttps(new Request(`http://app${D}/api/login`, { headers: { 'x-forwarded-proto': 'https' } }))).toBe(true);
    expect(isHttps(new Request(`http://localhost:3000${D}/api/login`))).toBe(false);
    expect(cookieFrom(`a=1; ${COOKIE}=abc.def; b=2`)).toBe('abc.def');
    expect(cookieFrom('a=1')).toBeNull();
    expect(cookieFrom(null)).toBeNull();
  });
});

describe('settings', () => {
  it('reads the counter and store settings, and reports bad ones without their values', () => {
    const dataKey = randomBytes(32).toString('base64');
    const e = readEnv({ SUPABASE_URL: 'https://demo.supabase.co/rest/v1/', SUPABASE_SERVICE_ROLE_KEY: 'dummy-key', COUNTER_USERS: USERS, SUBMISSION_TTL_HOURS: '6', FORM_DATA_KEY: dataKey });
    expect(e).toMatchObject({ supabaseUrl: 'https://demo.supabase.co', supabaseServiceKey: 'dummy-key', counterUsers: USERS, submissionTtlHours: 6, formDataKey: dataKey, problems: [] });
    expect(readEnv({})).toMatchObject({ supabaseUrl: '', supabaseServiceKey: '', counterUsers: '', counterSessionSecret: '', submissionTtlHours: 24, problems: [] });
    expect(readEnv({ SUPABASE_URL: 'http://localhost:54321', SUPABASE_SERVICE_ROLE_KEY: 'k' }).supabaseUrl).toBe('http://localhost:54321');
    const insecure = readEnv({ SUPABASE_URL: 'http://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'dummy-key' });
    expect(insecure.supabaseUrl).toBe('');
    expect(insecure.supabaseServiceKey).toBe('');
    const half = readEnv({ SUPABASE_URL: 'https://demo.supabase.co' });
    expect(half.supabaseUrl).toBe('');
    expect(half.problems[0]).toMatch(/set together/);
    expect(readEnv({ SUBMISSION_TTL_HOURS: '72' })).toMatchObject({ submissionTtlHours: 24 });
    expect(readEnv({ SUBMISSION_TTL_HOURS: '0' }).problems).toHaveLength(1);
    // Too short is raised to 1 hour, never to the 24-hour default; not a number at all uses the default.
    expect(readEnv({ SUBMISSION_TTL_HOURS: '0' }).submissionTtlHours).toBe(1);
    expect(readEnv({ SUBMISSION_TTL_HOURS: '0.5' }).submissionTtlHours).toBe(1);
    expect(readEnv({ SUBMISSION_TTL_HOURS: '-3' }).submissionTtlHours).toBe(1);
    expect(readEnv({ SUBMISSION_TTL_HOURS: 'soon' }).submissionTtlHours).toBe(24);
    const short = readEnv({ COUNTER_SESSION_SECRET: 'tiny-secret-value' });
    expect(short.counterSessionSecret).toBe('');
    expect(JSON.stringify(short.problems)).not.toContain('tiny-secret-value');
    expect(JSON.stringify(insecure.problems)).not.toContain('dummy-key');
  });
});

/* ------------------------------------------------------------------ routes ------------------------------------------------------------------ */

const rows = () => (globalThis as unknown as { __formMitraRows?: Map<string, unknown> }).__formMitraRows;
let ip = '';
beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  vi.stubEnv('SUBMISSION_TTL_HOURS', '');
  vi.stubEnv('COUNTER_SESSION_SECRET', '');
  vi.stubEnv('COUNTER_USERS', USERS);
  vi.stubEnv('COUNTER_PATH', PATH);
  vi.stubEnv('FORM_DATA_KEY', '');
  vi.stubEnv('FORM_DATA_KEY_PREVIOUS', '');
  rows()?.clear();
  resetRateLimits();
  ip = `desk-${Math.random()}`;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const req = (path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) =>
  new Request(`http://app.test${path}`, {
    method: init.method ?? 'POST',
    headers: {
      'x-forwarded-for': ip,
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init.cookie ? { cookie: `${COOKIE}=${init.cookie}` } : {}),
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function signIn(user = 'desk1', password = 'dummy-pass-one'): Promise<string> {
  const res = await login(req(`${D}/api/login`, { body: { user, password } }));
  expect(res.status).toBe(200);
  const set = res.headers.get('set-cookie') ?? '';
  return set.split(';')[0].slice(COOKIE.length + 1);
}

const formFor = (id: string, over: Record<string, unknown> = {}) => ({
  ...buildPayload({
    ...newSession('hi'),
    step: 'PRINT',
    skillId: 'income-certificate',
    docs: { aadhaar: true, address_proof: false },
    answers: {
      applicant_name: { value: 'Sita Devi', latin: 'Sita Devi', local: 'सीता देवी', confirmed: true }, annual_income: { value: '90000', confirmed: true },
      purpose: { value: 'scholarship', confirmed: true },
    },
  }, id)!,
  ...over,
});
async function send(id: string, over: Record<string, unknown> = {}): Promise<string> {
  const res = await submit(req('/api/submit', { body: formFor(id, over), headers: { 'x-forwarded-for': `send-${Math.random()}` } }));
  expect(res.status).toBeLessThan(300);
  return ((await res.json()) as { token: string }).token;
}
type Entry = { id: string; token: string; status: string; updatedAt: string; handledBy: string | null; resubmitted: boolean; papers: unknown; answers?: unknown; expiresAt?: string };

describe('the desk is hidden unless COUNTER_USERS and COUNTER_PATH are both set, and only at COUNTER_PATH', () => {
  /** Every desk route, called at an address. */
  const allRoutes = (at: string) => {
    const r = (path: string, init: Parameters<typeof req>[1] = {}) => req(`/${at}/api/${path}`, init);
    return Promise.all([
      login(r('login', { body: { user: 'desk1', password: 'dummy-pass-one' } })),
      logout(r('logout')),
      entries(r('entries', { method: 'GET' })),
      open(r('open', { body: { token: '1234' } })),
      done(r('done', { body: { id: 'x', updatedAt: new Date().toISOString() } })),
    ]);
  };
  /** Status, headers and body of a response, to compare two answers byte for byte. */
  const shape = async (res: Response) => ({ status: res.status, headers: Array.from(res.headers.entries()), body: await res.text() });
  const notFound = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return /NEXT_NOT_FOUND/.test(String((e as { digest?: string }).digest));
    }
    return false;
  };
  /** What Next itself answers when a route handler calls notFound() (next/dist/.../response-handlers handleNotFoundResponse). */
  const nextOwn404 = { status: 404, headers: [], body: '' };

  it('off (either setting missing or invalid) or at another address: the same bare 404 as Next\'s own, with no desk header', async () => {
    const cases: [string, Record<string, string>][] = [
      ['no COUNTER_USERS', { COUNTER_USERS: '' }],
      ['no COUNTER_PATH', { COUNTER_PATH: '' }],
      ['invalid COUNTER_PATH', { COUNTER_PATH: 'x/y' }],
      ['no valid user', { COUNTER_USERS: 'not a valid entry' }],
      ['on, another address', {}],
    ];
    for (const [why, envOver] of cases) {
      for (const [k, v] of Object.entries(envOver)) vi.stubEnv(k, v);
      const at = why.startsWith('on') ? 'desk-somewhere-else' : PATH;
      for (const res of await allRoutes(at)) expect({ why, ...(await shape(res)) }).toEqual({ why, ...nextOwn404 });
      vi.stubEnv('COUNTER_USERS', USERS);
      vi.stubEnv('COUNTER_PATH', PATH);
    }
    // On, at its address: there, and marked for no index and no cache.
    const on = await login(req(`${D}/api/login`, { body: { user: 'desk1', password: 'wrong-password' } }));
    expect(on.status).toBe(401);
    expect(on.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(on.headers.get('cache-control')).toBe('no-store');
  });

  it('the page and its metadata: no desk, title or robots tag unless on and at COUNTER_PATH', () => {
    // app/[desk]/page.tsx calls notFound() unless isDeskSegment, and its generateMetadata is deskMetadata.
    const generateMetadata = ({ params }: { params: { desk: string } }) => generateMetadataFor(params.desk);
    vi.stubEnv('COUNTER_PATH', '');
    expect(isDeskSegment(PATH)).toBe(false);
    expect(generateMetadata({ params: { desk: PATH } })).toEqual({});
    vi.stubEnv('COUNTER_PATH', PATH);
    vi.stubEnv('COUNTER_USERS', '');
    expect(isDeskSegment(PATH)).toBe(false);
    expect(generateMetadata({ params: { desk: PATH } })).toEqual({});
    vi.stubEnv('COUNTER_USERS', USERS);
    expect(isDeskSegment('desk-somewhere-else')).toBe(false);
    expect(isDeskSegment(PATH.toUpperCase())).toBe(false);
    expect(generateMetadata({ params: { desk: 'desk-somewhere-else' } })).toEqual({});
    expect(isDeskSegment(PATH)).toBe(true);
    expect(generateMetadata({ params: { desk: PATH } })).toMatchObject({ robots: { index: false, follow: false } });
    // Deeper addresses are always the ordinary 404, desk on or off.
    expect(notFound(() => MissingPage())).toBe(true);
    const page = readFileSync(new URL('../app/[desk]/page.tsx', import.meta.url), 'utf8');
    expect(page).toMatch(/if \(!isDeskSegment\(params\.desk, env\)\) notFound\(\);/);
    expect(page).toMatch(/return deskMetadata\(params\.desk\);/);
  });

  it('every method of every desk route, and any other /<segment>/api/ address: the same bare 404 when there is no desk here', async () => {
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
    type Handler = (r: Request) => Response | Promise<Response>;
    const modules: [string, Record<string, unknown>][] = [...Object.entries(routeModules), ['zzz', missingApi]];
    const call = (name: string, mod: Record<string, unknown>, method: string, at: string) =>
      (mod[method] as Handler)(new Request(`http://app.test/${at}/api/${name}`, { method, headers: { host: 'app.test', 'content-type': 'application/json' }, body: ['GET', 'OPTIONS'].includes(method) ? undefined : '{}' }));
    for (const [name, mod] of modules) for (const m of methods) expect(typeof mod[m], `${name} ${m}`).toBe('function');
    for (const [envName, value, at] of [['COUNTER_PATH', '', PATH], ['COUNTER_USERS', '', PATH], ['COUNTER_PATH', PATH, 'desk-somewhere-else']] as const) {
      vi.stubEnv('COUNTER_USERS', USERS);
      vi.stubEnv('COUNTER_PATH', PATH);
      vi.stubEnv(envName, value);
      for (const [name, mod] of modules) {
        for (const m of methods) expect({ name, m, ...(await shape(await call(name, mod, m, at))) }).toEqual({ name, m, ...nextOwn404 });
      }
    }
    // At the desk: a method a route does not take is 405, and an address under its API that does not exist is still 404.
    vi.stubEnv('COUNTER_USERS', USERS);
    vi.stubEnv('COUNTER_PATH', PATH);
    expect((await call('done', routeModules.done, 'GET', PATH)).status).toBe(405);
    expect((await call('entries', routeModules.entries, 'DELETE', PATH)).status).toBe(405);
    expect(await shape(await call('zzz', missingApi, 'GET', PATH))).toEqual(nextOwn404);
  });

  it('COUNTER_PATH: one segment of 8 to 64 letters, digits, dashes or underscores, not one the app uses; reported otherwise', () => {
    expect(readEnv({ COUNTER_PATH: 'desk-k7f3q' }).counterPath).toBe('desk-k7f3q');
    expect(readEnv({ COUNTER_PATH: '/desk-k7f3q/' }).counterPath).toBe('desk-k7f3q');
    for (const bad of ['short', 'has space1', 'a/b/cdefgh', 'désk-k7f3q', 'x'.repeat(65), 'counter', 'token', 'desk-demo', 'Desk-Demo']) {
      const e = readEnv({ COUNTER_PATH: bad });
      expect({ bad, path: e.counterPath }).toEqual({ bad, path: '' });
      if (bad.length >= 8 || bad === 'counter' || bad === 'token' || bad.toLowerCase() === 'desk-demo') expect(e.problems.join(' ')).toMatch(/COUNTER_PATH/);
    }
  });
});

describe('signing in', () => {
  it('a wrong password gets 401 and no cookie; the right one gets the signed cookie', async () => {
    const wrong = await login(req(`${D}/api/login`, { body: { user: 'desk1', password: 'nope-nope' } }));
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    const ok = await login(req(`${D}/api/login`, { body: { user: 'desk1', password: 'dummy-pass-one' } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ user: 'desk1' });
    expect(ok.headers.get('set-cookie')).toMatch(new RegExp(`^${COOKIE}=[\\w-]+\\.[\\w-]+; Path=${D}; HttpOnly; SameSite=Strict; Max-Age=43200$`));
    const secure = await login(req(`${D}/api/login`, { body: { user: 'desk2', password: 'dummy-pass-two' }, headers: { 'x-forwarded-proto': 'https' } }));
    expect(secure.headers.get('set-cookie')).toMatch(/; Secure$/);
    const out = await logout(req(`${D}/api/logout`));
    expect(out.headers.get('set-cookie')).toBe(`${COOKIE}=; Path=${D}; HttpOnly; SameSite=Strict; Max-Age=0`);
  });

  it(`allows ${LOGIN_TRIES} tries per address in 10 minutes, right or wrong, then 429 even with the right password`, async () => {
    for (let i = 0; i < LOGIN_TRIES; i++) expect((await login(req(`${D}/api/login`, { body: { user: 'desk1', password: `wrong-${i}` } }))).status).toBe(401);
    const blocked = await login(req(`${D}/api/login`, { body: { user: 'desk1', password: 'dummy-pass-one' } }));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('set-cookie')).toBeNull();
    ip = `${ip}-other`;
    expect((await login(req(`${D}/api/login`, { body: { user: 'desk1', password: 'dummy-pass-one' } }))).status).toBe(200);
  });

  it('a new X-Forwarded-For on every try does not buy more tries: the address is read from the right', async () => {
    // Behind middleware.ts the incoming header is kept in x-fm-forwarded-for and X-Forwarded-For is the connection's address.
    const tryWith = (left: string) =>
      login(new Request(`http://app.test${D}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-fm-forwarded-for': left, 'x-forwarded-for': ip },
        body: JSON.stringify({ user: 'desk1', password: 'wrong-password' }),
      }));
    for (let i = 0; i < LOGIN_TRIES; i++) expect((await tryWith(`203.0.113.${i}`)).status).toBe(401);
    expect((await tryWith('198.51.100.7')).status).toBe(429);
    // Without the middleware's copy (a direct call), the last entry still counts, never the first.
    ip = `${ip}-b`;
    const plain = (left: string) => login(req(`${D}/api/login`, { body: { user: 'desk2', password: 'wrong-password' }, headers: { 'x-forwarded-for': `${left}, ${ip}` } }));
    for (let i = 0; i < LOGIN_TRIES; i++) expect((await plain(`203.0.113.${i}`)).status).toBe(401);
    expect((await plain('198.51.100.8')).status).toBe(429);
  });

  it(`stops guessing one name after ${LOGIN_FAILS_PER_NAME} wrong passwords from any addresses, right password included`, async () => {
    const tryFrom = (n: number, password: string, user = 'desk1') => {
      ip = `rot-${n}-${Math.random()}`;
      return login(req(`${D}/api/login`, { body: { user, password } }));
    };
    for (let i = 0; i < LOGIN_FAILS_PER_NAME; i++) expect((await tryFrom(i, `wrong-${i}`, i % 2 ? 'DESK1' : ' desk1')).status).toBe(401);
    const blocked = await tryFrom(99, 'dummy-pass-one');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('set-cookie')).toBeNull();
    // Another name is not affected, and right passwords do not count.
    expect((await tryFrom(100, 'dummy-pass-two', 'desk2')).status).toBe(200);
    vi.useFakeTimers({ now: Date.now() + LOGIN_WINDOW_MS + 1000, toFake: ['Date'] });
    expect((await tryFrom(101, 'dummy-pass-one')).status).toBe(200);
  });

  // 100 scrypt password checks take about 4.5 s, close to vitest's 5 s default, so this test gets 20 s.
  it(`stops all sign-ins after ${LOGIN_FAILS_ALL} wrong passwords in total, whatever the names and addresses`, async () => {
    vi.useFakeTimers({ now: Date.now() + 3 * LOGIN_WINDOW_MS, toFake: ['Date'] });
    for (let i = 0; i < LOGIN_FAILS_ALL; i++) {
      ip = `all-${i}-${Math.random()}`;
      expect((await login(req(`${D}/api/login`, { body: { user: `guess${i}`, password: 'wrong-password' } }))).status).toBe(401);
    }
    ip = `all-last-${Math.random()}`;
    expect((await login(req(`${D}/api/login`, { body: { user: 'desk2', password: 'dummy-pass-two' } }))).status).toBe(429);
    vi.setSystemTime(Date.now() + LOGIN_WINDOW_MS + 1000);
    expect((await login(req(`${D}/api/login`, { body: { user: 'desk2', password: 'dummy-pass-two' } }))).status).toBe(200);
  }, 20_000);

  it('refuses a body that is not JSON', async () => {
    const res = await login(new Request(`http://app.test${D}/api/login`, { method: 'POST', headers: { 'x-forwarded-for': ip, 'content-type': 'text/plain' }, body: 'user=desk1' }));
    expect(res.status).toBe(400);
  });
});

describe('the counter API', () => {
  it('needs a valid cookie: none, tampered, expired or signed with another key is 401', async () => {
    const cookie = await signIn();
    expect((await entries(req(`${D}/api/entries`, { method: 'GET' }))).status).toBe(401);
    expect((await entries(req(`${D}/api/entries`, { method: 'GET', cookie: `${cookie.split('.')[0]}.AAAA` }))).status).toBe(401);
    const old = makeSession('desk1', sessionKey({ counterUsers: USERS, counterSessionSecret: '' }), Date.now() - SESSION_MS - 1000);
    expect((await entries(req(`${D}/api/entries`, { method: 'GET', cookie: old }))).status).toBe(401);
    expect((await open(req(`${D}/api/open`, { body: { token: '1234' } }))).status).toBe(401);
    expect((await done(req(`${D}/api/done`, { body: { id: 'x' } }))).status).toBe(401);
    expect((await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).status).toBe(200);
    // Changing COUNTER_USERS (a new password) ends every session.
    vi.stubEnv('COUNTER_USERS', 'desk1:a-new-password');
    expect((await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).status).toBe(401);
  });

  it('lists every kept form newest first without their answers, and only changes after `since`', async () => {
    const cookie = await signIn();
    const t1 = await send('a'.repeat(32));
    const list1 = (await (await entries(req(`${D}/api/entries?from=2000-01-01T00:00:00Z`, { method: 'GET', cookie }))).json()) as { entries: Entry[]; now: string };
    expect(list1.entries.map((e) => e.token)).toEqual([t1]);
    expect(list1.entries[0]).not.toHaveProperty('answers');
    expect(list1.entries[0].papers).toEqual({ missing: 1, alt: 0, total: 3 });
    expect(Date.parse(list1.now)).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 5));
    const t2 = await send('b'.repeat(32));
    const all = (await (await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).json()) as { entries: Entry[] };
    expect(all.entries.map((e) => e.token)).toEqual([t2, t1]);
    // A poll looks back a few seconds and the page merges by id; anything older is not sent again.
    const future = new Date(Date.now() + 60_000).toISOString();
    const none = (await (await entries(req(`${D}/api/entries?since=${encodeURIComponent(future)}`, { method: 'GET', cookie }))).json()) as { entries: Entry[] };
    expect(none.entries).toEqual([]);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const notToday = (await (await entries(req(`${D}/api/entries?from=${encodeURIComponent(tomorrow)}`, { method: 'GET', cookie }))).json()) as { entries: Entry[] };
    expect(notToday.entries).toEqual([]);
    expect((await entries(req(`${D}/api/entries?since=yesterday`, { method: 'GET', cookie }))).status).toBe(400);
  });

  it('opens a form by token with every answer and marks it seen by this clerk; by id too; unknown tokens are 404', async () => {
    const cookie = await signIn('desk2', 'dummy-pass-two');
    const token = await send('c'.repeat(32));
    const res = await open(req(`${D}/api/open`, { body: { token: ` ${token} ` }, cookie }));
    expect(res.status).toBe(200);
    const { entry } = (await res.json()) as { entry: Entry & { answers: Record<string, { value: string }>; papers: unknown[] } };
    expect(entry).toMatchObject({ token, status: 'seen', handledBy: 'desk2', resubmitted: false });
    expect(entry.answers.applicant_name).toEqual({ value: 'Sita Devi', latin: 'Sita Devi', local: 'सीता देवी' });
    expect(entry.papers).toEqual([{ id: 'aadhaar', status: 'have' }, { id: 'address_proof', status: 'missing' }, { id: 'income_proof', status: 'unknown' }]);
    const byId = (await (await open(req(`${D}/api/open`, { body: { id: entry.id }, cookie }))).json()) as { entry: Entry };
    expect(byId.entry.token).toBe(token);
    const other = token === '9999' ? '1000' : String(Number(token) + 1);
    expect((await open(req(`${D}/api/open`, { body: { token: other }, cookie }))).status).toBe(404);
    expect((await open(req(`${D}/api/open`, { body: { token: '0123' }, cookie }))).status).toBe(400);
    expect((await open(req(`${D}/api/open`, { body: { token: 1234 }, cookie }))).status).toBe(400);
    expect((await open(req(`${D}/api/open`, { body: { id: 'no-such-id' }, cookie }))).status).toBe(404);
  });

  it('marks a form done; it is deleted an hour later; a resend after editing brings it back as new with the same token', async () => {
    const cookie = await signIn();
    const id = 'd'.repeat(32);
    const token = await send(id);
    const { entry } = (await (await open(req(`${D}/api/open`, { body: { token }, cookie }))).json()) as { entry: Entry };
    const res = await done(req(`${D}/api/done`, { body: { id: entry.id, updatedAt: entry.updatedAt }, cookie }));
    expect(res.status).toBe(200);
    const closed = ((await res.json()) as { entry: Entry }).entry;
    expect(closed).toMatchObject({ status: 'done', handledBy: 'desk1' });
    expect(Date.parse(closed.expiresAt!) - Date.now()).toBeLessThanOrEqual(DONE_KEEP_MS);
    expect((await done(req(`${D}/api/done`, { body: {}, cookie }))).status).toBe(400);
    expect((await done(req(`${D}/api/done`, { body: { id: entry.id }, cookie }))).status).toBe(400);
    expect((await done(req(`${D}/api/done`, { body: { id: entry.id, updatedAt: 'earlier' }, cookie }))).status).toBe(400);
    expect((await done(req(`${D}/api/done`, { body: { id: 'gone', updatedAt: entry.updatedAt }, cookie }))).status).toBe(404);

    // The person went back to edit and sent it again: same token, new again, marked as changed.
    const again = await send(id, { papers: [{ id: 'aadhaar', status: 'have' }, { id: 'address_proof', status: 'have' }] });
    expect(again).toBe(token);
    const list = (await (await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).json()) as { entries: Entry[] };
    expect(list.entries[0]).toMatchObject({ token, status: 'new', resubmitted: true, handledBy: null });
  });

  it('Mark done on a version the clerk did not see is refused with 409 and the new version; marking seen waits for a real open', async () => {
    const cookie = await signIn();
    const id = 'f'.repeat(32);
    const token = await send(id);
    const { entry: opened } = (await (await open(req(`${D}/api/open`, { body: { token }, cookie }))).json()) as { entry: Entry };
    await new Promise((r) => setTimeout(r, 5));
    // While it is open at the desk, the person goes back, edits and sends it again.
    await send(id, { papers: [{ id: 'aadhaar', status: 'have' }, { id: 'address_proof', status: 'have' }] });
    const refused = await done(req(`${D}/api/done`, { body: { id: opened.id, updatedAt: opened.updatedAt }, cookie }));
    expect(refused.status).toBe(409);
    const body = (await refused.json()) as { error: string; entry: Entry };
    expect(body.error).toBe('changed');
    expect(body.entry).toMatchObject({ id: opened.id, token, status: 'new', resubmitted: true });
    expect(body.entry.papers).toContainEqual({ id: 'address_proof', status: 'have' });
    // The desk's refresh of the open form (peek) shows it without marking it seen.
    const peek = (await (await open(req(`${D}/api/open`, { body: { id: opened.id, peek: true }, cookie }))).json()) as { entry: Entry };
    expect(peek.entry).toMatchObject({ status: 'new', handledBy: null });
    // Marked done for the version now shown.
    const ok = await done(req(`${D}/api/done`, { body: { id: opened.id, updatedAt: body.entry.updatedAt }, cookie }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { entry: Entry }).entry.status).toBe('done');
    // Marking it done again is harmless.
    expect((await done(req(`${D}/api/done`, { body: { id: opened.id, updatedAt: body.entry.updatedAt }, cookie }))).status).toBe(200);
  });

  it('forms expire after SUBMISSION_TTL_HOURS: gone from the list and from the token box', async () => {
    vi.stubEnv('SUBMISSION_TTL_HOURS', '1');
    const cookie = await signIn();
    const token = await send('e'.repeat(32));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3_600_000 + 1000);
    const fresh = makeSession('desk1', sessionKey({ counterUsers: USERS, counterSessionSecret: '' }));
    const list = (await (await entries(req(`${D}/api/entries`, { method: 'GET', cookie: fresh }))).json()) as { entries: Entry[] };
    expect(list.entries).toEqual([]);
    expect((await open(req(`${D}/api/open`, { body: { token }, cookie: fresh }))).status).toBe(404);
    expect(rows()?.size).toBe(0);
    void cookie;
  });

  it('answers 503 with a code when the store is down', async () => {
    const cookie = await signIn();
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:9');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'dummy-key-for-test');
    vi.stubEnv('FORM_DATA_KEY', randomBytes(32).toString('base64'));
    const res = await entries(req(`${D}/api/entries`, { method: 'GET', cookie }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'store_unavailable', code: 'unavailable' });
  });
});

describe('the counter API: forms are encrypted at rest and opened only for a signed-in clerk', () => {
  type Detail = Entry & { answers: Record<string, { value: string }>; papers: { id: string }[]; skillId: string; lang: string; unreadable?: true };
  const b64key = () => randomBytes(32).toString('base64');
  const keptRows = () => [...(rows()?.values() ?? [])] as { id: string; sealed: string }[];

  it('the kept row holds no value; the desk sees every value, in the list (form and language) and when opened', async () => {
    const cookie = await signIn();
    const token = await send('1'.repeat(32));
    expect(JSON.stringify(keptRows())).not.toMatch(/Sita|सीता|90000|scholarship|income-certificate|aadhaar/);
    const list = (await (await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).json()) as { entries: Detail[] };
    expect(list.entries[0]).toMatchObject({ token, skillId: 'income-certificate', lang: 'hi' });
    expect(list.entries[0]).not.toHaveProperty('unreadable');
    const { entry } = (await (await open(req(`${D}/api/open`, { body: { token }, cookie }))).json()) as { entry: Detail };
    expect(entry.answers.annual_income.value).toBe('90000');
    expect(entry.answers.purpose.value).toBe('scholarship');
  });

  it('without a valid sign-in, no desk call gives anything of a kept form', async () => {
    const token = await send('2'.repeat(32));
    const id = keptRows()[0].id;
    const forged = makeSession('desk1', sessionKey({ counterUsers: USERS, counterSessionSecret: 'x'.repeat(40) }));
    for (const cookie of [undefined, forged, 'garbage.value']) {
      const answers = await Promise.all([
        entries(req(`${D}/api/entries`, { method: 'GET', cookie })),
        open(req(`${D}/api/open`, { body: { token }, cookie })),
        open(req(`${D}/api/open`, { body: { id, peek: true }, cookie })),
        done(req(`${D}/api/done`, { body: { id, updatedAt: new Date().toISOString() }, cookie })),
      ]);
      for (const res of answers) {
        expect(res.status).toBe(401);
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({ error: 'signin' });
        expect(text).not.toMatch(/Sita|90000|token|income/);
      }
    }
    // Nothing was marked seen by those calls.
    const cookie = await signIn();
    const list = (await (await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).json()) as { entries: Entry[] };
    expect(list.entries[0]).toMatchObject({ token, status: 'new', handledBy: null });
  });

  it('a form changed in storage is listed and opened as "cannot be opened", with no value and no crash, and can be marked done', async () => {
    const cookie = await signIn();
    const token = await send('3'.repeat(32));
    const kept = keptRows()[0];
    const parts = kept.sealed.split('.');
    parts[3] = Buffer.from(Buffer.from(parts[3], 'base64url').map((b, i) => (i === 3 ? b ^ 0x01 : b))).toString('base64url');
    kept.sealed = parts.join('.');
    const list = (await (await entries(req(`${D}/api/entries`, { method: 'GET', cookie }))).json()) as { entries: Detail[] };
    expect(list.entries[0]).toMatchObject({ token, unreadable: true, skillId: '', papers: { missing: 0, alt: 0, total: 0 } });
    const res = await open(req(`${D}/api/open`, { body: { token }, cookie }));
    expect(res.status).toBe(200);
    const { entry } = (await res.json()) as { entry: Detail };
    expect(entry).toMatchObject({ token, unreadable: true, answers: {}, papers: [], status: 'seen', handledBy: 'desk1' });
    const closed = await done(req(`${D}/api/done`, { body: { id: entry.id, updatedAt: entry.updatedAt }, cookie }));
    expect(closed.status).toBe(200);
    expect(((await closed.json()) as { entry: Detail }).entry).toMatchObject({ status: 'done', unreadable: true });
  });

  it('a new FORM_DATA_KEY: older forms cannot be opened until FORM_DATA_KEY_PREVIOUS holds the old key; new ones use the new key', async () => {
    const oldKey = b64key();
    const newKey = b64key();
    vi.stubEnv('FORM_DATA_KEY', oldKey);
    const cookie = await signIn();
    const token = await send('4'.repeat(32));
    vi.stubEnv('FORM_DATA_KEY', newKey);
    const lost = (await (await open(req(`${D}/api/open`, { body: { token, peek: true }, cookie }))).json()) as { entry: Detail };
    expect(lost.entry).toMatchObject({ unreadable: true, answers: {} });
    vi.stubEnv('FORM_DATA_KEY_PREVIOUS', oldKey);
    const back = (await (await open(req(`${D}/api/open`, { body: { token }, cookie }))).json()) as { entry: Detail };
    expect(back.entry.answers.applicant_name.value).toBe('Sita Devi');
    expect(back.entry).not.toHaveProperty('unreadable');
    const token2 = await send('5'.repeat(32));
    const row2 = keptRows().find((r) => r.sealed && r.id !== back.entry.id)!;
    expect(row2.sealed.split('.')[1]).not.toBe(keptRows().find((r) => r.id === back.entry.id)!.sealed.split('.')[1]);
    expect(token2).toMatch(/^\d{4}$/);
  });

  it('Supabase set but no FORM_DATA_KEY: the desk answers 503 seal_key and never calls the database', async () => {
    const cookie = await signIn();
    vi.stubEnv('SUPABASE_URL', 'https://demo-project.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'dummy-key-for-test');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const res = await entries(req(`${D}/api/entries`, { method: 'GET', cookie }));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'store_unavailable', code: 'seal_key' });
      expect((await open(req(`${D}/api/open`, { body: { token: '1234' }, cookie }))).status).toBe(503);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('logs hold codes, routes and times only: never a value, even for a form that cannot be opened (said once)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const logs: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' '))));
    try {
      const cookie = await signIn();
      const token = await send('6'.repeat(32));
      await entries(req(`${D}/api/entries`, { method: 'GET', cookie }));
      const { entry } = (await (await open(req(`${D}/api/open`, { body: { token }, cookie }))).json()) as { entry: Detail };
      await done(req(`${D}/api/done`, { body: { id: entry.id, updatedAt: entry.updatedAt }, cookie }));
      const kept = keptRows()[0];
      kept.sealed = kept.sealed.replace(/^v1\.[0-9a-f]{12}/, 'v1.000000000000');
      await open(req(`${D}/api/open`, { body: { id: kept.id, peek: true }, cookie }));
      // The desk lists every few seconds: the broken form is said once, not on every list.
      for (let i = 0; i < 3; i++) await entries(req(`${D}/api/entries`, { method: 'GET', cookie }));
    } finally {
      for (const s of spies) s.mockRestore();
    }
    expect(logs.length).toBeGreaterThan(3);
    expect(logs.filter((l) => l === '[store] a kept form could not be decrypted (unknown_key)')).toHaveLength(1);
    for (const line of logs) expect(line).toMatch(/^\[(api|store)\] [\w/ ()]+$/);
    expect(logs.join('\n')).not.toMatch(/Sita|सीता|90000|scholarship|income-certificate|aadhaar/);
  });
});
