import { clearCookie, isHttps } from '@/lib/counterauth';
import { deskGate, deskJson, OTHER_METHODS } from '@/lib/counter';
import { timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Clears the session cookie. */
async function post(req: Request): Promise<Response> {
  const gate = deskGate(req);
  if (gate instanceof Response) return gate;
  return deskJson({ ok: true }, { headers: { 'Set-Cookie': clearCookie(isHttps(req), gate.path) } });
}

export const POST = timed('desk/logout', post);
/** The other methods: the same answers as a missing route where there is no desk (lib/counter.ts OTHER_METHODS). */
export const { GET, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS;
