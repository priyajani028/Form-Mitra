/**
 * POST /<COUNTER_PATH>/api/open: one whole form, by the token the person says at the counter or by its id in the list
 * (app/[desk]/deskApi.ts). Behind the desk's gate for a signed-in clerk (clerkFrom in lib/desk/server.ts).
 */
import { storeFailure } from '@/lib/adapters/store';
import { toEntryDetail } from '@/lib/desk/entry';
import { clerkFrom, deskJson, OTHER_METHODS } from '@/lib/desk/server';
import { readJson, timed } from '@/lib/server';
import { TOKEN_RE } from '@/lib/submit';

export const dynamic = 'force-dynamic';

/** The longest body taken: { token } or { id }, with { peek }. */
const MAX_BODY_BYTES = 512;

/**
 * { token } or { id } -> the whole form. Opening it marks a new form as seen by this clerk. With `peek: true` (the desk
 * refreshing a form already open, after it was sent again) nothing is marked: the clerk has not looked at it yet.
 */
async function post(req: Request): Promise<Response> {
  const clerk = clerkFrom(req);
  if (clerk instanceof Response) return clerk;
  const body = await readJson(req, MAX_BODY_BYTES);
  if (!body.ok) return deskJson({ error: 'bad_json' }, { status: 400 });
  const b = (body.value ?? {}) as { token?: unknown; id?: unknown; peek?: unknown };
  const token = typeof b.token === 'string' ? b.token.trim() : '';
  const id = typeof b.id === 'string' ? b.id : '';
  if (!(token && TOKEN_RE.test(token)) && !id) return deskJson({ error: 'bad_token' }, { status: 400 });
  try {
    const found = token ? await clerk.store.byToken(token) : await clerk.store.byId(id);
    if (!found) return deskJson({ error: 'not_found' }, { status: 404 });
    if (b.peek === true) return deskJson({ entry: toEntryDetail(found) });
    const seen = await clerk.store.markSeen(found.id, clerk.user);
    return seen ? deskJson({ entry: toEntryDetail(seen) }) : deskJson({ error: 'not_found' }, { status: 404 });
  } catch (e) {
    return storeFailure(e, deskJson);
  }
}

export const POST = timed('desk/open', post);
/** The other methods: the same answers as a missing route where there is no desk (lib/desk/server.ts OTHER_METHODS). */
export const { GET, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS;
