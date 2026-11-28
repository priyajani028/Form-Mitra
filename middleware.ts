import { NextResponse, type NextRequest } from 'next/server';

/**
 * State-changing API calls must come from our own pages: if the browser sends an Origin header,
 * its host has to match this site's host. Same-site calls and non-browser tools without an Origin pass.
 */
export function middleware(req: NextRequest) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.nextUrl.pathname.startsWith('/api/')) {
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
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
