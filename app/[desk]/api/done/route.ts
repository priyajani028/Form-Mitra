/**
 * POST /<COUNTER_PATH>/api/done: the clerk marks a form done ("Mark done" on the desk, app/[desk]/deskApi.ts). Behind the
 * desk's gate for a signed-in clerk (clerkFrom in lib/desk/server.ts: the desk is on, this is its address, the desk's rate
 * limit, a valid session).
 */
import { storeFailure } from '@/lib/adapters/store';
import { toEntryDetail } from '@/lib/desk/entry';
import { clerkFrom, deskJson, OTHER_METHODS, timeParam } from '@/lib/desk/server';
import { readJson, timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** The longest body taken: { id, updatedAt }. */
const MAX_BODY_BYTES = 512;

/**
 * { id, updatedAt } -> marked done by this clerk, if the form is still the version they saw (`updatedAt`, as opened).
 * Sent again with changes since then: 409 { error: 'changed', entry } with the new version, which the desk shows instead,
 * and nothing is marked. A done form is deleted an hour later, or at its own expiry if that comes first.
 */
async function post(req: Request): Promise<Response> {
  const clerk = clerkFrom(req);
  if (clerk instanceof Response) return clerk;
  const body = await readJson(req, MAX_BODY_BYTES);
  if (!body.ok) return deskJson({ error: 'bad_json' }, { status: 400 });
  const b = (body.value ?? {}) as { id?: unknown; updatedAt?: unknown };
  const id = typeof b.id === 'string' ? b.id : '';
  if (!id) return deskJson({ error: 'bad_id' }, { status: 400 });
  const seen = timeParam(typeof b.updatedAt === 'string' ? b.updatedAt : null);
  if (!seen) return deskJson({ error: 'bad_version' }, { status: 400 });
  try {
    const r = await clerk.store.markDone(id, clerk.user, seen);
    if (r.status === 'gone') return deskJson({ error: 'not_found' }, { status: 404 });
    if (r.status === 'changed') return deskJson({ error: 'changed', entry: toEntryDetail(r.submission) }, { status: 409 });
    return deskJson({ entry: toEntryDetail(r.submission) });
  } catch (e) {
    return storeFailure(e, deskJson);
  }
}

export const POST = timed('desk/done', post);
/** The other methods: the same answers as a missing route where there is no desk (lib/desk/server.ts OTHER_METHODS). */
export const { GET, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS;
