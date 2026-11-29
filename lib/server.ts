/** Server-only helpers for the API routes. Audio, transcripts and keys are never logged. */
import { KeyNotSet, UpstreamError } from './adapters/types';
import { readEnv, type RateRoute } from './env';

const hits = new Map<string, number[]>();

/**
 * True when this address has made more than `limit` calls to this route in the last minute. Each route has its own bucket
 * (lib/env.ts RATE_LIMIT_DEFAULTS), so the server voice for every line never uses up the model's or the listener's calls.
 */
export function rateLimited(route: RateRoute, ip: string, limit = readEnv().rateLimits[route]): boolean {
  const key = `${route}|${ip}`;
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > limit;
}

export function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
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
