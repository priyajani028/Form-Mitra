/**
 * GET /<COUNTER_PATH>/api/entries: the desk's list of kept forms, without their answers, polled every few seconds by
 * app/[desk]/useEntriesPoll.ts. Behind the desk's gate for a signed-in clerk (clerkFrom in lib/desk/server.ts).
 */
import { storeFailure } from '@/lib/adapters/store';
import { toEntrySummary } from '@/lib/desk/entry';
import { clerkFrom, deskJson, OTHER_METHODS, timeParam } from '@/lib/desk/server';
import { timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** A poll may miss a row written a moment before another instance's clock: each one looks back this far, and the page merges by id. */
const OVERLAP_MS = 5_000;

/**
 * The counter's list: every form still kept, newest first, without answers. `from` (optional): only forms sent since then.
 * `since`: only forms changed since then (the last poll's newest change). Answers { entries, now }.
 */
async function get(req: Request): Promise<Response> {
  const clerk = clerkFrom(req);
  if (clerk instanceof Response) return clerk;
  const url = new URL(req.url);
  const since = timeParam(url.searchParams.get('since'));
  const from = timeParam(url.searchParams.get('from'));
  if (since === null || from === null) return deskJson({ error: 'bad_time' }, { status: 400 });
  try {
    const rows = await clerk.store.list({ since: since ? new Date(Date.parse(since) - OVERLAP_MS).toISOString() : undefined, from });
    return deskJson({ entries: rows.map(toEntrySummary), now: new Date().toISOString() });
  } catch (e) {
    return storeFailure(e, deskJson);
  }
}

export const GET = timed('desk/entries', get);
/** The other methods: the same answers as a missing route where there is no desk (lib/desk/server.ts OTHER_METHODS). */
export const { POST, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS;
