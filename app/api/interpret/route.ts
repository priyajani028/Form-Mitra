import { getAdapters } from '@/lib/adapters';
import type { InterpretContext, ModelUsage } from '@/lib/adapters/types';
import { clientIp, errorResponse, rateLimited, timed } from '@/lib/server';
import { keypadOnly, longNumbersAllowed, maskPrivateNumbers } from '@/lib/privacy';
import { catalogueEntry, getSkill } from '@/lib/skills';

export const dynamic = 'force-dynamic';

const short = (v: unknown, n = 40): string => (typeof v === 'string' ? v.slice(0, n) : '');

/** Token counts and the model only (never the prompt or the answer), so caching can be checked in the server log. Silent under tests. */
function logUsage(u: ModelUsage | undefined): void {
  if (!u || process.env.NODE_ENV === 'test') return;
  console.info(`[llm]${u.model ? ` model=${u.model}` : ''} in=${u.input} out=${u.output} cache_read=${u.cacheRead} cache_write=${u.cacheWrite}`);
}

async function post(req: Request) {
  if (rateLimited('interpret', clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const body = (await req.json()) as { text?: string; ctx?: Record<string, unknown> };
    if (typeof body.text !== 'string' || body.text.length === 0 || body.text.length > 300) return Response.json({ error: 'bad_text' }, { status: 400 });
    const c = body.ctx ?? {};
    const lang = c.lang === 'gu' || c.lang === 'hi' || c.lang === 'en' ? c.lang : 'en';
    const skillId = c.skillId ? short(c.skillId, 60) : null;
    const fieldId = c.fieldId ? short(c.fieldId, 60) : null;
    const awaiting = short(c.awaiting);
    const skill = getSkill(skillId);
    const field = skill?.fields.find((f) => f.id === fieldId) ?? null;
    // Ids only reach the instruction once they are checked against the packs; free text never does.
    const gateId = typeof c.gateId === 'string' && skill?.gates.some((g) => g.id === c.gateId) ? c.gateId : null;
    const choices = Array.isArray(c.choices) ? c.choices.filter((x): x is string => typeof x === 'string' && !!catalogueEntry(x)).slice(0, 3) : [];
    // The value read back is data for the turn, like the sentence: masked here too, and never a keypad-only number. A field
    // that takes long numbers (a tenement number) keeps them, as in the browser; Aadhaar- and mobile-shaped ones are still hidden.
    const readback =
      awaiting === 'confirm' && typeof c.readback === 'string' && c.readback && !keypadOnly(field)
        ? maskPrivateNumbers(c.readback.slice(0, 80), { allowLong: longNumbersAllowed(skillId, fieldId) }).text
        : undefined;
    const ctx: InterpretContext = { lang, step: short(c.step), awaiting, skillId, fieldId, gateId, readback, choices };
    // The browser already hides Aadhaar- and mobile-shaped numbers; hiding them again here means a model never sees one (D9).
    // Whether the asked field takes long numbers comes from the skill pack, never from a flag in the request.
    const allowLong = ctx.awaiting === 'value' && longNumbersAllowed(ctx.skillId, ctx.fieldId);
    const out = await getAdapters().interpret.interpret(maskPrivateNumbers(body.text, { allowLong }).text, ctx);
    if (!out) return Response.json({ error: 'vendor' }, { status: 502 });
    const { usage, ...result } = out;
    logUsage(usage);
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}

/** Logs route, status and duration only, plus the model's token counts. */
export const POST = timed('interpret', post);
