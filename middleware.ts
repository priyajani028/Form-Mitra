import { NextResponse, type NextRequest } from 'next/server';
import { rightHops } from './lib/forwarded';

/** Where the incoming X-Forwarded-For is kept for lib/server.ts clientIp (the same name as FORWARDED_COPY there). */
const FORWARDED_COPY = 'x-fm-forwarded-for';

/** The app's API (/api/...) and the counter desk's (/<COUNTER_PATH>/api/...). */
const API = /^\/(?:[^/]+\/)?api\//;

/**
 * Every API call passes here, the desk's too (the matcher cannot know its secret address, so any /<segment>/api/ passes).
 * - State-changing calls must come from our own pages: if the browser sends an Origin header, its host has to match this
 *   site's host. Same-site calls and non-browser tools without an Origin pass.
 * - X-Forwarded-For is moved to FORWARDED_COPY (replacing any copy the client sent; only its right end, rightHops) and
 *   removed, so Next fills it again with the connection's own address. The rate limits read that address from the right (TRUST_PROXY, lib/server.ts
 *   clientIp): a client can write anything on the left of the header, but not the address it connects from.
 */
export function middleware(req: NextRequest) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && API.test(req.nextUrl.pathname)) {
    const origin = req.headers.get('origin');
    if (origin) {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        /* malformed origin is rejected below */
      }
      const own = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
      if (!host || host !== own) return NextResponse.json({ error: 'bad_origin' }, { status: 403 });
    }
  }
  const headers = new Headers(req.headers);
  headers.delete(FORWARDED_COPY);
  const forwarded = req.headers.get('x-forwarded-for');
  const kept = forwarded ? rightHops(forwarded) : '';
  if (kept) headers.set(FORWARDED_COPY, kept);
  headers.delete('x-forwarded-for');
  headers.delete('x-real-ip');
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ['/api/:path*', '/:desk/api/:path*'] };
