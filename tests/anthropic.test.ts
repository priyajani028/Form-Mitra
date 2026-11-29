import { afterEach, describe, expect, it, vi } from 'vitest';
import { capabilities, readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
import { ANTHROPIC_SCHEMA, FALLBACK_BETA, WARM_MAX_TOKENS, anthropicInterpret, mockAnthropicFetch, thinkingParam, wantsSmart } from '../lib/adapters/anthropic';
import { buildSystemPrompt, systemParts, turnMessage } from '../lib/adapters/prompt';
import { KeyNotSet, UpstreamError, type FetchLike, type InterpretContext } from '../lib/adapters/types';

const ctx: InterpretContext = { lang: 'gu', step: 'FIELDS', awaiting: 'value', skillId: 'birth-cert-name-correction', fieldId: 'correct_name' };
const env = (extra: Record<string, string> = {}) => readEnv({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key', ...extra });
const answer = { intent: 'yes', value: '', fields: [], docs: [], service: '', choices: [], faq: '', sources: [], answer: '', ack: '', extra: { intent: '', faq: '', sources: [], answer: '' }, confidence: 0.95 };

interface Seen {
  url: string;
  method?: string;
  headers: Headers;
  body: Record<string, unknown>;
}

/** The fake network: records each request, then answers with `reply`. */
function recorder(reply: FetchLike = mockAnthropicFetch(answer)) {
  const seen: Seen[] = [];
  const f: FetchLike = async (url, init) => {
    seen.push({ url, method: init?.method, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return reply(url, init);
  };
  return { seen, f };
}

const vendorError = (status: number): FetchLike => async () =>
  new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'messages.0: Person said haan' } }), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Anthropic in the typed env', () => {
  it('accepts LLM_PROVIDER=anthropic and defaults to Claude Haiku 5.5', () => {
    const e = readEnv({ LLM_PROVIDER: 'anthropic' });
    expect(e.problems).toEqual([]);
    expect(e.llmProvider).toBe('anthropic');
    expect(e.anthropicModel).toBe('claude-haiku-5-5');
    expect(readEnv({ ANTHROPIC_MODEL: 'claude-sonnet-5-5' }).anthropicModel).toBe('claude-sonnet-5-5');
  });
  it('reads the Claude knobs, with safe defaults and a problem for a bad value', () => {
    const d = readEnv({});
    expect(d).toMatchObject({ anthropicModelSmart: '', anthropicThinking: 'adaptive', anthropicEffort: 'low', anthropicCacheTtl: '1h', anthropicTimeoutMs: d.llmTimeoutMs });
    const set = readEnv({ ANTHROPIC_MODEL_SMART: 'claude-sonnet-5-5', ANTHROPIC_THINKING: 'OFF', ANTHROPIC_EFFORT: 'medium', ANTHROPIC_CACHE_TTL: '5m', ANTHROPIC_TIMEOUT_MS: '4000' });
    expect(set).toMatchObject({ anthropicModelSmart: 'claude-sonnet-5-5', anthropicThinking: 'off', anthropicEffort: 'medium', anthropicCacheTtl: '5m', anthropicTimeoutMs: 4000, problems: [] });
    const bad = readEnv({ ANTHROPIC_THINKING: 'enabled', ANTHROPIC_EFFORT: 'max', ANTHROPIC_CACHE_TTL: '24h', ANTHROPIC_TIMEOUT_MS: '-1' });
    expect(bad).toMatchObject({ anthropicThinking: 'adaptive', anthropicEffort: 'low', anthropicCacheTtl: '1h' });
    expect(bad.problems).toEqual(['ANTHROPIC_THINKING must be off or adaptive', 'ANTHROPIC_EFFORT must be low or medium', 'ANTHROPIC_CACHE_TTL must be 5m or 1h', 'ANTHROPIC_TIMEOUT_MS must be a positive number']);
  });
  it('turns the model on only with the provider and its key', () => {
    expect(capabilities(readEnv({ LLM_PROVIDER: 'anthropic' })).llm).toBe(false);
    expect(capabilities(readEnv({ ANTHROPIC_API_KEY: 'k' })).llm).toBe(false);
    expect(capabilities(env()).llm).toBe(true);
    expect(readEnv({ LLM_PROVIDER: 'claude' }).problems).toEqual(['LLM_PROVIDER must be none, gemini, groq or anthropic']);
  });
});

describe('Anthropic interpret contract (fake network)', () => {
  it('sends the model, the explicit key, low effort, a JSON schema and a cached instruction in two blocks; no sampling, thinking or prefill', async () => {
    // Ambient settings the SDK would otherwise pick up must not change where the key goes or which key is sent.
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://elsewhere.example');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'ambient-token');
    const { seen, f } = recorder();
    expect(await anthropicInterpret(env(), f).interpret('haan', ctx)).toMatchObject({ intent: 'yes', confidence: 0.95 });
    expect(seen).toHaveLength(1);
    const [{ url, method, headers, body }] = seen;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(method).toBe('POST');
    expect(headers.get('authorization') ?? headers.get('x-api-key')).toContain('test-key');
    expect([...headers.values()].join(' ')).not.toContain('ambient');
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.max_tokens).toBeGreaterThan(0);
    expect(body.max_tokens).toBeLessThanOrEqual(1024);
    for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'output_format', 'stream']) expect(body).not.toHaveProperty(k);
    expect(body.output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema: ANTHROPIC_SCHEMA } });
    const messages = body.messages as { role: string; content: string }[];
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toContain('Person said: haan');
    expect(messages[0].content).toBe(turnMessage('haan', ctx));
    // Two system blocks, the rules and catalogue then the chosen form, each marked for prompt caching for an hour. Nothing per turn is in them.
    const system = body.system as { type: string; text: string; cache_control?: unknown }[];
    const { stable, form } = systemParts(ctx, { lists: true });
    expect(system).toEqual([
      { type: 'text', text: stable, cache_control: { type: 'ephemeral', ttl: '1h' } },
      { type: 'text', text: form, cache_control: { type: 'ephemeral', ttl: '1h' } },
    ]);
    expect(`${stable}\n\n${form}`).toBe(buildSystemPrompt(ctx, { lists: true }));
    for (const b of system) {
      expect(b.text).not.toContain('Person said');
      expect(b.text).not.toContain('Question asked');
    }
    expect(body).not.toHaveProperty('cache_control');
    // Haiku has no server-side fallback: the plain endpoint, no beta header, no fallbacks.
    expect(body).not.toHaveProperty('fallbacks');
    expect(body).not.toHaveProperty('betas');
    expect(headers.get('anthropic-beta')).toBeNull();
  });
  it('sends the configured model', async () => {
    const { seen, f } = recorder();
    await anthropicInterpret(env({ ANTHROPIC_MODEL: 'claude-sonnet-5-5' }), f).interpret('x', ctx);
    expect(seen[0].body.model).toBe('claude-sonnet-5-5');
  });
  it('turns thinking off the way each model accepts: disabled on Haiku 5.5, between_tools on Sonnet 5.5', async () => {
    const sent = async (extra: Record<string, string>) => {
      const { seen, f } = recorder();
      await anthropicInterpret(env(extra), f).interpret('x', ctx);
      return seen[0].body;
    };
    expect((await sent({ ANTHROPIC_THINKING: 'off' })).thinking).toEqual({ type: 'disabled' });
    expect((await sent({ ANTHROPIC_THINKING: 'off', ANTHROPIC_MODEL: 'claude-sonnet-5-5' })).thinking).toEqual({ type: 'between_tools' });
    expect(await sent({ ANTHROPIC_THINKING: 'adaptive' })).not.toHaveProperty('thinking');
    expect((await sent({ ANTHROPIC_EFFORT: 'medium' })).output_config).toEqual({ effort: 'medium', format: { type: 'json_schema', schema: ANTHROPIC_SCHEMA } });
    expect(thinkingParam('claude-opus-5-5', 'off')).toBeUndefined();
    // Haiku 5.5 and Sonnet 5.5 reject non-default sampling values: none is ever sent.
    for (const k of ['temperature', 'top_p', 'top_k']) expect(await sent({ ANTHROPIC_THINKING: 'off' })).not.toHaveProperty(k);
  });
  it('marks the cache for five minutes when ANTHROPIC_CACHE_TTL=5m', async () => {
    const { seen, f } = recorder();
    await anthropicInterpret(env({ ANTHROPIC_CACHE_TTL: '5m' }), f).interpret('x', ctx);
    for (const b of seen[0].body.system as { cache_control: unknown }[]) expect(b.cache_control).toEqual({ type: 'ephemeral' });
  });
  it('asks Sonnet 5.5 for the server-side fallback on the beta endpoint, with the same request otherwise', async () => {
    const { seen, f } = recorder();
    expect(await anthropicInterpret(env({ ANTHROPIC_MODEL: 'claude-sonnet-5-5' }), f).interpret('haan', ctx)).toMatchObject({ intent: 'yes' });
    const [{ url, headers, body }] = seen;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(headers.get('anthropic-beta')).toContain(FALLBACK_BETA);
    expect(body.fallbacks).toBe('default');
    expect(body).not.toHaveProperty('betas');
    expect(body.output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema: ANTHROPIC_SCHEMA } });
    expect((body.messages as { content: string }[])[0].content).toBe(turnMessage('haan', ctx));
  });
  it('sends only the turns that need it to the smart model, and reports which model answered', async () => {
    const { seen, f } = recorder();
    const claude = anthropicInterpret(env({ ANTHROPIC_MODEL_SMART: 'claude-sonnet-5-5', ANTHROPIC_THINKING: 'off' }), f);
    const plain = await claude.interpret('Aarav Patel', { ...ctx, lang: 'en' });
    const why = await claude.interpret('why do you need the name?', { ...ctx, lang: 'en' });
    const change = await claude.interpret('change the date of birth', { ...ctx, lang: 'en', step: 'REVIEW', fieldId: null });
    expect(seen.map((x) => x.body.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5']);
    expect([plain, why, change].map((r) => r?.usage?.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5']);
    // The fast model keeps the thinking setting; the smart one keeps adaptive thinking, at the same low effort.
    expect(seen[0].body.thinking).toEqual({ type: 'disabled' });
    expect(seen[1].body).not.toHaveProperty('thinking');
    expect((seen[1].body.output_config as { effort: string }).effort).toBe('low');
  });
  it('picks the smart turns from the sentence and the moment: questions, changes and long sentences', () => {
    const en = { ...ctx, lang: 'en' as const };
    expect(wantsSmart('Aarav Patel', en)).toBe(false);
    expect(wantsSmart('yes that is right', { ...en, awaiting: 'confirm' })).toBe(false);
    expect(wantsSmart('is my data safe?', en)).toBe(true);
    expect(wantsSmart('આ નામ કેમ જોઈએ છે', ctx)).toBe(true);
    expect(wantsSmart('change the name', { ...en, step: 'REVIEW', fieldId: null })).toBe(true);
    expect(wantsSmart('his name is Aarav Patel and he was born on the fifteenth of August', en)).toBe(true);
  });
  it('warms the cache with the same instruction and settings as a real turn, one token long, for every model in use', async () => {
    const { seen, f } = recorder(mockAnthropicFetch('', 'max_tokens', { cache_creation_input_tokens: 3000 }));
    const claude = anthropicInterpret(env({ ANTHROPIC_THINKING: 'off' }), f);
    expect(await claude.warm!({ lang: 'gu', skillId: 'birth-cert-name-correction' })).toMatchObject({ cacheWrite: 3000, model: 'claude-haiku-5-5' });
    expect(seen).toHaveLength(1);
    const { stable, form } = systemParts(ctx, { lists: true });
    expect(seen[0].body).toMatchObject({
      model: 'claude-haiku-5-5',
      max_tokens: WARM_MAX_TOKENS,
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ANTHROPIC_SCHEMA } },
      system: [{ text: stable, cache_control: { type: 'ephemeral', ttl: '1h' } }, { text: form, cache_control: { type: 'ephemeral', ttl: '1h' } }],
    });
    const both = recorder(mockAnthropicFetch('', 'max_tokens', { cache_creation_input_tokens: 3000 }));
    const usage = await anthropicInterpret(env({ ANTHROPIC_MODEL_SMART: 'claude-sonnet-5-5' }), both.f).warm!({ lang: 'en', skillId: null });
    expect(both.seen.map((x) => x.body.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
    expect(usage).toMatchObject({ cacheWrite: 6000, model: 'claude-haiku-5-5+claude-sonnet-5-5' });
  });
  it('fails a warm-up like a turn, so the caller sees why', async () => {
    const err = await anthropicInterpret(env(), vendorError(400)).warm!({ lang: 'en', skillId: null }).catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ code: 'bad_input' });
  });
  it('uses a closed schema, as structured outputs require', () => {
    const walk = (s: Record<string, unknown>): void => {
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false);
        expect(s.required).toEqual(Object.keys(s.properties as object));
        for (const p of Object.values(s.properties as Record<string, Record<string, unknown>>)) walk(p);
      }
      if (s.type === 'array') walk(s.items as Record<string, unknown>);
    };
    walk(ANTHROPIC_SCHEMA);
  });
  it('maps the lists back to fields and docs, and runs everything through sanitize', async () => {
    const reply = mockAnthropicFetch({
      intent: 'value', value: 'Aarav Patel', confidence: 0.9, service: 'income-certificate', faq: 'docs',
      fields: [{ id: 'dob', value: '15 August 2019' }, { id: 'hack', value: 'x' }, { id: '__proto__', value: 'x' }],
      docs: [{ id: 'old_certificate', has: false }, { id: 'passport', has: true }, { id: 'parent_id', has: 'yes' }],
    });
    expect(await anthropicInterpret(env(), reply).interpret('x', ctx)).toEqual({
      intent: 'value', value: 'Aarav Patel', fields: { dob: '15 August 2019' }, docs: { old_certificate: false },
      service: 'income-certificate', choices: [], faq: 'docs', answer: '', sources: [], ack: '', confidence: 0.9,
      usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, model: 'claude-haiku-5-5' },
    });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    const wild = await anthropicInterpret(env(), mockAnthropicFetch({ ...answer, intent: 'delete_everything', value: 'a'.repeat(500), confidence: 5, faq: 'wire_money', service: 'bank-loan' })).interpret('x', ctx);
    expect(wild).toMatchObject({ intent: 'unknown', confidence: 1, faq: '', service: '' });
    expect(wild?.value).toHaveLength(80);
    expect(await anthropicInterpret(env(), mockAnthropicFetch('not json')).interpret('x', ctx)).toBeNull();
  });
  it('returns null on a refusal or a cut-off answer, so the offline rules take the turn', async () => {
    expect(await anthropicInterpret(env(), mockAnthropicFetch(answer, 'refusal')).interpret('x', ctx)).toBeNull();
    expect(await anthropicInterpret(env(), mockAnthropicFetch('{"intent":"ye', 'max_tokens')).interpret('x', ctx)).toBeNull();
  });
  it('waits only ANTHROPIC_TIMEOUT_MS when it is shorter than LLM_TIMEOUT_MS', async () => {
    const hang: FetchLike = (_u, init) => new Promise((_ok, fail) => init?.signal?.addEventListener('abort', () => fail(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const t0 = Date.now();
    const err = await anthropicInterpret(env({ LLM_TIMEOUT_MS: '5000', ANTHROPIC_TIMEOUT_MS: '40' }), hang).interpret('x', ctx).catch((e) => e);
    expect(err).toMatchObject({ code: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(readEnv({ LLM_TIMEOUT_MS: '3000', ANTHROPIC_TIMEOUT_MS: '9000' }).anthropicTimeoutMs).toBe(3000);
  });
  it('turns the SDK timeout into our timeout after one attempt', async () => {
    let calls = 0;
    const hang: FetchLike = (_u, init) => {
      calls++;
      return new Promise((_ok, fail) => init?.signal?.addEventListener('abort', () => fail(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    };
    const err = await anthropicInterpret(env({ LLM_TIMEOUT_MS: '30' }), hang).interpret('x', ctx).catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ code: 'timeout', status: 504 });
    expect(calls).toBe(1);
  });
  it('maps vendor statuses to our codes, keeps only the error type for logs, and never retries', async () => {
    const cases: [number, string][] = [[400, 'bad_input'], [401, 'key'], [402, 'credit'], [403, 'key'], [404, 'vendor'], [429, 'rate_limit'], [500, 'vendor'], [529, 'vendor']];
    for (const [status, code] of cases) {
      const { seen, f } = recorder(vendorError(status));
      const err = await anthropicInterpret(env(), f).interpret('x', ctx).catch((e) => e);
      expect(err).toBeInstanceOf(UpstreamError);
      expect(err).toMatchObject({ code, vendorStatus: status, detail: 'invalid_request_error' });
      expect(`${err.message} ${err.detail}`).not.toContain('Person said');
      expect(seen).toHaveLength(1);
    }
  });
  it('logs nothing, even with ANTHROPIC_LOG=debug in the environment', async () => {
    vi.stubEnv('ANTHROPIC_LOG', 'debug');
    const spies = (['log', 'info', 'debug', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      await anthropicInterpret(env(), mockAnthropicFetch(answer)).interpret('Person said haan', ctx);
      await anthropicInterpret(env(), vendorError(400)).interpret('Person said haan', ctx).catch(() => null);
      await anthropicInterpret(env(), async () => { throw new TypeError('fetch failed'); }).interpret('Person said haan', ctx).catch(() => null);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
  it('turns an unreachable network into a vendor error', async () => {
    const err = await anthropicInterpret(env(), async () => { throw new TypeError('fetch failed'); }).interpret('x', ctx).catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ code: 'vendor', status: 502 });
  });
  it('says "key not set" without a key and never calls the network', async () => {
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'ambient-token');
    const { seen, f } = recorder();
    await expect(createInterpret(readEnv({ LLM_PROVIDER: 'anthropic' }), f).interpret('x', ctx)).rejects.toBeInstanceOf(KeyNotSet);
    await expect(anthropicInterpret(readEnv({ LLM_PROVIDER: 'anthropic' }), f).interpret('x', ctx)).rejects.toBeInstanceOf(KeyNotSet);
    await expect(createInterpret(readEnv({ LLM_PROVIDER: 'gemini', ANTHROPIC_API_KEY: 'k' }), f).interpret('x', ctx)).rejects.toBeInstanceOf(KeyNotSet);
    expect(seen).toHaveLength(0);
  });
  it('is picked by createInterpret for LLM_PROVIDER=anthropic with a key', async () => {
    expect(await createInterpret(env(), mockAnthropicFetch({ ...answer, intent: 'no', confidence: 0.8 })).interpret('nahi', ctx)).toMatchObject({ intent: 'no', confidence: 0.8 });
  });
  it('keeps everything per turn out of the instruction, for every provider', () => {
    const a = buildSystemPrompt(ctx);
    for (const other of [{ ...ctx, step: 'DOCS', fieldId: null }, { ...ctx, fieldId: 'dob', awaiting: 'confirm', readback: 'Aarav' }, { ...ctx, step: 'GATES', gateId: 'registered_here' }]) {
      expect(buildSystemPrompt(other)).toBe(a);
    }
    expect(a).toContain('Fields (id, type, label): reg_no (regno)');
    expect(a).not.toContain('Person said');
    const turn = turnMessage('Aarav', { ...ctx, awaiting: 'confirm', readback: 'આરવ' });
    expect(turn).toContain('Current field: correct_name (person_name)');
    expect(turn).toContain('Value read back, waiting for a yes: "આરવ"');
    expect(turn.endsWith('Person said: Aarav')).toBe(true);
  });
  it('describes fields and docs as lists for Claude, so the instruction matches its schema', () => {
    const maps = buildSystemPrompt(ctx);
    const lists = buildSystemPrompt(ctx, { lists: true });
    for (const said of ['"fields": object', '"docs": object', '{field id: literal text}', 'maps a paper id', 'paper id in "docs" as true']) {
      expect(maps).toContain(said);
      expect(lists).not.toContain(said);
    }
    expect(lists).toContain('"fields": [{"id": string, "value": string}], "docs": [{"id": string, "has": boolean}]');
    expect(lists).toContain('put them in "fields" as {"id": field id, "value": literal text}');
    expect(lists).toContain('put {"id": that paper id, "has": true} in "docs"');
  });
});
