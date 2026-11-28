/** Server-only helpers for the API routes. Audio, transcripts and keys are never logged. */
import { KeyNotSet, UpstreamError } from './adapters/types';
import { readEnv } from './env';

const hits = new Map<string, number[]>();

export function rateLimited(ip: string, limit = readEnv().rateLimitPerMin): boolean {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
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
