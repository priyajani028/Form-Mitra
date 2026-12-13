/**
 * Per-address call counts for the API routes, kept in this server process only (behind several instances, add limits at the
 * proxy too). rateLimited() is the vendor routes' per-minute check; countAndCheck() counts and checks in one step;
 * wouldExceed() with addHit()/dropHit() checks first and counts later, for a call that may turn out not to count. Also the
 * submission ids saved lately, and the caps on sending forms and on the counter desk's sign-in.
 */
// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { readEnv, type RateRoute } from './env';

const MINUTE_MS = 60_000;
/** The most buckets kept: past this, the oldest go first, so a flood of new addresses or names cannot grow memory without end. */
const MAX_KEYS = 20_000;
/** How often, at most, buckets with nothing recent are looked for, once there are many. */
const SWEEP_EVERY_MS = 10_000;
/** A bucket with no hit for this long is forgotten at the next sweep. */
const IDLE_BUCKET_MS = 15 * MINUTE_MS;

const hits = new Map<string, number[]>();

/** The hits for this key in the last `windowMs`, oldest first (expired ones, and any from after a clock step back, dropped). */
function recent(key: string, windowMs: number, now: number): number[] {
  return (hits.get(key) ?? []).filter((t) => t <= now && now - t < windowMs);
}

let lastSweep = 0;

/** Keeps a bucket's hits (most recently used last), and now and then forgets buckets with nothing in the last IDLE_BUCKET_MS. */
function save(key: string, arr: number[], now: number): void {
  hits.delete(key);
  hits.set(key, arr);
  if (hits.size <= MAX_KEYS / 4) return;
  if (now - lastSweep > SWEEP_EVERY_MS || hits.size > MAX_KEYS) {
    lastSweep = now;
    for (const [k, v] of hits) if (!v.some((t) => now - t < IDLE_BUCKET_MS)) hits.delete(k);
  }
  // Still too many (a flood within IDLE_BUCKET_MS): drop the least recently used buckets.
  for (const k of hits.keys()) {
    if (hits.size <= MAX_KEYS) break;
    hits.delete(k);
  }
}

/** Forgets every count. For tests, which share one server process. */
export function resetRateLimits(): void {
  hits.clear();
  seenIds.clear();
}

/**
 * True when this address has made more than `limit` calls to this route in the last minute. Each route has its own bucket
 * (lib/env.ts RATE_LIMIT_DEFAULTS), so the server voice for every line never uses up the model's or the listener's calls.
 */
export function rateLimited(route: RateRoute, ip: string, limit = readEnv().rateLimits[route]): boolean {
  return countAndCheck(route, ip, limit);
}

/**
 * Counts this call, then says whether this key (an address, a name, or '*' for everyone) has made more than `limit` calls
 * in this bucket during the last `windowMs`. Every call counts, refused ones too, so hammering a route keeps it shut.
 */
export function countAndCheck(bucket: string, key: string, limit: number, windowMs = MINUTE_MS): boolean {
  const k = `${bucket}|${key}`;
  const now = Date.now();
  const arr = recent(k, windowMs, now);
  arr.push(now);
  save(k, arr, now);
  return arr.length > limit;
}

/** True when this key already has `limit` or more hits in the window, so one more would exceed it. Records nothing: pair it with addHit. */
export function wouldExceed(bucket: string, key: string, limit: number, windowMs = MINUTE_MS): boolean {
  return recent(`${bucket}|${key}`, windowMs, Date.now()).length >= limit;
}

/** Records one hit for this key, for wouldExceed. Give the same window as wouldExceed, so older hits are dropped and not kept. */
export function addHit(bucket: string, key: string, windowMs = MINUTE_MS): void {
  const k = `${bucket}|${key}`;
  const now = Date.now();
  const arr = recent(k, windowMs, now);
  arr.push(now);
  save(k, arr, now);
}

/** Takes back the latest hit addHit recorded for this key: for a hit that turned out not to count. */
export function dropHit(bucket: string, key: string, windowMs = MINUTE_MS): void {
  const k = `${bucket}|${key}`;
  const now = Date.now();
  const arr = recent(k, windowMs, now);
  arr.pop();
  save(k, arr, now);
}

/** Submission ids this process saved in the last day (rows are purged after 24 hours), newest last; at most MAX_KEYS. */
const seenIds = new Map<string, number>();
const SEEN_MS = 24 * 3_600_000;

/** True when this process already saved this submission id lately: a resend, which the send caps do not count. */
export function seenSubmission(id: string): boolean {
  const t = seenIds.get(id);
  return t !== undefined && Date.now() - t < SEEN_MS;
}

export function rememberSubmission(id: string): void {
  seenIds.delete(id);
  seenIds.set(id, Date.now());
  for (const k of seenIds.keys()) {
    if (seenIds.size <= MAX_KEYS) break;
    seenIds.delete(k);
  }
}

/** Sends per address: a busy centre's tablets may share one address, and each form is sent once or twice. */
export const SUBMIT_PER_MIN = 20;
/**
 * New forms per address in an hour, well below SUBMIT_ALL_PER_HOUR, so one address cannot use up the shared cap and shut
 * everyone out. Resends of a form already saved do not count.
 */
export const SUBMIT_PER_HOUR = 100;
/**
 * New forms from every address together, whatever address they claim: a centre fills a few forms a minute, so these only
 * stop a flood (which would also use up the 9,000 four-digit counter tokens). Only forms that pass the check count, and
 * resends do not.
 */
export const SUBMIT_ALL_PER_MIN = 100;
export const SUBMIT_ALL_PER_HOUR = 1000;
/** Sign-in tries per address in LOGIN_WINDOW_MS, right or wrong. */
export const LOGIN_TRIES = 10;
export const LOGIN_WINDOW_MS = 10 * MINUTE_MS;
/**
 * Wrong passwords for one name, and for all names together, in LOGIN_WINDOW_MS, from any address. Past either, sign-in for
 * that name (or for everyone) waits until the window moves on, right password or not: a 12-character password cannot be
 * guessed at this rate, and rotating addresses does not help.
 */
export const LOGIN_FAILS_PER_NAME = 20;
export const LOGIN_FAILS_ALL = 100;
/** Counter staff calls per address a minute: a poll every 3 seconds is 20, opening and marking forms adds a few. */
export const COUNTER_PER_MIN = 240;
