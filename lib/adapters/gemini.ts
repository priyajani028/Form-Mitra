/**
 * Gemini understanding of one sentence. Server only: chosen by createInterpret (lib/adapters/interpret.ts). The answer is
 * untrusted like every model's: it passes through sanitize().
 */
import type { Env } from '../env';
import { buildSystemPrompt, turnMessage } from './prompt';
import { parseJson, sanitize } from './sanitize';
import { UpstreamError, failFrom, isTimeout, tokenCount, type FetchLike, type InterpretAdapter, type ModelUsage } from './types';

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
      const out = sanitize(parseJson(j.candidates?.[0]?.content?.parts?.[0]?.text), ctx);
      const u = j.usageMetadata;
      const cached = tokenCount(u?.cachedContentTokenCount);
      const usage: ModelUsage = { input: tokenCount(u?.promptTokenCount) - cached, output: tokenCount(u?.candidatesTokenCount), cacheRead: cached, cacheWrite: 0 };
      return out && { ...out, usage };
    },
  };
}
