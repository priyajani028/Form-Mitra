/**
 * The model adapter factory. createInterpret() picks the provider LLM_PROVIDER names when its key is set: Claude
 * (lib/adapters/anthropic.ts, loaded on first use), Gemini (gemini.ts) or Groq (groq.ts); otherwise noKeyInterpret, which
 * throws KeyNotSet so the offline rules answer. Every provider gets the same instruction (prompt.ts) and its answer goes
 * through the same sanitize() (sanitize.ts). mockInterpret is the test double.
 */
import { activeLlm, type Env } from '../env';
import { geminiInterpret } from './gemini';
import { groqInterpret } from './groq';
import { KeyNotSet, type FetchLike, type InterpretAdapter, type InterpretResult } from './types';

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

/** The adapter for the provider in use (lib/env.ts activeLlm), or noKeyInterpret, so the offline rules answer. */
export function createInterpret(env: Env, doFetch?: FetchLike): InterpretAdapter {
  switch (activeLlm(env)) {
    case 'gemini':
      return geminiInterpret(env, doFetch);
    case 'groq':
      return groqInterpret(env, doFetch);
    case 'anthropic':
      return lazyAnthropic(env, doFetch);
    default:
      return noKeyInterpret;
  }
}
