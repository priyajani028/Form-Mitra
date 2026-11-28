import { getAdapters } from '@/lib/adapters';
import { clientIp, errorResponse, rateLimited } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (rateLimited(clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });
  try {
    const { text, lang, slow } = (await req.json()) as { text?: string; lang?: string; slow?: boolean };
    if (typeof text !== 'string' || (lang !== 'gu' && lang !== 'hi' && lang !== 'en')) return Response.json({ error: 'bad_request' }, { status: 400 });
    return Response.json(await getAdapters().tts.speak(text, lang, !!slow));
  } catch (e) {
    return errorResponse(e);
  }
}
