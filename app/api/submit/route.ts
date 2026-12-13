/**
 * POST /api/submit: keeps a confirmed form for the counter and answers its four-digit token. The token screen sends it
 * (lib/submit/send.ts sendSession). post() below takes, in order: a per-address limit, the body checked again
 * (lib/submit/check.ts checkSubmission), the per-address and shared caps for a new form (lib/rateLimit.ts), then the save
 * in the store (lib/adapters/store/, encrypted at rest). Answers { token, updated } (201 for a new form, 200 for one sent
 * again), or { error }: rate_limited or busy (429), too_large (413), bad_json (400, or 415 when not sent as JSON), the
 * check's reason (400), or store_unavailable (503).
 */
import { getStore, storeFailure } from '@/lib/adapters/store';
import { readEnv } from '@/lib/env';
import {
  addHit, countAndCheck, dropHit, rememberSubmission, seenSubmission, SUBMIT_ALL_PER_HOUR, SUBMIT_ALL_PER_MIN, SUBMIT_PER_HOUR, SUBMIT_PER_MIN,
  wouldExceed,
} from '@/lib/rateLimit';
import { clientIp, noStoreJson, readJson, timed } from '@/lib/server';
import { checkSubmission, MAX_BODY_BYTES } from '@/lib/submit';

export const dynamic = 'force-dynamic';

const MINUTE = 60_000;
const HOUR = 3_600_000;

/**
 * A confirmed form, sent from the token screen. Rate-limited per address (SUBMIT_PER_MIN, every call), and for new forms
 * that pass the check, per address (SUBMIT_PER_HOUR) and for all addresses together (SUBMIT_ALL_PER_MIN, SUBMIT_ALL_PER_HOUR).
 * A resend of a form already saved does not count against those three, and is not refused by them. Past the shared caps
 * the answer is { error: 'busy' } (the service is busy), not 'rate_limited' (too many from this address). Behind the origin
 * check (middleware.ts). The body is checked again here (lib/submit/check.ts checkSubmission): the browser is never trusted.
 * Answers { token, updated }: the four-digit token the person tells the counter, and whether an earlier send of this form
 * took changed answers. The log line is route, status and duration only (timed); nothing of the form is logged.
 */
async function post(req: Request): Promise<Response> {
  const ip = clientIp(req);
  if (countAndCheck('submit', ip, SUBMIT_PER_MIN)) return noStoreJson({ error: 'rate_limited' }, { status: 429 });
  const body = await readJson(req, MAX_BODY_BYTES);
  if (!body.ok) return noStoreJson({ error: body.status === 413 ? 'too_large' : 'bad_json' }, { status: body.status });
  const checked = checkSubmission(body.value);
  if (!checked.ok) return noStoreJson({ error: checked.error }, { status: 400 });
  const id = checked.value.submissionId;
  const fresh = !seenSubmission(id);
  // Counted before the save, so sends at the same moment cannot all slip under a cap; taken back if no new form was saved.
  const counts: [string, string, number][] = [['submit-hour', ip, HOUR], ['submit-all', '*', MINUTE], ['submit-all-hour', '*', HOUR]];
  if (fresh) {
    if (wouldExceed('submit-hour', ip, SUBMIT_PER_HOUR, HOUR)) return noStoreJson({ error: 'rate_limited' }, { status: 429 });
    if (wouldExceed('submit-all', '*', SUBMIT_ALL_PER_MIN) || wouldExceed('submit-all-hour', '*', SUBMIT_ALL_PER_HOUR, HOUR)) {
      return noStoreJson({ error: 'busy' }, { status: 429 });
    }
    for (const [b, k, w] of counts) addHit(b, k, w);
  }
  let created = false;
  try {
    const r = await getStore(readEnv()).submit(checked.value);
    created = r.created;
    rememberSubmission(id);
    return noStoreJson({ token: r.submission.token, updated: r.updated }, { status: r.created ? 201 : 200 });
  } catch (e) {
    return storeFailure(e);
  } finally {
    if (fresh && !created) for (const [b, k, w] of counts) dropHit(b, k, w);
  }
}

export const POST = timed('submit', post);
