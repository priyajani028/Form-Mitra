import 'server-only';
import type { Env } from '../../env';

/**
 * The rules both stores keep the same way: how long a form stays, how long a list may be, and how times compare.
 * Rows live until `expires_at` (SUBMISSION_TTL_HOURS after the last send, or DONE_KEEP_MS after the counter marks one done).
 * Every query skips expired rows. Expired rows are deleted when the counter lists or opens forms (at most once a minute per
 * process), and by the database's own pg_cron job where it is on (supabase/migrations). Saving a form never waits for that.
 */

const HOUR_MS = 3_600_000;

/** A done form stays for the counter this long (to reopen or print it again), then goes, even if its TTL is longer. */
export const DONE_KEEP_MS = 60 * 60 * 1000;
export const LIST_MAX = 300;

/** How long a sent form is kept after its last send: SUBMISSION_TTL_HOURS. */
export const ttlMs = (env: Pick<Env, 'submissionTtlHours'>) => env.submissionTtlHours * HOUR_MS;
export const iso = (d: Date) => d.toISOString();
export const earlier = (a: string, b: string) => (Date.parse(a) <= Date.parse(b) ? a : b);
/** The same moment to the millisecond (the database keeps microseconds; the app's times have milliseconds). */
export const sameTime = (a: string, b: string) => Math.floor(Date.parse(a)) === Math.floor(Date.parse(b));
