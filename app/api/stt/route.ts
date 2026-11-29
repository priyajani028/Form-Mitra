import { getAdapters } from '@/lib/adapters';
import { clientIp, errorResponse, rateLimited, timed } from '@/lib/server';
import type { Lang } from '@/lib/types';

export const dynamic = 'force-dynamic';
const MAX_BYTES = 2_000_000;
const ALLOWED = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/mpeg', 'audio/wav', 'audio/x-wav']);

async function post(req: Request) {
  if (rateLimited(clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const form = await req.formData();
    const file = form.get('file');
    const lang = String(form.get('lang') ?? 'en');
    if (!(file instanceof Blob) || file.size === 0) return Response.json({ error: 'bad_audio' }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ error: 'audio_too_large' }, { status: 413 });
    if (!ALLOWED.has(file.type.split(';')[0].trim().toLowerCase())) return Response.json({ error: 'bad_audio_type' }, { status: 415 });
    if (lang !== 'gu' && lang !== 'hi' && lang !== 'en') return Response.json({ error: 'bad_lang' }, { status: 400 });
    const text = await getAdapters().stt.transcribe(file, lang as Lang);
    if (!text) return Response.json({ error: 'no_speech' }, { status: 422 });
    return Response.json({ text });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Logs route, status and duration only. */
export const POST = timed('stt', post);
