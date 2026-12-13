/**
 * Groq understanding of one sentence. Server only: chosen by createInterpret (lib/adapters/interpret.ts). The answer is
 * untrusted like every model's: it passes through sanitize().
 */
import type { Env } from '../env';
import { buildSystemPrompt, turnMessage } from './prompt';
import { parseJson, sanitize } from './sanitize';
import { UpstreamError, failFrom, isTimeout, tokenCount, type FetchLike, type InterpretAdapter, type ModelUsage } from './types';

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
      const out = sanitize(parseJson(j.choices?.[0]?.message?.content), ctx);
      const u = j.usage;
      const cached = tokenCount(u?.prompt_tokens_details?.cached_tokens);
      const usage: ModelUsage = { input: tokenCount(u?.prompt_tokens) - cached, output: tokenCount(u?.completion_tokens), cacheRead: cached, cacheWrite: 0 };
      return out && { ...out, usage };
    },
  };
}
