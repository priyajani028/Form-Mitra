import { afterEach, describe, expect, it, vi } from 'vitest';
import { readEnv } from '../lib/env';
import { DEFAULT_VOICES, findVoice } from '../lib/voiceCatalog';
import { POST as say } from '../app/api/say/route';

/** A voice per language when none was picked in the voice sheet (audit Tier 1 #8), and the settings that override it. */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the default server voice per language', () => {
  it('is a listed woman\'s voice recommended for that language', () => {
    expect(DEFAULT_VOICES).toEqual({ gu: 'pooja_gu_conversational', hi: 'aparna_hi_customer', en: 'aparna_en_companion' });
    for (const [lang, id] of Object.entries(DEFAULT_VOICES)) {
      const v = findVoice(id);
      expect(v, id).not.toBeNull();
      expect(v!.gender).toBe('female');
      expect(v!.best).toContain(lang);
    }
  });
  it('is used when nothing is set', () => {
    const e = readEnv({});
    expect(e.ttsSpeakers).toEqual(DEFAULT_VOICES);
    expect(e.problems).toEqual([]);
  });
  it('gives way to SARVAM_TTS_SPEAKER for every language, and to a per-language setting above that', () => {
    expect(readEnv({ SARVAM_TTS_SPEAKER: 'priya' }).ttsSpeakers).toEqual({ gu: 'priya', hi: 'priya', en: 'priya' });
    expect(readEnv({ SARVAM_TTS_SPEAKER: 'priya', SARVAM_TTS_SPEAKER_HI: 'shubh_hi_customer' }).ttsSpeakers).toEqual({ gu: 'priya', hi: 'shubh_hi_customer', en: 'priya' });
    expect(readEnv({ SARVAM_TTS_SPEAKER_GU: 'ritu', SARVAM_TTS_SPEAKER_EN: 'ishita' }).ttsSpeakers).toEqual({ gu: 'ritu', hi: 'aparna_hi_customer', en: 'ishita' });
  });
  it('reports a per-language voice that is not in the list, and ignores it', () => {
    const e = readEnv({ SARVAM_TTS_SPEAKER_GU: 'made_up' });
    expect(e.ttsSpeakers.gu).toBe('pooja_gu_conversational');
    expect(e.problems).toEqual(['SARVAM_TTS_SPEAKER_GU must be one of the voices in lib/voices.json']);
  });
});

describe('/api/say picks the voice when the person picked none', () => {
  const sent: Record<string, unknown>[] = [];
  const post = (body: unknown) =>
    say(new Request('http://app.test/api/say', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `dv-${Math.random()}` }, body: JSON.stringify(body) }));
  const vendor = () => {
    sent.length = 0;
    vi.stubEnv('SARVAM_API_KEY', 'sarvam_test');
    vi.stubGlobal('fetch', async (_u: string, init?: RequestInit) => (sent.push(JSON.parse(String(init?.body))), Response.json({ audios: ['QUJD'] })));
  };
  it('uses the language\'s own voice, with its own model', async () => {
    vendor();
    for (const lang of ['gu', 'hi', 'en']) expect((await post({ text: 'x', lang })).status).toBe(200);
    expect(sent.map((b) => [b.language_code, b.speaker, b.model])).toEqual([
      ['gu-IN', 'pooja_gu_conversational', 'bulbul:v4-flash'],
      ['hi-IN', 'aparna_hi_customer', 'bulbul:v4-flash'],
      ['en-IN', 'aparna_en_companion', 'bulbul:v4-flash'],
    ]);
  });
  it('keeps the voice picked in the voice sheet', async () => {
    vendor();
    await post({ text: 'x', lang: 'gu', voice: 'ratan' });
    expect(sent[0]).toMatchObject({ speaker: 'ratan', model: 'bulbul:v3' });
  });
  it('follows SARVAM_TTS_SPEAKER, and sends one that is not listed as configured, with SARVAM_TTS_MODEL', async () => {
    vendor();
    vi.stubEnv('SARVAM_TTS_SPEAKER', 'priya');
    await post({ text: 'x', lang: 'hi' });
    expect(sent[0]).toMatchObject({ speaker: 'priya', model: 'bulbul:v3' });
    vi.stubEnv('SARVAM_TTS_SPEAKER', 'some_new_speaker');
    vi.stubEnv('SARVAM_TTS_MODEL', 'bulbul:v5');
    await post({ text: 'x', lang: 'hi' });
    expect(sent[1]).toMatchObject({ speaker: 'some_new_speaker', model: 'bulbul:v5' });
  });
});
