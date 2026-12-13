/**
 * Server-only helpers for the API routes: JSON answers (noStoreJson, readJson), the client's address (clientIp), error
 * answers (noKey, errorResponse) and the one log line per call (timed). The rate limits are in lib/rateLimit.ts. Audio,
 * transcripts and keys are never logged.
 */
// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { KeyNotSet, UpstreamError } from './adapters/types';
import { readEnv } from './env';
import { FORWARDED_COPY, HOP_MAX_CHARS } from './forwarded';

// TEMP re-export: callers move in the cross-area pass
export {
  addHit, COUNTER_PER_MIN, dropHit, LOGIN_FAILS_ALL, LOGIN_FAILS_PER_NAME, LOGIN_TRIES, LOGIN_WINDOW_MS, rememberSubmission, resetRateLimits,
  seenSubmission, SUBMIT_ALL_PER_HOUR, SUBMIT_ALL_PER_MIN, SUBMIT_PER_HOUR, SUBMIT_PER_MIN, countAndCheck as overLimit, wouldExceed as isOver,
} from './rateLimit';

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
  return chain[Math.max(0, chain.length - 1 - trust)].slice(0, HOP_MAX_CHARS);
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
