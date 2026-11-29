import { describe, expect, it } from 'vitest';
import { readEnv } from '../lib/env';
import { UpstreamError, type FetchLike } from '../lib/adapters/types';
import { TTS_OUTPUT, sarvamTts } from '../lib/adapters/tts';
import { POST as say } from '../app/api/say/route';

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const env = readEnv({ SARVAM_API_KEY: 'sarvam_test', SARVAM_TTS_MODEL: 'bulbul:v4-flash', SARVAM_TTS_SPEAKER: 'pooja_gu_conversational' });

/** Fake network: records what the adapter would send to the vendor. */
function capture() {
  const bodies: Record<string, unknown>[] = [];
  const f: FetchLike = async (_u, init) => (bodies.push(JSON.parse(String(init!.body))), json({ audios: ['QUJD'] }));
  return { bodies, f };
}

describe('text to speech: voice choice contract', () => {
  it('uses the server default voice when none is chosen', async () => {
    const { bodies, f } = capture();
    await sarvamTts(env, f).speak('નમસ્તે', 'gu', false);
    expect(bodies[0]).toMatchObject({ model: 'bulbul:v4-flash', speaker: 'pooja_gu_conversational', pace: 1 });
  });
  it('sends a listed voice with its own model', async () => {
    const { bodies, f } = capture();
    await sarvamTts(env, f).speak('नमस्ते', 'hi', false, { voice: 'priya' });
    await sarvamTts(env, f).speak('Hello', 'en', false, { voice: 'aparna_en_companion' });
    expect(bodies[0]).toMatchObject({ model: 'bulbul:v3', speaker: 'priya', language_code: 'hi-IN' });
    expect(bodies[1]).toMatchObject({ model: 'bulbul:v4-flash', speaker: 'aparna_en_companion', language_code: 'en-IN' });
  });
  it('refuses a voice that is not listed, without calling the vendor', async () => {
    let called = false;
    const f: FetchLike = async () => ((called = true), json({ audios: ['x'] }));
    const err = await sarvamTts(env, f).speak('hi', 'en', false, { voice: 'Shubh' }).catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ code: 'bad_input' });
    expect(called).toBe(false);
  });
  it('slows speech with the vendor pace, never above 1 for a slow reply', async () => {
    const { bodies, f } = capture();
    const tts = sarvamTts(env, f);
    await tts.speak('a', 'en', false, { pace: 'normal' });
    await tts.speak('a', 'en', true, { pace: 'normal' });
    await tts.speak('a', 'en', false, { pace: 'slower' });
    await tts.speak('a', 'en', true, { pace: 'slower' });
    expect(bodies.map((b) => b.pace)).toEqual([1, 0.8, 0.85, 0.7]);
  });
  it('asks for the documented output settings, and temperature only when set', async () => {
    const { bodies, f } = capture();
    await sarvamTts(env, f).speak('a', 'en', false);
    expect(bodies[0]).toMatchObject({ output_audio_codec: 'mp3', speech_sample_rate: 24000, enable_preprocessing: true });
    expect(bodies[0]).not.toHaveProperty('temperature');
    expect(TTS_OUTPUT.speech_sample_rate).toBe(24000);
    await sarvamTts(readEnv({ SARVAM_API_KEY: 'k', SARVAM_TTS_TEMPERATURE: '0.7' }), f).speak('a', 'en', false);
    expect(bodies[1]).toMatchObject({ temperature: 0.7 });
  });
  it('reports a temperature outside the vendor range and ignores it', () => {
    const e = readEnv({ SARVAM_TTS_TEMPERATURE: '3' });
    expect(e.ttsTemperature).toBeUndefined();
    expect(e.problems).toEqual(['SARVAM_TTS_TEMPERATURE must be between 0.01 and 1']);
    expect(readEnv({}).ttsTemperature).toBeUndefined();
  });
});

describe('/api/say checks the voice before anything else', () => {
  const post = (body: unknown) =>
    say(new Request('http://app.test/api/say', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `t-${Math.random()}` }, body: JSON.stringify(body) }));
  it('rejects a voice or speed that is not ours', async () => {
    const bad = await post({ text: 'hi', lang: 'en', voice: 'some_vendor_voice' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'bad_voice' });
    expect((await post({ text: 'hi', lang: 'en', pace: 0.3 })).status).toBe(400);
  });
  it('accepts a listed voice, or none (here: no key, so the browser takes over)', async () => {
    expect((await post({ text: 'hi', lang: 'en', voice: 'ratan', pace: 'slower' })).status).toBe(501);
    expect((await post({ text: 'hi', lang: 'en' })).status).toBe(501);
  });
});
