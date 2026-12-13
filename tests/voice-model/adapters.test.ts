import { describe, expect, it } from 'vitest';
import { capabilities, readEnv } from '@/lib/env';
import { KeyNotSet, UpstreamError, type FetchLike, type InterpretContext } from '@/lib/adapters/types';
import { createStt, mockStt, sarvamStt } from '@/lib/adapters/stt';
import { createTts, mockTts, sarvamTts } from '@/lib/adapters/tts';
import { createInterpret, mockInterpret } from '@/lib/adapters/interpret';
import { sanitize } from '@/lib/adapters/sanitize';
import { buildSystemPrompt } from '@/lib/adapters/prompt';
import { getAdapters } from '@/lib/adapters';
import { ASK_BELOW, FLAG_BELOW } from '@/lib/thresholds';
import { isLlmIntent } from '@/lib/modelReply';
import { rateLimited } from '@/lib/rateLimit';

const ctx: InterpretContext = { lang: 'gu', step: 'DOCS', awaiting: 'value', skillId: 'birth-cert-name-correction', fieldId: null };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

describe('typed env', () => {
  it('starts with nothing set', () => {
    const e = readEnv({});
    expect(e.problems).toEqual([]);
    expect(capabilities(e)).toEqual({ stt: false, tts: false, llm: false });
    expect(e.llmProvider).toBe('none');
  });
  it('turns features on only when their key is present', () => {
    expect(capabilities(readEnv({ SARVAM_API_KEY: 'k' }))).toMatchObject({ stt: true, tts: true, llm: false });
    expect(capabilities(readEnv({ LLM_PROVIDER: 'gemini' })).llm).toBe(false);
    expect(capabilities(readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' })).llm).toBe(true);
    expect(capabilities(readEnv({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'k' })).llm).toBe(true);
  });
  it('reports bad values and falls back to safe defaults', () => {
    const e = readEnv({ LLM_PROVIDER: 'nope', LLM_TIMEOUT_MS: '-5' });
    expect(e.problems.length).toBe(2);
    expect(e.llmProvider).toBe('none');
    expect(e.llmTimeoutMs).toBe(6000);
  });
});

describe('no-key adapters', () => {
  it('say "key not set" instead of failing silently', async () => {
    const a = getAdapters(readEnv({}));
    await expect(a.stt.transcribe(new Blob(['x']), 'gu')).rejects.toBeInstanceOf(KeyNotSet);
    await expect(a.tts.speak('hi', 'en', false)).rejects.toBeInstanceOf(KeyNotSet);
    await expect(a.interpret.interpret('hi', ctx)).rejects.toBeInstanceOf(KeyNotSet);
  });
});

describe('speech to text contract', () => {
  const env = readEnv({ SARVAM_API_KEY: 'sarvam_test' });
  it('sends the key, the model and an explicit language', async () => {
    let seen: { url: string; init?: RequestInit } | null = null;
    const f: FetchLike = async (url, init) => ((seen = { url, init }), json({ transcript: ' નમસ્તે ' }));
    expect(await sarvamStt(env, f).transcribe(new Blob(['a']), 'gu')).toBe('નમસ્તે');
    expect(seen!.url).toContain('api.sarvam.ai/speech-to-text');
    expect((seen!.init!.headers as Record<string, string>)['api-subscription-key']).toBe('sarvam_test');
    const body = seen!.init!.body as FormData;
    expect(body.get('language_code')).toBe('gu-IN');
    expect(body.get('model')).toBe(env.sttModel);
    expect(body.get('mode')).toBe('codemix');
  });
  it('strips codecs from the audio type, which the vendor rejects', async () => {
    let body: FormData | null = null;
    const f: FetchLike = async (_u, init) => ((body = init!.body as FormData), json({ transcript: 'x' }));
    await sarvamStt(env, f).transcribe(new Blob(['a'], { type: 'audio/webm;codecs=opus' }), 'hi');
    expect((body!.get('file') as Blob).type).toBe('audio/webm');
  });
  it('maps vendor statuses to our own codes and keeps the vendor message for logs', async () => {
    const f = (status: number): FetchLike => async () => json({ error: { message: 'bad model' } }, status);
    const err = await sarvamStt(env, f(400)).transcribe(new Blob(['a']), 'en').catch((e) => e);
    expect(err).toMatchObject({ code: 'bad_input', status: 422, detail: 'bad model', vendorStatus: 400 });
    expect(await sarvamStt(env, f(401)).transcribe(new Blob(['a']), 'en').catch((e) => e)).toMatchObject({ code: 'key', status: 503 });
    expect(await sarvamStt(env, f(429)).transcribe(new Blob(['a']), 'en').catch((e) => e)).toMatchObject({ code: 'rate_limit', status: 429 });
  });
  it('turns vendor failures into UpstreamError', async () => {
    await expect(sarvamStt(env, async () => json({}, 500)).transcribe(new Blob(['a']), 'en')).rejects.toBeInstanceOf(UpstreamError);
    await expect(sarvamStt(env, async () => { throw new Error('offline'); }).transcribe(new Blob(['a']), 'en')).rejects.toBeInstanceOf(UpstreamError);
  });
  it('is picked only when a key exists, and has a test double', async () => {
    expect(createStt(env)).not.toBe(createStt(readEnv({})));
    expect(await mockStt('hello').transcribe(new Blob(['a']), 'en')).toBe('hello');
  });
});

describe('text to speech contract', () => {
  const env = readEnv({ SARVAM_API_KEY: 'sarvam_test' });
  it('sends text, language, model and pace; returns audio', async () => {
    let body: Record<string, unknown> = {};
    const f: FetchLike = async (_u, init) => ((body = JSON.parse(String(init!.body))), json({ audios: ['QUJD'] }));
    expect(await sarvamTts(env, f).speak('નમસ્તે', 'gu', true)).toEqual({ audio: 'QUJD', mime: 'audio/mpeg' });
    expect(body).toMatchObject({ language_code: 'gu-IN', pace: 0.8, model: env.ttsModel, output_audio_codec: 'mp3' });
  });
  it('refuses empty or very long text without calling the vendor', async () => {
    let called = false;
    const f: FetchLike = async () => ((called = true), json({}));
    await expect(sarvamTts(env, f).speak('', 'en', false)).rejects.toBeInstanceOf(UpstreamError);
    await expect(sarvamTts(env, f).speak('a'.repeat(501), 'en', false)).rejects.toBeInstanceOf(UpstreamError);
    expect(called).toBe(false);
  });
  it('has a no-key version and a test double', async () => {
    await expect(createTts(readEnv({})).speak('hi', 'en', false)).rejects.toBeInstanceOf(KeyNotSet);
    expect((await mockTts().speak('hi', 'en', false)).mime).toBe('audio/mpeg');
  });
});

describe('interpretation (model output is untrusted)', () => {
  it('keeps only known intents and ids, short strings and a confidence in 0..1', () => {
    expect(sanitize({ intent: 'yes', value: 'x', confidence: 0.9 }, ctx)).toMatchObject({ intent: 'yes', value: 'x', confidence: 0.9, fields: {}, docs: {} });
    expect(sanitize({ intent: 'delete_everything', confidence: 5 }, ctx)).toMatchObject({ intent: 'unknown', confidence: 1 });
    expect(sanitize({ intent: 'no', confidence: 'high' }, ctx)?.confidence).toBe(0);
    expect(sanitize(null, ctx)).toBeNull();
    expect(sanitize({ value: 'a'.repeat(500) }, ctx)?.value.length).toBe(80);
  });
  it('drops unknown papers, fields, services and answers the model made up', () => {
    const r = sanitize({
      intent: 'doc', docs: { old_certificate: false, passport: true, parent_id: 'yes' },
      fields: { dob: '15 August 2019', hack: 'x' }, service: 'bank-loan', faq: 'wire_money', confidence: 0.9,
    }, ctx)!;
    expect(r.docs).toEqual({ old_certificate: false });
    expect(r.fields).toEqual({ dob: '15 August 2019' });
    expect(r.service).toBe('');
    expect(r.faq).toBe('');
  });
  it('lets a model pick a prepared answer; an answer it writes needs its sources (see tests/voice-model/llm-prompt.test.ts)', () => {
    expect(sanitize({ intent: 'question', faq: 'docs', confidence: 0.9 }, ctx)).toMatchObject({ intent: 'question', faq: 'docs', answer: '', sources: [] });
  });
  it('builds the instruction from the skill files', () => {
    const p = buildSystemPrompt(ctx);
    expect(p).toContain('old_certificate');
    expect(p).toContain('income-certificate');
    expect(p).toContain('by rewording ONLY the TEXTS below');
    expect(p).toContain('When the value read back is waiting for a yes and they correct it');
  });
  it('talks to Gemini and Groq in their own shapes', async () => {
    const g = readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' });
    const gf: FetchLike = async () => json({ candidates: [{ content: { parts: [{ text: '{"intent":"yes","value":"","confidence":0.95}' }] } }] });
    expect(await createInterpret(g, gf).interpret('haan', ctx)).toMatchObject({ intent: 'yes', confidence: 0.95 });
    const q = readEnv({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'k' });
    const qf: FetchLike = async () => json({ choices: [{ message: { content: '{"intent":"no","value":"","confidence":0.8}' } }] });
    expect(await createInterpret(q, qf).interpret('nahi', ctx)).toMatchObject({ intent: 'no' });
  });
  it('turns a vendor error into an UpstreamError that says why, so a bad model name is not mistaken for a timeout', async () => {
    const g = readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' });
    const err = await createInterpret(g, async () => json({ error: { message: 'model not found' } }, 404)).interpret('x', ctx).catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ code: 'vendor', detail: 'model not found', vendorStatus: 404 });
    const slow = await createInterpret(g, async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }).interpret('x', ctx).catch((e) => e);
    expect(slow).toMatchObject({ code: 'timeout', status: 504 });
  });
  it('turns off the 2.5 thinking delay only for 2.5 Flash models', async () => {
    const seen: string[] = [];
    const f: FetchLike = async (_u, init) => (seen.push(String(init!.body)), json({ candidates: [] }));
    await createInterpret(readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-2.5-flash' }), f).interpret('x', ctx);
    await createInterpret(readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-2.0-flash' }), f).interpret('x', ctx);
    expect(seen[0]).toContain('thinkingBudget');
    expect(seen[1]).not.toContain('thinkingBudget');
    await createInterpret(readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-3.8-flash', GEMINI_THINKING: 'minimal' }), f).interpret('x', ctx);
    expect(seen[2]).toContain('"thinkingLevel":"minimal"');
  });
  it('has a test double and sane thresholds', async () => {
    expect(await mockInterpret(null).interpret('x', ctx)).toBeNull();
    expect(ASK_BELOW).toBeLessThan(FLAG_BELOW);
    expect(isLlmIntent('yes')).toBe(true);
    expect(isLlmIntent('print')).toBe(false);
  });
});

describe('rate limit', () => {
  it('blocks the call after the limit within a minute', () => {
    const ip = `test-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(rateLimited('say', ip, 3)).toBe(false);
    expect(rateLimited('say', ip, 3)).toBe(true);
  });
});
