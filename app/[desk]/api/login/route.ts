/**
 * POST /<COUNTER_PATH>/api/login: a clerk signs in on the desk's sign-in screen (app/[desk]/SignIn.tsx) and gets a session
 * cookie. Behind deskGate (lib/desk/server.ts: the desk is on and this is its address); the names, passwords and cookie
 * are in lib/desk/auth.ts, the limits on guessing in lib/rateLimit.ts.
 */
import { isHttps, makeSession, MAX_NAME_INPUT, sessionCookie, sessionKey, verifyLogin } from '@/lib/desk/auth';
import { deskGate, deskJson, OTHER_METHODS } from '@/lib/desk/server';
import { addHit, countAndCheck, LOGIN_FAILS_ALL, LOGIN_FAILS_PER_NAME, LOGIN_TRIES, LOGIN_WINDOW_MS, wouldExceed } from '@/lib/rateLimit';
import { clientIp, readJson, timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** The longest body taken: { user, password } (a password is at most 256 characters). */
const MAX_BODY_BYTES = 2048;

/** The name a try is counted under: trimmed and lower-cased, so "Desk1 " and "desk1" share one count. */
const nameKey = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase().slice(0, MAX_NAME_INPUT) : '');

/**
 * { user, password } -> a signed, httpOnly session cookie for the desk's address. Three limits, all in LOGIN_WINDOW_MS:
 * LOGIN_TRIES per address (right or wrong), and LOGIN_FAILS_PER_NAME wrong passwords for one name and LOGIN_FAILS_ALL for
 * all names together, from any address, so changing the address does not buy more guesses.
 */
async function post(req: Request): Promise<Response> {
  const gate = deskGate(req);
  if (gate instanceof Response) return gate;
  const busy = () => deskJson({ error: 'rate_limited' }, { status: 429 });
  if (countAndCheck('login', clientIp(req), LOGIN_TRIES, LOGIN_WINDOW_MS)) return busy();
  if (wouldExceed('login-fail', '*', LOGIN_FAILS_ALL, LOGIN_WINDOW_MS)) return busy();
  const body = await readJson(req, MAX_BODY_BYTES);
  if (!body.ok) return deskJson({ error: 'bad_json' }, { status: 400 });
  const b = (body.value ?? {}) as { user?: unknown; password?: unknown };
  const name = nameKey(b.user);
  if (wouldExceed('login-fail-name', name, LOGIN_FAILS_PER_NAME, LOGIN_WINDOW_MS)) return busy();
  const user = await verifyLogin(gate.users, b.user, b.password);
  if (!user) {
    addHit('login-fail', '*', LOGIN_WINDOW_MS);
    addHit('login-fail-name', name, LOGIN_WINDOW_MS);
    return deskJson({ error: 'bad_login' }, { status: 401 });
  }
  return deskJson({ user }, { headers: { 'Set-Cookie': sessionCookie(makeSession(user, sessionKey(gate.env)), isHttps(req), gate.path) } });
}

export const POST = timed('desk/login', post);
/** The other methods: the same answers as a missing route where there is no desk (lib/desk/server.ts OTHER_METHODS). */
export const { GET, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS;
