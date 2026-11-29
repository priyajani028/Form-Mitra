import type { Env } from '../env';
import { buildSystemPrompt, sanitize } from './prompt';
import { KeyNotSet, UpstreamError, failFrom, isTimeout, type FetchLike, type InterpretAdapter, type InterpretContext, type InterpretResult } from './types';

export { sanitize };

const userMessage = (text: string, ctx: InterpretContext) => `Language shown on screen: ${ctx.lang}\nPerson said: ${text}`;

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
            systemInstruction: { parts: [{ text: buildSystemPrompt(ctx) }] },
            contents: [{ role: 'user', parts: [{ text: userMessage(text, ctx) }] }],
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
      const j = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return sanitize(parseJson(j.candidates?.[0]?.content?.parts?.[0]?.text), ctx);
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
              { role: 'user', content: userMessage(text, ctx) },
            ],
          }),
        });
      } catch (e) {
        throw new UpstreamError('language model unreachable', isTimeout(e) ? 'timeout' : 'vendor');
      }
      if (!r.ok) throw await failFrom(r, 'language model');
      const j = (await r.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
      return sanitize(parseJson(j.choices?.[0]?.message?.content), ctx);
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
  return {
    async interpret(text, ctx) {
      adapter ??= import('./anthropic').then((m) => m.anthropicInterpret(env, doFetch));
      return (await adapter).interpret(text, ctx);
    },
  };
}

export function createInterpret(env: Env, doFetch?: FetchLike): InterpretAdapter {
  if (env.llmProvider === 'gemini' && env.geminiKey) return geminiInterpret(env, doFetch);
  if (env.llmProvider === 'groq' && env.groqKey) return groqInterpret(env, doFetch);
  if (env.llmProvider === 'anthropic' && env.anthropicKey) return lazyAnthropic(env, doFetch);
  return noKeyInterpret;
}
