/**
 * POST /api/say: one line in the server voice.
 * Request JSON: { text, lang, slow?, voice?, pace? }, where `voice` is an id from lib/voices.json (none: the language's
 * default voice) and `pace` is normal or slower.
 * Answers { audio, mime }, the audio in base64; or { error }: rate_limited (429), bad_request, bad_voice or bad_pace (400),
 * or what errorResponse makes of a body that is not JSON, a missing key or a vendor failure.
 */
import { getAdapters } from '@/lib/adapters';
import { readEnv } from '@/lib/env';
import { isLang } from '@/lib/i18n';
import { rateLimited } from '@/lib/rateLimit';
import { clientIp, errorResponse, timed } from '@/lib/server';
import { findVoice, isPace } from '@/lib/voiceCatalog';

export const dynamic = 'force-dynamic';

async function post(req: Request) {
  if (rateLimited('say', clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const { text, lang, slow, voice, pace } = (await req.json()) as { text?: string; lang?: string; slow?: boolean; voice?: unknown; pace?: unknown };
    if (typeof text !== 'string' || !isLang(lang)) return Response.json({ error: 'bad_request' }, { status: 400 });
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
