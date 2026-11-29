import { getAdapters } from '@/lib/adapters';
import { readEnv } from '@/lib/env';
import { clientIp, errorResponse, rateLimited, timed } from '@/lib/server';
import { findVoice, isPace } from '@/lib/voices';

export const dynamic = 'force-dynamic';

async function post(req: Request) {
  if (rateLimited('say', clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const { text, lang, slow, voice, pace } = (await req.json()) as { text?: string; lang?: string; slow?: boolean; voice?: unknown; pace?: unknown };
    if (typeof text !== 'string' || (lang !== 'gu' && lang !== 'hi' && lang !== 'en')) return Response.json({ error: 'bad_request' }, { status: 400 });
    // A voice must be one of ours; the vendor never sees a string from the browser.
    const v = voice === undefined || voice === null || voice === '' ? undefined : findVoice(voice);
    if (v === null) return Response.json({ error: 'bad_voice' }, { status: 400 });
    if (pace !== undefined && !isPace(pace)) return Response.json({ error: 'bad_pace' }, { status: 400 });
    // No voice picked in the voice sheet: the language's own voice (lib/env.ts ttsSpeakers). A SARVAM_TTS_SPEAKER that is not
    // in the list goes to the vendor as configured, with SARVAM_TTS_MODEL.
    const env = readEnv();
    const id = v?.id ?? findVoice(env.ttsSpeakers[lang])?.id;
    return Response.json(await getAdapters(env).tts.speak(text, lang, !!slow, { voice: id, pace }));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Logs route, status and duration only. */
export const POST = timed('say', post);
