import { getAdapters } from '@/lib/adapters';
import { isLang } from '@/lib/i18n';
import { rateLimited } from '@/lib/rateLimit';
import { clientIp, errorResponse, timed } from '@/lib/server';
import { longNumbersAllowed, maskPrivateNumbers } from '@/lib/privacy';

export const dynamic = 'force-dynamic';
const MAX_BYTES = 2_000_000;
const ALLOWED = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/mpeg', 'audio/wav', 'audio/x-wav']);
/** The longest skill or field id read from the form. */
const ID_MAX_CHARS = 60;

/**
 * POST /api/stt: the words of one recorded turn.
 * Request: multipart form data with `file` (the clip, at most MAX_BYTES, one of the ALLOWED types), `lang` (gu, hi or en;
 * en when missing), and optionally `skillId` and `fieldId`, the field being asked.
 * Answers { text }, with Aadhaar- and mobile-shaped numbers hidden; or { error }: rate_limited (429), bad_audio (400),
 * audio_too_large (413), bad_audio_type (415), bad_lang (400), no_speech (422), or what errorResponse makes of a missing
 * key or a vendor failure.
 */
async function post(req: Request) {
  if (rateLimited('stt', clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const form = await req.formData();
    const file = form.get('file');
    const lang = String(form.get('lang') ?? 'en');
    if (!(file instanceof Blob) || file.size === 0) return Response.json({ error: 'bad_audio' }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ error: 'audio_too_large' }, { status: 413 });
    if (!ALLOWED.has(file.type.split(';')[0].trim().toLowerCase())) return Response.json({ error: 'bad_audio_type' }, { status: 415 });
    if (!isLang(lang)) return Response.json({ error: 'bad_lang' }, { status: 400 });
    const text = await getAdapters().stt.transcribe(file, lang);
    if (!text) return Response.json({ error: 'no_speech' }, { status: 422 });
    // A spoken Aadhaar or mobile number is hidden before the transcript leaves the server. The browser sees the mask and explains.
    // The browser says which field is being asked; whether it takes long numbers is looked up in the skill pack.
    const skillId = String(form.get('skillId') ?? '').slice(0, ID_MAX_CHARS);
    const fieldId = String(form.get('fieldId') ?? '').slice(0, ID_MAX_CHARS);
    const allowLong = longNumbersAllowed(skillId, fieldId);
    return Response.json({ text: maskPrivateNumbers(text, { allowLong }).text });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Logs route, status and duration only. */
export const POST = timed('stt', post);
