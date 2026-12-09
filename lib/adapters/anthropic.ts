/**
 * Claude (Anthropic) understanding of one sentence. Server only: imported by lib/adapters/interpret.ts.
 * The answer is untrusted like every model's: it is reshaped and passed through the same sanitize() as the others.
 *
 * Latency (design §7, audit Tier 1 #12):
 * - The instruction depends only on the form and the language, never on the step or the sentence, so it is cached. It is
 *   sent as two system blocks, each with a cache marker: the rules and catalogue (per language), then the chosen form (per
 *   form and language). Choosing a form reads the first from the cache and writes only the second.
 * - The cache lives an hour by default (ANTHROPIC_CACHE_TTL), so the next person's first turn is not cold after a quiet spell.
 * - warm() loads a form's instruction into the cache when it is chosen, before the person's first sentence about it.
 * - Thinking is a setting (ANTHROPIC_THINKING): 'off' is the fastest; 'adaptive' lets the model think when it wants.
 * - One attempt with its own timeout (ANTHROPIC_TIMEOUT_MS); the offline rules answer when it runs out.
 * - An optional second model (ANTHROPIC_MODEL_SMART) takes only the turns where quality matters more than speed (wantsSmart).
 */
import Anthropic from '@anthropic-ai/sdk';
import type { AnthropicCacheTtl, AnthropicEffort, AnthropicThinking, Env } from '../env';
import { LLM_INTENTS } from '../thresholds';
import { ACK_IDS, EXTRA_INTENTS } from '../llm';
import { localInterpret } from '../intents';
import { getSkill } from '../skills';
import type { Step } from '../types';
import { buildSystemPrompt, sanitize, systemParts, turnMessage } from './prompt';
import { KeyNotSet, UpstreamError, type FetchLike, type InterpretAdapter, type InterpretContext, type ModelUsage } from './types';

/**
 * Room for adaptive thinking plus the small JSON answer. Thinking counts toward this cap; a response cut off by it
 * is dropped, and the app falls back to its offline rules.
 */
const MAX_TOKENS = 1024;
/**
 * The warm-up's reply is never read: the call exists to write the cache. max_tokens 0 would bill nothing, but the API
 * rejects it together with a JSON schema, and the warm-up must send the same schema, thinking and effort as real turns or
 * it writes an entry they never read. One token is the next best thing.
 */
export const WARM_MAX_TOKENS = 1;
/** The instruction as two cached blocks (rules and catalogue, then the chosen form). false sends it as one block, as before. */
export const SPLIT_SYSTEM = true;
/** The smart model is there for quality, so it keeps adaptive thinking; low effort still skips it on simple sentences. */
export const SMART_THINKING: AnthropicThinking = 'adaptive';
/** A sentence this long probably holds several values, or an answer and a question: worth the smart model. */
export const SMART_MIN_WORDS = 12;
/** The beta that enables server-side refusal fallback ("fallbacks": "default"). Sonnet 5.5 has one; Haiku 5.5 has none. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const hasServerFallback = (model: string) => /^claude-sonnet-5-5\b/.test(model);

const item = (props: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });

/**
 * Structured outputs need a closed schema (every object has `required` and `additionalProperties: false`), so the
 * free-form maps of the other providers become lists here: fields as {id, value}, docs as {id, has}.
 * The schema is the same for every request (ids are checked by sanitize(), not by an enum per form), so it is compiled
 * once and stays cached on the vendor's side. "sources" comes before "answer", so the texts are chosen before they are reworded.
 * "ack" is an id from a fixed list (contract C3). "extra" is the question of a mixed turn (contract C6), always present
 * and empty when there is none, since a closed schema has no optional keys.
 */
export const ANTHROPIC_SCHEMA = item({
  intent: { type: 'string', enum: [...LLM_INTENTS, 'unknown'] },
  value: { type: 'string' },
  fields: { type: 'array', items: item({ id: { type: 'string' }, value: { type: 'string' } }) },
  docs: { type: 'array', items: item({ id: { type: 'string' }, has: { type: 'boolean' } }) },
  // A kind id from skills/papers.json, "any", or "": checked by sanitize(), like every other id.
  alt: { type: 'string' },
  service: { type: 'string' },
  choices: { type: 'array', items: { type: 'string' } },
  // A plain string, as before: sanitize() keeps only known ids, and an enum with an empty value is one more thing to compile.
  faq: { type: 'string' },
  sources: { type: 'array', items: { type: 'string' } },
  answer: { type: 'string' },
  ack: { type: 'string', enum: ['', ...ACK_IDS] },
  extra: item({
    intent: { type: 'string', enum: ['', ...EXTRA_INTENTS] },
    faq: { type: 'string' },
    sources: { type: 'array', items: { type: 'string' } },
    answer: { type: 'string' },
  }),
  confidence: { type: 'number' },
});

/** How one Claude call is made. The fast tier labels every turn; the smart tier, when set, takes only some (wantsSmart). */
export interface ClaudeSettings {
  model: string;
  thinking: AnthropicThinking;
  effort: AnthropicEffort;
  cacheTtl: AnthropicCacheTtl;
  timeoutMs: number;
}

export function tiersFrom(env: Env): { fast: ClaudeSettings; smart: ClaudeSettings | null } {
  const fast: ClaudeSettings = { model: env.anthropicModel, thinking: env.anthropicThinking, effort: env.anthropicEffort, cacheTtl: env.anthropicCacheTtl, timeoutMs: env.anthropicTimeoutMs };
  const smart = env.anthropicModelSmart && env.anthropicModelSmart !== env.anthropicModel ? { ...fast, model: env.anthropicModelSmart, thinking: SMART_THINKING } : null;
  return { fast, smart };
}

/**
 * The `thinking` field for a model and a setting. Adaptive is the default on Haiku 5.5 and Sonnet 5.5, so it is left out
 * (which also keeps older models working). Off: Sonnet 5.5 rejects {type: 'disabled'} and takes {type: 'between_tools'};
 * Opus 5.5 cannot turn thinking off at all; Haiku 5.5 and the rest take {type: 'disabled'} (at effort high or below).
 */
export function thinkingParam(model: string, mode: AnthropicThinking): Anthropic.ThinkingConfigParam | undefined {
  if (mode === 'adaptive') return undefined;
  if (/^claude-sonnet-5-5\b/.test(model)) return { type: 'between_tools' };
  if (/^claude-opus-5-5\b/.test(model)) return undefined;
  return { type: 'disabled' };
}

const cacheControl = (ttl: AnthropicCacheTtl): Anthropic.CacheControlEphemeral => (ttl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' });

/** The instruction as cached system blocks. Nothing per turn is in them (tests/llm-prompt.test.ts). */
export function systemBlocks(ctx: Pick<InterpretContext, 'lang' | 'skillId'>, ttl: AnthropicCacheTtl): Anthropic.TextBlockParam[] {
  const cache_control = cacheControl(ttl);
  if (!SPLIT_SYSTEM) return [{ type: 'text', text: buildSystemPrompt(ctx, { lists: true }), cache_control }];
  const { stable, form } = systemParts(ctx, { lists: true });
  return [
    { type: 'text', text: stable, cache_control },
    { type: 'text', text: form, cache_control },
  ];
}

const expectsYesNoAt = (step: string, awaiting: string) => ['REQUEST', 'GATES', 'DOCS', 'REVIEW'].includes(step) || (step === 'FIELDS' && awaiting === 'confirm');
const SMART_KINDS = new Set(['question', 'why', 'what', 'where', 'change']);

/**
 * Whether a turn goes to the smart model, decided before the call from the sentence and the moment: a question to answer
 * in words (a question mark, or the offline rules hear question, why, what or where), a change to an earlier answer, or a
 * long sentence (several values, or an answer with a question). Everything else stays on the fast model.
 */
export function wantsSmart(text: string, ctx: InterpretContext): boolean {
  if (/[?？]/.test(text)) return true;
  if (text.trim().split(/\s+/).length >= SMART_MIN_WORDS) return true;
  const local = localInterpret(text, {
    step: ctx.step as Step,
    expectYesNo: expectsYesNoAt(ctx.step, ctx.awaiting),
    inField: ctx.step === 'FIELDS' && ctx.awaiting === 'value',
    skill: getSkill(ctx.skillId),
  });
  return SMART_KINDS.has(local.intent);
}

const usageOf = (u: Partial<Anthropic.Usage> | undefined, model: string): ModelUsage => ({
  input: u?.input_tokens ?? 0,
  output: u?.output_tokens ?? 0,
  cacheRead: u?.cache_read_input_tokens ?? 0,
  cacheWrite: u?.cache_creation_input_tokens ?? 0,
  model,
});

/** The parts of a Messages API reply this adapter reads; the same on the plain and the beta endpoint. */
interface Reply {
  content: { type: string; text?: string }[];
  stop_reason: string | null;
  usage?: Partial<Anthropic.Usage>;
}

/** Turns the lists back into the {id: value} maps that sanitize() reads. A null prototype keeps "__proto__" a plain key. */
function toMaps(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const r = raw as Record<string, unknown>;
  const map = (list: unknown, key: 'value' | 'has') => {
    const out: Record<string, unknown> = Object.create(null);
    if (Array.isArray(list)) {
      for (const x of list) if (x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string') out[(x as { id: string }).id] = (x as Record<string, unknown>)[key];
    }
    return out;
  };
  return { ...r, fields: map(r.fields, 'value'), docs: map(r.docs, 'has') };
}

function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
}

/** Maps the SDK's typed errors to our own codes. Keeps only the error type for logs: the vendor's text could quote a request. */
function upstreamFrom(e: unknown): UpstreamError {
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new UpstreamError('language model timed out', 'timeout');
  if (e instanceof Anthropic.APIConnectionError) return new UpstreamError('language model unreachable', 'vendor');
  if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
    const code =
      e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError ? 'key'
      : e instanceof Anthropic.PaymentRequiredError ? 'credit'
      : e instanceof Anthropic.BadRequestError || e instanceof Anthropic.UnprocessableEntityError ? 'bad_input'
      : e instanceof Anthropic.RateLimitError ? 'rate_limit'
      : 'vendor';
    return new UpstreamError(`language model answered ${e.status}`, code, e.type ?? undefined, e.status);
  }
  return new UpstreamError('language model failed', 'vendor');
}

export function anthropicInterpret(env: Env, doFetch: FetchLike = fetch): InterpretAdapter {
  // Never let the SDK look for a key elsewhere (environment, CLI profiles): no key here means the offline rules.
  if (!env.anthropicKey) return { interpret: async () => { throw new KeyNotSet('LLM'); } };
  const client = new Anthropic({
    apiKey: env.anthropicKey,
    // Pinned like the other adapters' URLs, so an ANTHROPIC_BASE_URL in the shell cannot send the key elsewhere.
    baseURL: 'https://api.anthropic.com',
    // One attempt inside the app's one wait: the SDK would otherwise retry timeouts and multiply it.
    maxRetries: 0,
    timeout: env.anthropicTimeoutMs,
    fetch: (input, init) => doFetch(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, init),
    // Prompts and answers hold what people said: no SDK logging, no trace spans and no trace headers, whatever the environment says.
    logLevel: 'off',
    openTelemetry: { traces: false, propagation: false },
  });
  const { fast, smart } = tiersFrom(env);

  /** One request. No temperature, top_p or top_k (Haiku 5.5 and Sonnet 5.5 reject them) and no prefill: the schema shapes the answer. */
  async function send(tier: ClaudeSettings, ctx: Pick<InterpretContext, 'lang' | 'skillId'>, content: string, maxTokens: number): Promise<Reply> {
    const thinking = thinkingParam(tier.model, tier.thinking);
    const body = {
      model: tier.model,
      max_tokens: maxTokens,
      system: systemBlocks(ctx, tier.cacheTtl),
      messages: [{ role: 'user' as const, content }],
      ...(thinking ? { thinking } : {}),
      output_config: { effort: tier.effort, format: { type: 'json_schema' as const, schema: ANTHROPIC_SCHEMA } },
    };
    const opts = { timeout: tier.timeoutMs };
    try {
      // Sonnet 5.5 can decline in a few categories; the server-side fallback re-runs the same request on another model.
      if (hasServerFallback(tier.model)) return (await client.beta.messages.create({ ...body, betas: [FALLBACK_BETA], fallbacks: 'default' }, opts)) as unknown as Reply;
      return (await client.messages.create(body, opts)) as unknown as Reply;
    } catch (e) {
      throw upstreamFrom(e);
    }
  }

  return {
    async interpret(text, ctx) {
      const tier = smart && wantsSmart(text, ctx) ? smart : fast;
      const msg = await send(tier, ctx, turnMessage(text, ctx), MAX_TOKENS);
      // A refusal (Haiku has no server-side fallback) or a cut-off answer: let the offline rules handle the turn.
      if (msg.stop_reason !== 'end_turn') return null;
      // Read by type: a reply can start with a thinking block (empty under the default display).
      const block = msg.content.find((b) => b.type === 'text');
      const out = sanitize(toMaps(parseJson(block?.text)), ctx);
      return out && { ...out, usage: usageOf(msg.usage, tier.model) };
    },
    async warm(ctx) {
      // Every model in use, with the settings of real turns: the cache entry is keyed on them too.
      const tiers = smart ? [fast, smart] : [fast];
      const replies = await Promise.all(tiers.map((t) => send(t, ctx, 'Warm-up: no sentence yet.', WARM_MAX_TOKENS)));
      return replies
        .map((r, k) => usageOf(r.usage, tiers[k].model))
        .reduce((a, b) => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, model: a.model === b.model ? a.model : `${a.model}+${b.model}` }));
    },
  };
}

/** Test double for the vendor: a fake network that answers like the Messages API with `output` as the JSON text. */
export function mockAnthropicFetch(output: unknown, stopReason: Anthropic.StopReason = 'end_turn', usage: Partial<Anthropic.Usage> = {}): FetchLike {
  return async () =>
    new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-5-5',
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'text', text: typeof output === 'string' ? output : JSON.stringify(output) },
        ],
        stop_reason: stopReason,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...usage },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
}
