// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import type { Metadata } from 'next';
import { readEnv, type Env } from '../env';
import { getStore, type SubmissionStore } from '../adapters/store';
import { COUNTER_PER_MIN, countAndCheck } from '../rateLimit';
import { clientIp, noStoreJson } from '../server';
import { cookieFrom, counterUsers, readSession, sessionKey, type CounterUser } from './auth';

/**
 * The counter desk's server side. Server only. The desk lives at a secret address, one path segment set in COUNTER_PATH:
 * the page at /<COUNTER_PATH> (app/[desk]/page.tsx: isDeskSegment, deskMetadata, deskUsers), its API under
 * /<COUNTER_PATH>/api (app/[desk]/api/*: deskGate, clerkFrom, deskJson, OTHER_METHODS). It exists only when COUNTER_PATH
 * and COUNTER_USERS are both set. Otherwise, and at any other first segment, every desk route answers the bare 404 Next
 * itself gives a route that is not found: no body, no headers, nothing that says a desk is there. With the desk on, each
 * API answer needs a valid sign-in cookie (auth.ts) and carries noindex and no-store.
 *
 * Names: a sent form is a submission when it is sent and kept (lib/submit, lib/adapters/store), an entry at the desk (entry.ts).
 */

/** A time in a query string or body longer than this is not one. */
const MAX_TIME_CHARS = 40;

/** The answer of a desk route that does not exist: the same bare 404 as Next's own notFound() in a route handler. */
export const bareNotFound = (): Response => new Response(null, { status: 404 });

/** The staff who may sign in at the desk: none unless the desk is on (COUNTER_PATH and valid COUNTER_USERS both set). */
export function deskUsers(env: Pick<Env, 'counterUsers' | 'counterPath'>): CounterUser[] {
  return env.counterPath ? counterUsers(env) : [];
}

/** True when a page segment is the desk's address and the desk is on (app/[desk]/page.tsx). */
export function isDeskSegment(segment: string, env: Pick<Env, 'counterUsers' | 'counterPath'> = readEnv()): boolean {
  return deskUsers(env).length > 0 && segment === env.counterPath;
}

/** The desk page's metadata: a title, noindex and no referrer at the desk; nothing at all anywhere else (app/[desk]/page.tsx). */
export function deskMetadata(segment: string): Metadata {
  if (!isDeskSegment(segment)) return {};
  return {
    title: 'Counter desk',
    robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
    referrer: 'no-referrer',
  };
}

/** The first segment of a request's path ("desk-k7f3q" in /desk-k7f3q/api/entries). */
function firstSegment(req: Request): string {
  const raw = new URL(req.url).pathname.split('/')[1] ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The desk, if it is on and this request came to its address; else the bare 404 to send. */
export function deskGate(req: Request): { env: Env; users: CounterUser[]; path: string } | Response {
  const env = readEnv();
  const users = deskUsers(env);
  if (!users.length || firstSegment(req) !== env.counterPath) return bareNotFound();
  return { env, users, path: `/${env.counterPath}` };
}

/** A method a desk route does not take: the bare 404 where there is no desk, as for any missing path; 405 at the desk. */
function otherMethod(req: Request): Response {
  const gate = deskGate(req);
  return gate instanceof Response ? gate : deskJson({ error: 'method' }, { status: 405 });
}

/**
 * Handlers for every method a desk route does not take (`export const { GET, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS`
 * in a POST route). Every desk route and app/[desk]/api/[...rest] then answer the same set of methods, so neither a 405
 * nor Next's automatic OPTIONS answer can tell a desk route from a missing one.
 */
export const OTHER_METHODS = { GET: otherMethod, POST: otherMethod, PUT: otherMethod, PATCH: otherMethod, DELETE: otherMethod, OPTIONS: otherMethod };

/** A desk API answer: JSON that no browser, proxy or search engine keeps. Only sent with the desk on. */
export function deskJson(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return noStoreJson(body, { ...init, headers });
}

/** The signed-in clerk and the store, or the response to send instead (the bare 404 when there is no desk here, 429, 401). */
export function clerkFrom(req: Request): { user: string; store: SubmissionStore } | Response {
  const gate = deskGate(req);
  if (gate instanceof Response) return gate;
  if (countAndCheck('counter', clientIp(req), COUNTER_PER_MIN)) return deskJson({ error: 'rate_limited' }, { status: 429 });
  const user = readSession(cookieFrom(req.headers.get('cookie')), sessionKey(gate.env), gate.users);
  if (!user) return deskJson({ error: 'signin' }, { status: 401 });
  return { user, store: getStore(gate.env) };
}

/** An ISO time from a query string, or undefined; null when one was given but is not a time. */
export function timeParam(v: string | null): string | undefined | null {
  if (v === null || v === '') return undefined;
  const t = v.length <= MAX_TIME_CHARS ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
