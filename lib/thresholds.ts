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
