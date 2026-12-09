/** Server-only helpers for the API routes. Audio, transcripts and keys are never logged. */
import { KeyNotSet, UpstreamError } from './adapters/types';
import { readEnv, type RateRoute } from './env';

const hits = new Map<string, number[]>();
/** The most buckets kept: past this, the oldest go first, so a flood of new addresses or names cannot grow memory without end. */
const MAX_KEYS = 20_000;

/** The hits for this key in the last `windowMs`, oldest first (expired ones, and any from after a clock step back, dropped). */
function recent(key: string, windowMs: number, now: number): number[] {
  return (hits.get(key) ?? []).filter((t) => t <= now && now - t < windowMs);
}

let lastSweep = 0;

/** Keeps a bucket's hits (most recently used last), and now and then forgets buckets with nothing in the last 15 minutes. */
function save(key: string, arr: number[], now: number): void {
  hits.delete(key);
  hits.set(key, arr);
  if (hits.size <= MAX_KEYS / 4) return;
  if (now - lastSweep > 10_000 || hits.size > MAX_KEYS) {
    lastSweep = now;
    for (const [k, v] of hits) if (!v.some((t) => now - t < 15 * 60_000)) hits.delete(k);
  }
  // Still too many (a flood within 15 minutes): drop the least recently used buckets.
  for (const k of hits.keys()) {
    if (hits.size <= MAX_KEYS) break;
    hits.delete(k);
  }
}

/** Forgets every count. For tests, which share one server process. */
export function resetRateLimits(): void {
  hits.clear();
  seenIds.clear();
}

/**
 * True when this address has made more than `limit` calls to this route in the last minute. Each route has its own bucket
 * (lib/env.ts RATE_LIMIT_DEFAULTS), so the server voice for every line never uses up the model's or the listener's calls.
 */
export function rateLimited(route: RateRoute, ip: string, limit = readEnv().rateLimits[route]): boolean {
  return overLimit(route, ip, limit);
}

/**
 * True when this key (an address, a name, or '*' for everyone) has made more than `limit` calls in this bucket during the
 * last `windowMs`. Every call counts, refused ones too, so hammering a route keeps it shut. Kept in this server process only.
 */
export function overLimit(bucket: string, key: string, limit: number, windowMs = 60_000): boolean {
  const k = `${bucket}|${key}`;
  const now = Date.now();
  const arr = recent(k, windowMs, now);
  arr.push(now);
  save(k, arr, now);
  return arr.length > limit;
}

/** True when this key already has `limit` or more hits in the window. Records nothing: pair it with addHit. */
export function isOver(bucket: string, key: string, limit: number, windowMs = 60_000): boolean {
  return recent(`${bucket}|${key}`, windowMs, Date.now()).length >= limit;
}

/** Records one hit for this key, for isOver. Give the same window as isOver, so older hits are dropped and not kept. */
export function addHit(bucket: string, key: string, windowMs = 60_000): void {
  const k = `${bucket}|${key}`;
  const now = Date.now();
  const arr = recent(k, windowMs, now);
  arr.push(now);
  save(k, arr, now);
}

/** Takes back the latest hit addHit recorded for this key: for a hit that turned out not to count. */
export function dropHit(bucket: string, key: string, windowMs = 60_000): void {
  const k = `${bucket}|${key}`;
  const now = Date.now();
  const arr = recent(k, windowMs, now);
  arr.pop();
  save(k, arr, now);
}

/** Submission ids this process saved in the last day (rows are purged after 24 hours), newest last; at most MAX_KEYS. */
const seenIds = new Map<string, number>();
const SEEN_MS = 24 * 3_600_000;

/** True when this process already saved this submission id lately: a resend, which the send caps do not count. */
export function seenSubmission(id: string): boolean {
  const t = seenIds.get(id);
  return t !== undefined && Date.now() - t < SEEN_MS;
}

export function rememberSubmission(id: string): void {
  seenIds.delete(id);
  seenIds.set(id, Date.now());
  for (const k of seenIds.keys()) {
    if (seenIds.size <= MAX_KEYS) break;
    seenIds.delete(k);
  }
}

/** Sends per address: a busy centre's tablets may share one address, and each form is sent once or twice. */
export const SUBMIT_PER_MIN = 20;
/**
 * New forms per address in an hour, well below SUBMIT_ALL_PER_HOUR, so one address cannot use up the shared cap and shut
 * everyone out. Resends of a form already saved do not count.
 */
export const SUBMIT_PER_HOUR = 100;
/**
 * New forms from every address together, whatever address they claim: a centre fills a few forms a minute, so these only
 * stop a flood (which would also use up the 9,000 tokens). Only forms that pass the check count, and resends do not.
 */
export const SUBMIT_ALL_PER_MIN = 100;
export const SUBMIT_ALL_PER_HOUR = 1000;
/** Sign-in tries per address in LOGIN_WINDOW_MS, right or wrong. */
export const LOGIN_TRIES = 10;
export const LOGIN_WINDOW_MS = 10 * 60_000;
/**
 * Wrong passwords for one name, and for all names together, in LOGIN_WINDOW_MS, from any address. Past either, sign-in for
 * that name (or for everyone) waits until the window moves on, right password or not: a 12-character password cannot be
 * guessed at this rate, and rotating addresses does not help.
 */
export const LOGIN_FAILS_PER_NAME = 20;
export const LOGIN_FAILS_ALL = 100;
/** Counter staff calls per address a minute: a poll every 3 seconds is 20, opening and marking forms adds a few. */
export const COUNTER_PER_MIN = 240;

/** A JSON answer the browser and any proxy must not keep: forms and sign-ins hold personal data. */
export function noStoreJson(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('Cache-Control', 'no-store');
  return Response.json(body, { ...init, headers });
}

/**
 * Reads a JSON body of at most `max` bytes. Null when it is longer, not JSON, or not sent as JSON. The length is checked
 * on the bytes, before parsing, whatever Content-Length says.
 */
export async function readJson(req: Request, max: number): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415 }> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return { ok: false, status: 415 };
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) return { ok: false, status: 413 };
  // Read as a stream and stop at the limit, so an oversized body is never held in memory whole.
  const reader = req.body?.getReader();
  if (!reader) return { ok: false, status: 400 };
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    const all = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) (all.set(c, at), (at += c.byteLength));
    return { ok: true, value: JSON.parse(new TextDecoder().decode(all)) as unknown };
  } catch {
    return { ok: false, status: 400 };
  }
}

/** Where middleware.ts keeps the X-Forwarded-For the request arrived with (it overwrites any copy a client sent). */
export const FORWARDED_COPY = 'x-fm-forwarded-for';

const hops = (v: string | null): string[] => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/**
 * The address the rate limits count, read from the right so a client cannot choose it.
 *
 * middleware.ts copies the incoming X-Forwarded-For to FORWARDED_COPY and removes it; Next then fills X-Forwarded-For with
 * the connection's own address (checked on `next start` and the standalone server). The chain is the copy's entries, then
 * that address. With TRUST_PROXY=0 (no proxy) the connection's address is the client. With N proxies, each appends the
 * address it saw, so the client is N hops left of the connection's address; with fewer entries than that, the leftmost.
 */
export function clientIp(req: Request, trust = readEnv().trustProxy): string {
  const chain = [...hops(req.headers.get(FORWARDED_COPY)), ...hops(req.headers.get('x-forwarded-for'))];
  if (!chain.length) return 'local';
  return chain[Math.max(0, chain.length - 1 - trust)].slice(0, 64);
}

export const noKey = (what: string) =>
  Response.json({ error: 'key_not_set', message: `${what} key not set. Using the browser instead.` }, { status: 501 });

/** Maps an adapter error to a response. Messages carry no user content. */
export function errorResponse(e: unknown): Response {
  if (e instanceof KeyNotSet) return noKey(e.what);
  if (e instanceof UpstreamError) {
    // Status and the vendor's own explanation of the request only: never audio, transcripts or keys.
    console.error('upstream failed:', e.message, e.code, e.vendorStatus ?? '', e.detail ?? '');
    return Response.json({ error: e.code }, { status: e.status });
  }
  return Response.json({ error: 'failed' }, { status: 502 });
}

/**
 * Wraps a route handler so each call logs one line: route, status and duration. Nothing else is logged:
 * no body, no headers, no address. Silent under tests.
 */
export function timed(
  route: string,
  handler: (req: Request) => Promise<Response>,
  log: (line: string) => void = (line) => {
    if (process.env.NODE_ENV !== 'test') console.info(line);
  },
): (req: Request) => Promise<Response> {
  return async (req) => {
    const t0 = performance.now();
    let status = 500;
    try {
      const res = await handler(req);
      status = res.status;
      return res;
    } finally {
      log(`[api] ${route} ${status} ${Math.round(performance.now() - t0)}ms`);
    }
  };
}
