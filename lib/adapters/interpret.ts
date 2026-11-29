import type { Env } from '../env';
import { buildSystemPrompt, sanitize, turnMessage } from './prompt';
import { KeyNotSet, UpstreamError, failFrom, isTimeout, type FetchLike, type InterpretAdapter, type InterpretResult, type ModelUsage } from './types';

export { sanitize };

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
}

export function geminiInterpret(env: Env, doFetch: FetchLike = fetch): InterpretAdapter {
  return {
    async interpret(text, ctx) {
      let r: Response;
      try {
        r = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`, {
          method: 'POST',
          signal: AbortSignal.timeout(env.llmTimeoutMs),
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.geminiKey },
          body: JSON.stringify({
            // The same split as Claude's: a stable instruction per form and language, then the turn. Gemini caches long prefixes by itself.
            systemInstruction: { parts: [{ text: buildSystemPrompt(ctx) }] },
            contents: [{ role: 'user', parts: [{ text: turnMessage(text, ctx) }] }],
            generationConfig: {
              temperature: 0,
              responseMimeType: 'application/json',
              // Thinking models are slow, and labelling a sentence needs none of it.
              ...(env.geminiThinking
                ? { thinkingConfig: { thinkingLevel: env.geminiThinking } }
                : /2\.5-flash/.test(env.geminiModel) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
          }),
        });
      } catch (e) {
        throw new UpstreamError('language model unreachable', isTimeout(e) ? 'timeout' : 'vendor');
      }
      if (!r.ok) throw await failFrom(r, 'language model');
      const j = (await r.json().catch(() => ({}))) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
      };
      const out = sanitize(parseJson(j.candidates?.[0]?.content?.parts?.[0]?.text), ctx, text);
      const u = j.usageMetadata;
      const usage: ModelUsage = { input: n(u?.promptTokenCount) - n(u?.cachedContentTokenCount), output: n(u?.candidatesTokenCount), cacheRead: n(u?.cachedContentTokenCount), cacheWrite: 0 };
      return out && { ...out, usage };
    },
  };
}

export function groqInterpret(env: Env, doFetch: FetchLike = fetch): InterpretAdapter {
  return {
    async interpret(text, ctx) {
      let r: Response;
      try {
        r = await doFetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(env.llmTimeoutMs),
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.groqKey}` },
          body: JSON.stringify({
            model: env.groqModel,
            temperature: 0,
            response_format: { type: 'json_object' },
            // gpt-oss models reason before they answer. Labelling one sentence needs little of it, and "low" keeps the reply fast.
            ...(/gpt-oss/.test(env.groqModel) ? { reasoning_effort: 'low' } : {}),
            messages: [
              { role: 'system', content: buildSystemPrompt(ctx) },
              { role: 'user', content: turnMessage(text, ctx) },
            ],
          }),
        });
      } catch (e) {
        throw new UpstreamError('language model unreachable', isTimeout(e) ? 'timeout' : 'vendor');
      }
      if (!r.ok) throw await failFrom(r, 'language model');
      const j = (await r.json().catch(() => ({}))) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
      };
      const out = sanitize(parseJson(j.choices?.[0]?.message?.content), ctx, text);
      const u = j.usage;
      const cached = n(u?.prompt_tokens_details?.cached_tokens);
      const usage: ModelUsage = { input: n(u?.prompt_tokens) - cached, output: n(u?.completion_tokens), cacheRead: cached, cacheWrite: 0 };
      return out && { ...out, usage };
    },
  };
}

export const noKeyInterpret: InterpretAdapter = {
  async interpret() {
    throw new KeyNotSet('LLM');
  },
};

export const mockInterpret = (result: InterpretResult | null): InterpretAdapter => ({ interpret: async () => result });

/** Claude's adapter and its SDK load on first use, so routes that never call it (say, stt) do not load them. */
function lazyAnthropic(env: Env, doFetch?: FetchLike): InterpretAdapter {
  let adapter: Promise<InterpretAdapter> | undefined;
  const load = () => (adapter ??= import('./anthropic').then((m) => m.anthropicInterpret(env, doFetch)));
  return {
    async interpret(text, ctx) {
      return (await load()).interpret(text, ctx);
    },
    async warm(ctx) {
      const a = await load();
      return a.warm ? a.warm(ctx) : null;
    },
  };
}

export function createInterpret(env: Env, doFetch?: FetchLike): InterpretAdapter {
  if (env.llmProvider === 'gemini' && env.geminiKey) return geminiInterpret(env, doFetch);
  if (env.llmProvider === 'groq' && env.groqKey) return groqInterpret(env, doFetch);
  if (env.llmProvider === 'anthropic' && env.anthropicKey) return lazyAnthropic(env, doFetch);
  return noKeyInterpret;
}
