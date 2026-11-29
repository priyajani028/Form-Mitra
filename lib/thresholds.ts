/** Shared by the browser and the server. Below ASK_BELOW the app ignores the model; below FLAG_BELOW it asks the person to confirm. */
export const ASK_BELOW = 0.6;
export const FLAG_BELOW = 0.85;

/**
 * The only intents a model may return. Anything else is discarded. The model only labels what was said:
 * the conversation engine decides what happens, and every value is re-checked by the same parsers as typed input.
 */
export const LLM_INTENTS = [
  'yes', 'no', 'repeat', 'slow', 'back', 'why', 'what', 'where', 'dont_have', 'skip', 'change',
  'question', 'doc', 'service', 'value', 'partial', 'spell',
] as const;
export type LlmIntent = (typeof LLM_INTENTS)[number];

export function isLlmIntent(v: unknown): v is LlmIntent {
  return typeof v === 'string' && (LLM_INTENTS as readonly string[]).includes(v);
}

/** After this long with no tap, key press or spoken answer, the session is wiped and the welcome screen returns. */
export const IDLE_WIPE_MS = 5 * 60 * 1000;

/** How long the server waits for the language model, unless LLM_TIMEOUT_MS says otherwise (lib/env.ts). */
export const LLM_TIMEOUT_DEFAULT_MS = 6000;
/** The browser waits this much longer than the server, so the server's own answer (or its timeout) arrives first. */
export const CLIENT_MARGIN_MS = 1000;

/** How long the browser waits for /api/interpret: the server's timeout from /api/health, plus the margin. */
export function clientAbortMs(serverMs?: number): number {
  const base = typeof serverMs === 'number' && Number.isFinite(serverMs) && serverMs > 0 ? serverMs : LLM_TIMEOUT_DEFAULT_MS;
  return base + CLIENT_MARGIN_MS;
}
