import { afterEach, describe, expect, it, vi } from 'vitest';
import { capabilities, readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
import { ANTHROPIC_SCHEMA, anthropicInterpret, mockAnthropicFetch } from '../lib/adapters/anthropic';
import { buildSystemPrompt, turnMessage } from '../lib/adapters/prompt';
import { KeyNotSet, UpstreamError, type FetchLike, type InterpretContext } from '../lib/adapters/types';

const ctx: InterpretContext = { lang: 'gu', step: 'FIELDS', awaiting: 'value', skillId: 'birth-cert-name-correction', fieldId: 'correct_name' };
const env = (extra: Record<string, string> = {}) => readEnv({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key', ...extra });
const answer = { intent: 'yes', value: '', fields: [], docs: [], service: '', choices: [], faq: '', sources: [], answer: '', ack: '', confidence: 0.95 };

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
  it('turns the model on only with the provider and its key', () => {
    expect(capabilities(readEnv({ LLM_PROVIDER: 'anthropic' })).llm).toBe(false);
    expect(capabilities(readEnv({ ANTHROPIC_API_KEY: 'k' })).llm).toBe(false);
    expect(capabilities(env()).llm).toBe(true);
    expect(readEnv({ LLM_PROVIDER: 'claude' }).problems).toEqual(['LLM_PROVIDER must be none, gemini, groq or anthropic']);
  });
});

describe('Anthropic interpret contract (fake network)', () => {
  it('sends the model, the explicit key, low effort, a JSON schema and a cached instruction; no sampling, thinking or prefill', async () => {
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
    // One system block, the whole stable instruction, marked for prompt caching. Nothing per turn is in it.
    const system = body.system as { type: string; text: string; cache_control?: unknown }[];
    expect(system).toEqual([{ type: 'text', text: buildSystemPrompt(ctx, { lists: true }), cache_control: { type: 'ephemeral' } }]);
    expect(system[0].text).not.toContain('Person said');
    expect(system[0].text).not.toContain('Question asked');
    expect(body).not.toHaveProperty('cache_control');
  });
  it('sends the configured model', async () => {
    const { seen, f } = recorder();
    await anthropicInterpret(env({ ANTHROPIC_MODEL: 'claude-sonnet-5-5' }), f).interpret('x', ctx);
    expect(seen[0].body.model).toBe('claude-sonnet-5-5');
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
      usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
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
