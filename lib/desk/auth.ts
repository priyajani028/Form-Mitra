// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { createHash, createHmac, scrypt, timingSafeEqual, type BinaryLike, type ScryptOptions } from 'node:crypto';
import type { Env } from '../env';

/**
 * Sign-in for the counter staff. Server only. counterUsers reads the staff list, verifyLogin checks a name and password,
 * makeSession and readSession write and read the cookie's value, and sessionCookie and clearCookie its Set-Cookie header.
 *
 * A signed-in clerk holds one httpOnly, SameSite=Strict cookie (Secure over https), sent only to the desk's own address
 * (Path=/<COUNTER_PATH>): their name, when it was made and when it ends (12 hours), signed with HMAC-SHA256. The key is
 * COUNTER_SESSION_SECRET, or else derived from COUNTER_USERS, so every server instance agrees on it and changing a
 * password signs everyone out. Only the name is in the cookie. Every check compares in constant time, and every sign-in
 * runs one scrypt whether the name exists or not, so timing does not tell which names are real.
 */

export const COOKIE = 'fm_desk';
export const SESSION_MS = 12 * 60 * 60 * 1000;
const NAME = /^[A-Za-z0-9._-]{1,32}$/;
const SCRYPT: ScryptOptions = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 32;
const MAX_PASSWORD = 256;
/** A scrypt salt in COUNTER_USERS must have at least this many bytes. */
const MIN_SALT_BYTES = 16;
/** A typed name is cut to this length before it is compared (and, at the login route, counted). */
export const MAX_NAME_INPUT = 64;
/** A cookie value longer than this is not one of ours. */
const MAX_COOKIE_CHARS = 512;
/** A cookie may be dated this far in the future (another instance's clock), not more. */
const CLOCK_SKEW_MS = 60_000;
/** A password written in COUNTER_USERS must be at least this long; a shorter one is refused (a scrypt hash is taken as it is). */
export const MIN_PASSWORD = 12;

export type Secret = { kind: 'plain'; digest: Buffer } | { kind: 'scrypt'; salt: Buffer; hash: Buffer };
export interface CounterUser {
  name: string;
  secret: Secret;
}

const sha = (v: string | Buffer) => createHash('sha256').update(v).digest();
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const fromB64url = (s: string): Buffer | null => (/^[A-Za-z0-9_-]+$/.test(s) ? Buffer.from(s, 'base64url') : null);

/**
 * The staff list from COUNTER_USERS. A bad entry is skipped and reported (without its password).
 * COUNTER_USERS="desk1:scrypt:<salt>:<hash>,desk2:<a password of 12 or more characters>": a name, then a scrypt hash of a
 * password (`npm run hash-password` makes it; scrypt N=16384, r=8, p=1, 32 bytes, base64url) or the password itself. A
 * name is letters, digits, dot, dash or underscore; a password may hold anything but a comma, and a written-out one shorter
 * than MIN_PASSWORD is refused. Unset or with no valid entry, the counter does not exist.
 */
export function parseUsers(raw: string): { users: CounterUser[]; problems: string[] } {
  const users: CounterUser[] = [];
  const problems: string[] = [];
  raw.split(',').map((x) => x.trim()).filter(Boolean).forEach((entry, i) => {
    const at = entry.indexOf(':');
    const name = at > 0 ? entry.slice(0, at).trim() : '';
    const pass = at > 0 ? entry.slice(at + 1) : '';
    if (!NAME.test(name)) {
      problems.push(
        `COUNTER_USERS entry ${i + 1}: the name must be 1 to 32 letters, digits, dot, dash or underscore, ` +
          'followed by ":" and the password',
      );
      return;
    }
    if (users.some((u) => u.name === name)) {
      problems.push(`COUNTER_USERS: "${name}" is listed twice; the first one is used`);
      return;
    }
    if (pass.startsWith('scrypt:')) {
      const [, s, h, extra] = pass.split(':');
      const salt = fromB64url(s ?? '');
      const hash = fromB64url(h ?? '');
      if (extra !== undefined || !salt || salt.length < MIN_SALT_BYTES || !hash || hash.length !== KEYLEN) {
        problems.push(`COUNTER_USERS: the scrypt hash for "${name}" is not in the form scrypt:<salt>:<hash>`);
        return;
      }
      users.push({ name, secret: { kind: 'scrypt', salt, hash } });
      return;
    }
    if (!pass) {
      problems.push(`COUNTER_USERS: "${name}" has no password`);
      return;
    }
    if (pass.length < MIN_PASSWORD) {
      problems.push(
        `COUNTER_USERS: the password for "${name}" is shorter than ${MIN_PASSWORD} characters, so "${name}" cannot sign in; ` +
          'use a longer one or a hash (npm run hash-password)',
      );
      return;
    }
    users.push({ name, secret: { kind: 'plain', digest: sha(pass) } });
  });
  return { users, problems };
}

/** The staff who may sign in: the valid entries of COUNTER_USERS. The desk also needs COUNTER_PATH (server.ts deskUsers). */
export function counterUsers(env: Pick<Env, 'counterUsers'>): CounterUser[] {
  return env.counterUsers ? parseUsers(env.counterUsers).users : [];
}

const scryptAsync = (pw: BinaryLike, salt: BinaryLike, len: number) =>
  new Promise<Buffer>((ok, fail) => scrypt(pw, salt, len, SCRYPT, (e, key) => (e ? fail(e) : ok(key))));

/** A scrypt hash of a password, as COUNTER_USERS takes it in place of the password. */
export async function hashPassword(password: string, salt: Buffer): Promise<string> {
  return `scrypt:${b64url(salt)}:${b64url(await scryptAsync(password, salt, KEYLEN))}`;
}

const DUMMY_SALT = sha('form-mitra dummy salt');

/** The user's name when the name and password match, else null. Always one scrypt and constant-time comparisons. */
export async function verifyLogin(users: CounterUser[], name: unknown, password: unknown): Promise<string | null> {
  const n = typeof name === 'string' ? name.trim().slice(0, MAX_NAME_INPUT) : '';
  const pw = typeof password === 'string' ? password.slice(0, MAX_PASSWORD) : '';
  const want = sha(n);
  let match: CounterUser | null = null;
  for (const u of users) if (timingSafeEqual(sha(u.name), want) && !match) match = u;
  const s = match?.secret;
  const derived = await scryptAsync(pw, s?.kind === 'scrypt' ? s.salt : DUMMY_SALT, KEYLEN);
  if (!match || !s || !pw) return null;
  const ok = s.kind === 'scrypt' ? timingSafeEqual(derived, s.hash) : timingSafeEqual(sha(pw), s.digest);
  return ok ? match.name : null;
}

/** The cookie's signing key: COUNTER_SESSION_SECRET, else one derived from COUNTER_USERS (the same on every instance). */
export function sessionKey(env: Pick<Env, 'counterUsers' | 'counterSessionSecret'>): Buffer {
  if (env.counterSessionSecret) return sha(`form-mitra counter session:${env.counterSessionSecret}`);
  return createHmac('sha256', 'form-mitra counter session v1').update(env.counterUsers).digest();
}

const sign = (key: Buffer, payload: string) => createHmac('sha256', key).update(payload).digest();

/** The cookie value for a signed-in user: base64url({u, iat, exp}).signature. */
export function makeSession(user: string, key: Buffer, now = Date.now()): string {
  const payload = b64url(JSON.stringify({ u: user, iat: now, exp: now + SESSION_MS }));
  return `${payload}.${b64url(sign(key, payload))}`;
}

/** The user in a cookie value, if it is ours, unaltered, not expired, and the user is still listed; else null. */
export function readSession(value: string | undefined | null, key: Buffer, users: CounterUser[], now = Date.now()): string | null {
  if (!value || value.length > MAX_COOKIE_CHARS) return null;
  const [payload, sig, extra] = value.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const got = fromB64url(sig);
  const want = sign(key, payload);
  if (!got || got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { u?: unknown; iat?: unknown; exp?: unknown };
    if (typeof j.u !== 'string' || typeof j.iat !== 'number' || typeof j.exp !== 'number') return null;
    if (j.exp <= now || j.iat > now + CLOCK_SKEW_MS || j.exp - j.iat > SESSION_MS) return null;
    return users.some((u) => u.name === j.u) ? j.u : null;
  } catch {
    return null;
  }
}

/**
 * True when the request reached us over https: directly, or through a proxy that says so (X-Forwarded-Proto). The cookie
 * is Secure then, which is every real deployment. On plain http (local dev, a LAN demo) a browser would drop a Secure
 * cookie and the clerk could never sign in, so it is left off there; the password crosses that network in the clear anyway.
 */
export function isHttps(req: Request): boolean {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  if (proto) return proto === 'https';
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** httpOnly, SameSite=Strict, only under the desk's address (`path`, /<COUNTER_PATH>); Secure over https. */
const flags = (maxAgeSec: number, secure: boolean, path: string) => `Path=${path}; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
export const sessionCookie = (value: string, secure: boolean, path: string) => `${COOKIE}=${value}; ${flags(Math.floor(SESSION_MS / 1000), secure, path)}`;
export const clearCookie = (secure: boolean, path: string) => `${COOKIE}=; ${flags(0, secure, path)}`;

/** The value of our cookie in a request's Cookie header. */
export function cookieFrom(header: string | null): string | null {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
  }
  return null;
}
