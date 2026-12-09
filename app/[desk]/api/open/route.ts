import { clerkFrom, deskJson, detail, storeFailure, OTHER_METHODS } from '@/lib/counter';
import { readJson, timed } from '@/lib/server';
import { TOKEN_RE } from '@/lib/submission';

export const dynamic = 'force-dynamic';

/**
 * { token } or { id } -> the whole form. Opening it marks a new form as seen by this clerk. With `peek: true` (the desk
 * refreshing a form already open, after it was sent again) nothing is marked: the clerk has not looked at it yet.
 */
async function post(req: Request): Promise<Response> {
  const c = clerkFrom(req);
  if (c instanceof Response) return c;
  const body = await readJson(req, 512);
  if (!body.ok) return deskJson({ error: 'bad_json' }, { status: 400 });
  const b = (body.value ?? {}) as { token?: unknown; id?: unknown; peek?: unknown };
  const token = typeof b.token === 'string' ? b.token.trim() : '';
  const id = typeof b.id === 'string' ? b.id : '';
  if (!(token && TOKEN_RE.test(token)) && !id) return deskJson({ error: 'bad_token' }, { status: 400 });
  try {
    const found = token ? await c.store.byToken(token) : await c.store.byId(id);
    if (!found) return deskJson({ error: 'not_found' }, { status: 404 });
    if (b.peek === true) return deskJson({ entry: detail(found) });
    const seen = await c.store.markSeen(found.id, c.user);
    return seen ? deskJson({ entry: detail(seen) }) : deskJson({ error: 'not_found' }, { status: 404 });
  } catch (e) {
    return storeFailure(e, deskJson);
  }
}

export const POST = timed('desk/open', post);
/** The other methods: the same answers as a missing route where there is no desk (lib/counter.ts OTHER_METHODS). */
export const { GET, PUT, PATCH, DELETE, OPTIONS } = OTHER_METHODS;
