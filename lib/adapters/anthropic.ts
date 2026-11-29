/**
 * Claude (Anthropic) labelling of one unclear sentence. Server only: imported by lib/adapters/interpret.ts.
 * The answer is untrusted like every model's: it is reshaped and passed through the same sanitize() as the others.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Env } from '../env';
import { LLM_INTENTS } from '../thresholds';
import { buildSystemPrompt, currentMoment, sanitize } from './prompt';
import { KeyNotSet, UpstreamError, type FetchLike, type InterpretAdapter, type InterpretContext } from './types';

/**
 * Room for adaptive thinking plus the small JSON answer. Thinking counts toward this cap; a response cut off by it
 * is dropped, and the app falls back to its offline rules.
 */
const MAX_TOKENS = 1024;

const item = (props: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });

/**
 * Structured outputs need a closed schema (every object has `required` and `additionalProperties: false`), so the
 * free-form maps of the other providers become lists here: fields as {id, value}, docs as {id, has}.
 */
export const ANTHROPIC_SCHEMA = item({
  intent: { type: 'string', enum: [...LLM_INTENTS, 'unknown'] },
  value: { type: 'string' },
  fields: { type: 'array', items: item({ id: { type: 'string' }, value: { type: 'string' } }) },
  docs: { type: 'array', items: item({ id: { type: 'string' }, has: { type: 'boolean' } }) },
  service: { type: 'string' },
  faq: { type: 'string' },
  confidence: { type: 'number' },
});

const SHAPE_NOTE = `
In your JSON, "fields" is a list of {"id": field id, "value": literal text} and "docs" is a list of {"id": paper id, "has": true or false}. Use an empty list when there is nothing to put in one.`;

const userMessage = (text: string, ctx: InterpretContext) => `${currentMoment(ctx)}\nLanguage shown on screen: ${ctx.lang}\nPerson said: ${text}`;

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
    timeout: env.llmTimeoutMs,
    fetch: (input, init) => doFetch(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, init),
    // Prompts and answers hold what people said: no SDK logging, no trace spans and no trace headers, whatever the environment says.
    logLevel: 'off',
    openTelemetry: { traces: false, propagation: false },
  });
  return {
    async interpret(text, ctx) {
      let msg: Anthropic.Message;
      try {
        msg = await client.messages.create({
          model: env.anthropicModel,
          max_tokens: MAX_TOKENS,
          // Stable instruction first; the per-turn moment goes with the sentence. No temperature: Haiku 5.5 rejects it.
          system: buildSystemPrompt(ctx, { withMoment: false }) + SHAPE_NOTE,
          messages: [{ role: 'user', content: userMessage(text, ctx) }],
          // Thinking stays adaptive (the default); low effort keeps it short or skips it for a one-line label.
          output_config: { effort: 'low', format: { type: 'json_schema', schema: ANTHROPIC_SCHEMA } },
        });
      } catch (e) {
        throw upstreamFrom(e);
      }
      // A refusal (Haiku has no server-side fallback) or a cut-off answer: let the offline rules handle the turn.
      if (msg.stop_reason !== 'end_turn') return null;
      const block = msg.content.find((b) => b.type === 'text');
      return sanitize(toMaps(parseJson(block?.type === 'text' ? block.text : undefined)), ctx);
    },
  };
}

/** Test double for the vendor: a fake network that answers like the Messages API with `output` as the JSON text. */
export function mockAnthropicFetch(output: unknown, stopReason: Anthropic.StopReason = 'end_turn'): FetchLike {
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
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
}
