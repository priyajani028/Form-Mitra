/*
 * Form Mitra's service worker: it lets the app be installed and opens the applicant's pages fast, and offline after
 * one visit. Registered only from the app (components/ServiceWorker.tsx) as /sw.js?v=<build id>, so every deploy
 * installs a new worker with a cache of its own.
 *
 * Privacy first. Cache Storage only ever holds files that are the same for everyone:
 * - It answers only GET requests from this site for the applicant's pages (/start, /token, /print, opened directly)
 *   and the static files under /_next/static (code, styles, fonts), /icons, /mitra, /audio and /docs.
 * - Everything else goes straight to the network, untouched: every POST, /api/..., the counter desk at its own secret
 *   address (and its /<desk>/api/...), the landing page at /, the demo desk, the manifest, and any request the page
 *   marks no-store or asks a byte range of.
 * - A file is kept only if it came back 200 from this site, not redirected and not marked no-store, and only if one of
 *   the applicant's pages asked for it: the landing page's and the desk's own files never go in the cache.
 * - The pages are kept without their query (?lang=hi), and they are static: the person's answers live in the page's
 *   sessionStorage and never pass through here.
 *
 * Pages: the network first; when it fails (or is slower than NETWORK_WAIT_MS and a copy is kept), the kept copy, and
 * for a page never kept, the kept /start. Static files: the cache first, then the network.
 * Updates: a new worker waits while the old one serves open pages, so nobody is cut off mid-form. The app's next fresh
 * load of /start asks it to take over ('activate'), and the old caches are deleted then.
 */

/** This build's id, from the address the app registered (?v=...). */
const VERSION = (() => {
  const v = new URL(self.location.href).searchParams.get('v') || '';
  return /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : 'dev';
})();
const PREFIX = 'form-mitra-';
const CACHE = PREFIX + VERSION;
/** The app's first page: kept when the worker installs, and opened offline in place of a page never kept. */
const SHELL = '/start';
/** The applicant's pages. The desk lives at an address only the server knows, so it can never be one of these. */
const PAGES = ['/start', '/token', '/print'];
/** Static files, the same for everyone. Fonts are built into /_next/static/media. */
const ASSETS = ['/_next/static/', '/icons/', '/mitra/', '/audio/', '/docs/'];
/** How long a page waits for the network before a kept copy is shown instead. */
const NETWORK_WAIT_MS = 4000;
/** The most files one page may ask to keep at once (message 'keep'). */
const KEEP_MAX = 300;

/**
 * What the worker does with a request: 'page', 'asset' or null (straight to the network, not answered here).
 * `req` is a Request, or anything with url, method, mode, cache and headers.
 */
function route(req) {
  if (req.method !== 'GET') return null;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return null;
  }
  if (url.origin !== self.location.origin) return null;
  if (req.cache === 'no-store') return null;
  if (req.headers && typeof req.headers.has === 'function' && req.headers.has('range')) return null;
  if (req.mode === 'navigate') return PAGES.includes(url.pathname) ? 'page' : null;
  return ASSETS.some((p) => url.pathname.startsWith(p)) ? 'asset' : null;
}

/** True for a page of the applicant's (the one that asked for a file, or sent 'keep'). */
function isAppPage(href) {
  try {
    const url = new URL(href);
    return url.origin === self.location.origin && PAGES.includes(url.pathname);
  } catch {
    return false;
  }
}

/** A response that may be kept: a plain 200 from this site, not redirected, not marked no-store. */
function storable(res) {
  return (
    !!res &&
    res.status === 200 &&
    res.type === 'basic' &&
    !res.redirected &&
    !/no-store/i.test(res.headers.get('cache-control') || '')
  );
}

/** Pages are kept by their path alone: /start?lang=hi is the same static page as /start. */
const pageKey = (pathname) => new URL(pathname, self.location.origin).href;

async function fromAppPage(clientId) {
  if (!clientId) return false;
  const client = await self.clients.get(clientId);
  return !!client && isAppPage(client.url);
}

async function answerPage(event) {
  const path = new URL(event.request.url).pathname;
  const key = pageKey(path);
  const cache = await caches.open(CACHE);
  const network = fetch(event.request);
  // keep a fresh copy whenever the network answers well, even after a kept copy was shown
  event.waitUntil(
    network.then((res) => (storable(res) ? cache.put(key, res.clone()) : undefined)).catch(() => undefined),
  );
  const kept = await cache.match(key, { ignoreVary: true });
  try {
    if (!kept) return await network;
    let timer;
    const slow = new Promise((resolve) => {
      timer = setTimeout(() => resolve(kept), NETWORK_WAIT_MS);
    });
    return await Promise.race([network, slow]).finally(() => clearTimeout(timer));
  } catch {
    if (kept) return kept;
    const shell = path === SHELL ? undefined : await cache.match(pageKey(SHELL), { ignoreVary: true });
    // a page never kept opens the app's first page, with the address to match
    if (shell) return Response.redirect(pageKey(SHELL), 302);
    return Response.error();
  }
}

async function answerAsset(event) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(event.request, { ignoreVary: true });
  if (kept) return kept;
  const res = await fetch(event.request);
  if (storable(res)) {
    const copy = res.clone();
    event.waitUntil(fromAppPage(event.clientId).then((ok) => (ok ? cache.put(event.request, copy) : undefined)).catch(() => undefined));
  }
  return res;
}

/** Keeps the static files a page of the app has already loaded (sent with 'keep'), each checked by route() again. */
async function keepFiles(urls) {
  const cache = await caches.open(CACHE);
  const wanted = urls.slice(0, KEEP_MAX).filter((u) => typeof u === 'string' && route({ url: u, method: 'GET', mode: 'no-cors' }) === 'asset');
  await Promise.all(
    wanted.map(async (u) => {
      if (await cache.match(u, { ignoreVary: true })) return;
      const res = await fetch(u, { credentials: 'same-origin' });
      if (storable(res)) await cache.put(u, res);
    }).map((p) => p.catch(() => undefined)),
  );
}

self.addEventListener('install', (event) => {
  // Keep the first page, so the app opens offline after this one visit. A failure here (offline) leaves the worker
  // working: the page is kept on the next visit instead.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const res = await fetch(SHELL, { cache: 'reload', credentials: 'same-origin' });
      if (storable(res)) await cache.put(pageKey(SHELL), res);
    })().catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  // Old builds' caches go; caches that are not this worker's (another prefix) are left alone.
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)))),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'activate') {
    // sent by a page of the app right after it loaded fresh, so nobody is in the middle of a form there
    event.waitUntil(self.skipWaiting());
  } else if (data.type === 'keep' && Array.isArray(data.urls) && event.source && isAppPage(event.source.url)) {
    event.waitUntil(keepFiles(data.urls).catch(() => undefined));
  }
});

self.addEventListener('fetch', (event) => {
  const kind = route(event.request);
  if (kind === 'page') event.respondWith(answerPage(event));
  else if (kind === 'asset') event.respondWith(answerAsset(event));
  // anything else: no answer here, so the browser goes to the network as if there were no worker
});
