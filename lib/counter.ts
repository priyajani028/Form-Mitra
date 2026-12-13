// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import type { Metadata } from 'next';
import { readEnv, type Env } from './env';
import { cookieFrom, counterUsers, readSession, sessionKey, type CounterUser } from './counterauth';
import { getStore, StoreError, type Submission, type SubmissionStore } from './adapters/store';
import { paperCounts } from './submission';
import { clientIp, COUNTER_PER_MIN, noStoreJson, overLimit } from './server';

/**
 * Shared by the counter desk's API routes (app/[desk]/api/*). Server only. The desk lives at a secret address, one path
 * segment set in COUNTER_PATH: the page at /<COUNTER_PATH>, its API under /<COUNTER_PATH>/api. It exists only when
 * COUNTER_PATH and COUNTER_USERS are both set. Otherwise, and at any other first segment, every desk route answers the
 * bare 404 Next itself gives a route that is not found: no body, no headers, nothing that says a desk is there.
 * With the desk on, each API answer needs a valid sign-in cookie (lib/counterauth.ts) and carries noindex and no-store.
 */

/** The answer of a desk route that does not exist: the same bare 404 as Next's own notFound() in a route handler. */
export const missing = (): Response => new Response(null, { status: 404 });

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
export function firstSegment(req: Request): string {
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
  if (!users.length || firstSegment(req) !== env.counterPath) return missing();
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
  if (overLimit('counter', clientIp(req), COUNTER_PER_MIN)) return deskJson({ error: 'rate_limited' }, { status: 429 });
  const user = readSession(cookieFrom(req.headers.get('cookie')), sessionKey(gate.env), gate.users);
  if (!user) return deskJson({ error: 'signin' }, { status: 401 });
  return { user, store: getStore(gate.env) };
}

/** A store failure as a response: 503, and one log line with its code only, never a value. The desk routes pass deskJson. */
export function storeFailure(e: unknown, reply: (body: unknown, init?: ResponseInit) => Response = noStoreJson): Response {
  const code = e instanceof StoreError ? e.code : 'failed';
  if (process.env.NODE_ENV !== 'test') console.error(`[store] ${code}${e instanceof StoreError && e.status ? ` ${e.status}` : ''}`);
  return reply({ error: 'store_unavailable', code }, { status: 503 });
}

/**
 * One line of the counter's list: no answers, only what the list shows. Only the desk's signed-in routes build it, from
 * forms the store decrypted for them. `unreadable` (only when true): the form could not be decrypted; its form, language
 * and papers are then empty, and the desk says it cannot be opened.
 */
export function summary(s: Submission) {
  return {
    id: s.id,
    token: s.token,
    skillId: s.skillId,
    lang: s.lang,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    resubmitted: s.resubmitted,
    handledBy: s.handledBy,
    papers: paperCounts(s.papers),
    ...(s.unreadable ? { unreadable: true as const } : {}),
  };
}
export type EntrySummary = ReturnType<typeof summary>;

/** The whole form, for the detail view. */
export function detail(s: Submission) {
  return { ...summary(s), answers: s.answers, papers: s.papers, seenAt: s.seenAt, doneAt: s.doneAt, expiresAt: s.expiresAt };
}
export type EntryDetail = ReturnType<typeof detail>;

/** An ISO time from a query string, or undefined; null when one was given but is not a time. */
export function timeParam(v: string | null): string | undefined | null {
  if (v === null || v === '') return undefined;
  const t = v.length <= 40 ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
