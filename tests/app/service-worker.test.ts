import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { readEnv } from '@/lib/env';

/*
 * The real public/sw.js, run in a sandbox with a fake browser around it: what it answers, what it keeps in Cache Storage,
 * and what it leaves to the network. Privacy rules first (README "Install on a phone").
 */
const ORIGIN = 'https://forms.example';
const code = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

type Res = { status: number; type: string; redirected: boolean; headers: Headers; url: string; body: string; clone: () => Res };
function res(url: string, opts: Partial<Pick<Res, 'status' | 'type' | 'redirected'>> & { headers?: Record<string, string> } = {}): Res {
  const r: Res = {
    status: opts.status ?? 200,
    type: opts.type ?? 'basic',
    redirected: opts.redirected ?? false,
    headers: new Headers(opts.headers ?? {}),
    url,
    body: `body of ${url}`,
    clone: () => ({ ...r }),
  };
  return r;
}

interface Req { url: string; method: string; mode: string; cache: string; headers: Headers }
const req = (path: string, o: Partial<Omit<Req, 'headers'>> & { headers?: Record<string, string> } = {}): Req => ({
  url: path.startsWith('http') ? path : ORIGIN + path,
  method: o.method ?? 'GET',
  mode: o.mode ?? 'no-cors',
  cache: o.cache ?? 'default',
  headers: new Headers(o.headers ?? {}),
});
const nav = (path: string) => req(path, { mode: 'navigate' });
const keyOf = (r: string | Req) => (typeof r === 'string' ? new URL(r, ORIGIN).href : r.url);

/** A fresh worker: its own fake caches, network and open pages. */
function worker(opts: { v?: string; offline?: boolean; slow?: boolean; network?: (url: string) => Res; clients?: Record<string, string> } = {}) {
  const stores = new Map<string, Map<string, Res>>();
  const fetched: string[] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  let skipped = 0;
  const open = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    return {
      match: async (r: string | Req) => m.get(keyOf(r)),
      put: async (r: string | Req, v: Res) => void m.set(keyOf(r), v),
    };
  };
  const ctx: Record<string, unknown> = {
    URL,
    Headers,
    Promise,
    console,
    Response: { redirect: (url: string, status: number) => ({ redirectTo: url, status }), error: () => ({ error: true }) },
    // "slow": time passes at once, so the kept copy's wait is over before the network answers
    setTimeout: (fn: () => void, ms: number) => (opts.slow ? (fn(), 0) : setTimeout(fn, ms)),
    clearTimeout,
    location: new URL(`${ORIGIN}/sw.js?v=${opts.v ?? 'b1'}`),
    caches: {
      open: async (name: string) => open(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: (r: string | Req) => {
      const url = keyOf(r);
      fetched.push(new URL(url).pathname + new URL(url).search);
      if (opts.slow) return new Promise(() => {});
      if (opts.offline) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(opts.network ? opts.network(url) : res(url));
    },
    clients: { get: async (id: string) => (opts.clients?.[id] ? { url: ORIGIN + opts.clients[id] } : undefined) },
    skipWaiting: async () => void skipped++,
    addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] = fn),
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  /** Sends one event and waits for everything it started. */
  async function dispatch(type: string, extra: Record<string, unknown>, waitAll = true) {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<unknown> | undefined;
    const event = { ...extra, respondWith: (p: Promise<unknown>) => void (answer = p), waitUntil: (p: Promise<unknown>) => void pending.push(p) };
    listeners[type](event);
    const value = answer ? await answer : undefined;
    // waitUntil may be called while the answer is being worked out, so wait twice
    if (waitAll) {
      await Promise.all(pending);
      await Promise.all(pending);
    }
    return { answered: !!answer, value: value as Res & { redirectTo?: string; error?: boolean } };
  }
  const route = ctx.route as (r: Req) => string | null;
  const kept = (name = `form-mitra-${opts.v ?? 'b1'}`) => [...(stores.get(name)?.keys() ?? [])].map((u) => new URL(u).pathname + new URL(u).search);
  return { ctx, stores, fetched, dispatch, route, kept, open, skips: () => skipped };
}

describe('service worker: which requests it answers', () => {
  const { route } = worker();
  it('answers the applicant pages, opened directly, with or without a query', () => {
    for (const p of ['/start', '/token', '/print', '/start?lang=hi']) expect(route(nav(p)), p).toBe('page');
  });
  it('answers the static files under its folders', () => {
    for (const p of ['/_next/static/chunks/app/start/page-1a2b.js', '/_next/static/css/abc.css', '/_next/static/media/hind-400.woff2', '/icons/icon-192.png', '/mitra/mitra.webp', '/audio/gu/greet.mp3', '/docs/aadhaar_card.svg']) {
      expect(route(req(p)), p).toBe('asset');
    }
  });
  it('leaves the API, every POST and the counter desk to the network', () => {
    expect(route(req('/api/health'))).toBeNull();
    expect(route(req('/api/submit', { method: 'POST' }))).toBeNull();
    expect(route(req('/api/interpret', { method: 'POST' }))).toBeNull();
    expect(route(req('/start', { method: 'POST', mode: 'navigate' }))).toBeNull();
    expect(route(req('/_next/static/chunks/x.js', { method: 'POST' }))).toBeNull();
    expect(route(nav('/desk-k7f3q9x2'))).toBeNull();
    expect(route(nav('/desk-k7f3q9x2/anything'))).toBeNull();
    expect(route(req('/desk-k7f3q9x2/api/entries'))).toBeNull();
    expect(route(req('/desk-k7f3q9x2/api/login', { method: 'POST' }))).toBeNull();
    expect(route(nav('/desk-demo'))).toBeNull();
  });
  it('leaves the landing page and everything else alone', () => {
    for (const r of [nav('/'), nav('/?lang=gu'), req('/landing/hall-wide.webp'), req('/manifest.webmanifest'), req('/sw.js'), nav('/start/'), nav('/starts'), nav('/start/x'), nav('/icons/icon-192.png'), req('/start')]) {
      expect(route(r), r.url).toBeNull();
    }
  });
  it('leaves other sites, no-store requests and byte ranges alone', () => {
    expect(route(req('https://cdn.example/_next/static/chunks/x.js'))).toBeNull();
    expect(route(nav('https://other.example/start'))).toBeNull();
    expect(route(req('/audio/manifest.json', { cache: 'no-store' }))).toBeNull();
    expect(route(req('/audio/gu/greet.mp3', { headers: { range: 'bytes=0-' } }))).toBeNull();
  });
  it('can never handle the desk: no address it answers can be a COUNTER_PATH', () => {
    const tops = new Set(['start', 'token', 'print', '_next', 'icons', 'mitra', 'audio', 'docs']);
    for (const seg of tops) expect(readEnv({ COUNTER_PATH: seg }).counterPath, seg).toBe('');
    // and the desk's address has no dot, so it is never /sw.js or /manifest.webmanifest
    expect(readEnv({ COUNTER_PATH: 'sw.js-desk-1' }).counterPath).toBe('');
    expect(readEnv({ COUNTER_PATH: 'desk-k7f3q9x2' }).counterPath).toBe('desk-k7f3q9x2');
  });
});

describe('service worker: what it does with them', () => {
  it('does not answer requests it leaves to the network, so nothing is fetched or kept by it', async () => {
    const w = worker();
    for (const r of [req('/api/submit', { method: 'POST' }), req('/api/health'), nav('/desk-k7f3q9x2'), nav('/')]) {
      const { answered } = await w.dispatch('fetch', { request: r, clientId: 'c1' });
      expect(answered, r.url).toBe(false);
    }
    expect(w.fetched).toEqual([]);
    expect([...w.stores.keys()]).toEqual([]);
  });

  it('keeps a page by its path alone, from the network first', async () => {
    const w = worker();
    const { value } = await w.dispatch('fetch', { request: nav('/start?lang=hi') });
    expect(value.url).toBe(`${ORIGIN}/start?lang=hi`);
    expect(w.kept()).toEqual(['/start']);
  });

  it('opens the kept page offline, and the kept /start for a page never kept', async () => {
    const w = worker();
    await w.dispatch('fetch', { request: nav('/start') });
    w.ctx.fetch = () => Promise.reject(new TypeError('offline'));
    const start = await w.dispatch('fetch', { request: nav('/start?lang=gu') });
    expect(start.value.url).toBe(`${ORIGIN}/start`);
    const token = await w.dispatch('fetch', { request: nav('/token') });
    expect(token.value.redirectTo).toBe(`${ORIGIN}/start`);
  });

  it('shows the kept page when the network is too slow', async () => {
    const w = worker({ slow: true });
    await w.open('form-mitra-b1').put('/start', res(`${ORIGIN}/start`, { headers: { 'x-kept': '1' } }));
    // the network never answers here, so the copy it would keep is not waited for
    const { value } = await w.dispatch('fetch', { request: nav('/start') }, false);
    expect(value.headers.get('x-kept')).toBe('1');
  });

  it('gives the browser its own error offline when nothing is kept', async () => {
    const w = worker({ offline: true });
    const { value } = await w.dispatch('fetch', { request: nav('/start') });
    expect(value.error).toBe(true);
  });

  it('never keeps a page marked no-store, redirected, from elsewhere or not 200', async () => {
    for (const bad of [{ headers: { 'cache-control': 'private, no-store' } }, { redirected: true }, { type: 'opaque' }, { status: 500 }, { status: 404 }]) {
      const w = worker({ network: (u) => res(u, bad) });
      await w.dispatch('fetch', { request: nav('/print') });
      expect(w.kept(), JSON.stringify(bad)).toEqual([]);
    }
  });

  it('keeps static files only when a page of the app asked for them', async () => {
    const w = worker({ clients: { app: '/start', token: '/token', landing: '/', desk: '/desk-k7f3q9x2', demo: '/desk-demo' } });
    await w.dispatch('fetch', { request: req('/_next/static/chunks/app/start/page-1.js'), clientId: 'app' });
    await w.dispatch('fetch', { request: req('/mitra/mitra.webp'), clientId: 'token' });
    await w.dispatch('fetch', { request: req('/_next/static/chunks/app/page-landing.js'), clientId: 'landing' });
    await w.dispatch('fetch', { request: req('/_next/static/chunks/app/[desk]/page-desk.js'), clientId: 'desk' });
    await w.dispatch('fetch', { request: req('/_next/static/chunks/app/desk-demo/page-demo.js'), clientId: 'demo' });
    await w.dispatch('fetch', { request: req('/icons/icon-32.png'), clientId: '' });
    expect(w.kept().sort()).toEqual(['/_next/static/chunks/app/start/page-1.js', '/mitra/mitra.webp']);
  });

  it('serves a kept static file without the network', async () => {
    const w = worker({ clients: { app: '/start' } });
    await w.dispatch('fetch', { request: req('/icons/icon-192.png'), clientId: 'app' });
    w.ctx.fetch = () => Promise.reject(new TypeError('offline'));
    const { value } = await w.dispatch('fetch', { request: req('/icons/icon-192.png'), clientId: 'app' });
    expect(value.url).toBe(`${ORIGIN}/icons/icon-192.png`);
  });

  it('keeps the first page when it installs, in a cache named for this build', async () => {
    const w = worker({ v: 'lq3x9' });
    await w.dispatch('install', {});
    expect([...w.stores.keys()]).toEqual(['form-mitra-lq3x9']);
    expect(w.kept('form-mitra-lq3x9')).toEqual(['/start']);
  });

  it('deletes old builds\' caches when it takes over, and leaves other caches alone', async () => {
    const w = worker({ v: 'new' });
    for (const n of ['form-mitra-old', 'form-mitra-older', 'form-mitra-new', 'someone-else']) await w.open(n).put('/x', res('/x'));
    await w.dispatch('activate', {});
    expect([...w.stores.keys()].sort()).toEqual(['form-mitra-new', 'someone-else']);
  });

  it('takes over only when asked, and does not on its own when installed', async () => {
    const w = worker();
    await w.dispatch('install', {});
    expect(w.skips()).toBe(0);
    await w.dispatch('message', { data: { type: 'activate' } });
    expect(w.skips()).toBe(1);
  });

  it('keeps the files a page of the app sends with "keep", after checking each against its rules', async () => {
    const w = worker();
    const urls = [`${ORIGIN}/_next/static/css/a.css`, `${ORIGIN}/_next/static/media/hind.woff2`, `${ORIGIN}/api/health`, `${ORIGIN}/desk-k7f3q9x2`, `${ORIGIN}/`, 'https://other.example/_next/static/x.js', 42];
    await w.dispatch('message', { data: { type: 'keep', urls }, source: { url: `${ORIGIN}/start?lang=en` } });
    expect(w.kept().sort()).toEqual(['/_next/static/css/a.css', '/_next/static/media/hind.woff2']);
    expect(w.fetched.sort()).toEqual(['/_next/static/css/a.css', '/_next/static/media/hind.woff2']);
  });

  it('ignores "keep" from any page that is not the app\'s', async () => {
    for (const from of ['/', '/desk-k7f3q9x2', '/desk-demo']) {
      const w = worker();
      await w.dispatch('message', { data: { type: 'keep', urls: [`${ORIGIN}/_next/static/css/a.css`] }, source: { url: ORIGIN + from } });
      expect(w.kept(), from).toEqual([]);
    }
  });

  it('uses a plain cache name when the build id is missing or odd', () => {
    for (const v of ['', '../x', 'a b']) {
      const w = worker({ v });
      expect(vm.runInContext('CACHE', w.ctx)).toBe('form-mitra-dev');
    }
  });
});
