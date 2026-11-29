import { getAdapters } from '@/lib/adapters';
import type { InterpretContext } from '@/lib/adapters/types';
import { clientIp, errorResponse, rateLimited, timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

const short = (v: unknown, n = 40): string => (typeof v === 'string' ? v.slice(0, n) : '');

async function post(req: Request) {
  if (rateLimited(clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const body = (await req.json()) as { text?: string; ctx?: Record<string, unknown> };
    if (typeof body.text !== 'string' || body.text.length === 0 || body.text.length > 300) return Response.json({ error: 'bad_text' }, { status: 400 });
    const c = body.ctx ?? {};
    const lang = c.lang === 'gu' || c.lang === 'hi' || c.lang === 'en' ? c.lang : 'en';
    const ctx: InterpretContext = {
      lang,
      step: short(c.step),
      awaiting: short(c.awaiting),
      skillId: c.skillId ? short(c.skillId, 60) : null,
      fieldId: c.fieldId ? short(c.fieldId, 60) : null,
    };
    const out = await getAdapters().interpret.interpret(body.text, ctx);
    if (!out) return Response.json({ error: 'vendor' }, { status: 502 });
    return Response.json(out);
  } catch (e) {
    return errorResponse(e);
  }
}

/** Logs route, status and duration only. */
export const POST = timed('interpret', post);
