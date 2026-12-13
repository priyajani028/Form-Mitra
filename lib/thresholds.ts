/**
 * The numbers the app's behaviour is tuned by, shared by the browser and the server: how sure a heard answer must be, how
 * many tries before typing is offered, the model's acknowledgement, the idle and countdown timers, the model's timeout, and
 * how long a silence ends a spoken turn.
 */

/**
 * How sure (0 to 1) a heard answer must be to act on. It has two uses:
 * - the model's label: below this, the app ignores the model and the offline rules decide (lib/turn.ts);
 * - a yes or no to a value read back: below this, the engine asks again and the value keeps waiting (confirmUnsure in
 *   lib/engine/fields.ts).
 */
export const ASK_BELOW = 0.6;
/** A value heard by speech below this is read back as "Did you say …?" so the person confirms it. */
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

/**
 * Failed tries at one field (an unclear value, or a value turned down) before the screen offers typing or the keypad and
 * the desk helper, and Mitra says so.
 */
export const TRIES_BEFORE_TYPING = 2;

/**
 * The model's short acknowledgement ("Got it.", "સમજાઈ ગયું.") before the next question, after an answer it understood.
 * It is dropped whenever it fails the guards (lib/adapters/guards.ts) or the turn did not move forward. false turns it off.
 */
export const LLM_ACK = true;

/** After this long with no tap, key press or spoken answer, the session is wiped and the welcome screen returns. */
export const IDLE_WIPE_MS = 5 * 60 * 1000;
/** The print page counts this long down on screen, then wipes the session and returns to the welcome screen. */
export const PRINT_RETURN_MS = 120_000;
/**
 * The token screen counts this long down, then wipes the session and returns to the welcome screen. Longer than the print
 * page: the person has to take in a four-digit number (hear it, perhaps write it down or ask for it again) before walking to
 * the counter, and the screen shows only the number and the papers, no answers. Short enough that the next person in the
 * queue does not find it still up on a shared tablet.
 */
export const TOKEN_RETURN_MS = 180_000;

/** How long the server waits for the language model, unless LLM_TIMEOUT_MS says otherwise (lib/env.ts). */
export const LLM_TIMEOUT_DEFAULT_MS = 6000;
/** The browser waits this much longer than the server, so the server's own answer (or its timeout) arrives first. */
export const CLIENT_MARGIN_MS = 1000;

/** How long the browser waits for /api/interpret: the server's timeout from /api/health, plus the margin. */
export function clientAbortMs(serverMs?: number): number {
  const base = typeof serverMs === 'number' && Number.isFinite(serverMs) && serverMs > 0 ? serverMs : LLM_TIMEOUT_DEFAULT_MS;
  return base + CLIENT_MARGIN_MS;
}

/* ---------------------- listening: when silence ends a turn ---------------------- */

/**
 * How long a pause ends the person's turn (server listening, which detects silence itself). Short for a plain yes/no,
 * longer for names, where people pause between words. A skill field may set its own `silenceMs`.
 * Browser recognition cannot be told this: Chrome decides the end of speech itself (continuous mode with our own timer
 * would allow it, but it repeats results on Android Chrome, so it is not used). There only MAX_TURN_MS and NO_SPEECH_MS apply.
 */
export const SILENCE_MS = { yesNo: 600, default: 800, name: 1500 } as const;
/** A skill's own `silenceMs` is kept inside this range. */
export const SILENCE_MS_MIN = 300;
export const SILENCE_MS_MAX = 4000;
/** The longest one turn may run, and how long to wait for the first sound before giving up. */
export const MAX_TURN_MS = 12_000;
export const NO_SPEECH_MS = 6_000;
/** Microphone level (RMS, 0 to 1) above which the server listener counts a frame as speech. */
export const VOICE_RMS = 0.02;

/**
 * The silence that ends the next turn, from what the engine is waiting for. Takes plain values so it stays independent of any form:
 * a yes/no step (eligibility questions, "is this the service you want?") gets the short wait; a field's value gets the field's own
 * `silenceMs`, else the long wait for names, else the default. Confirming a value stays at the default, because a correction
 * ("no, it is Aarav") often follows the "no".
 */
export function silenceMsFor(
  s: { step: string; awaiting: string },
  field?: { type: string; silenceMs?: number } | null,
): number {
  if (s.step === 'GATES' || s.step === 'REQUEST') return SILENCE_MS.yesNo;
  if (s.step === 'FIELDS' && s.awaiting === 'value' && field) {
    if (typeof field.silenceMs === 'number' && Number.isFinite(field.silenceMs)) {
      return Math.min(SILENCE_MS_MAX, Math.max(SILENCE_MS_MIN, Math.round(field.silenceMs)));
    }
    if (field.type === 'person_name') return SILENCE_MS.name;
  }
  return SILENCE_MS.default;
}

/** The most proxies TRUST_PROXY may name: more than this is a mistake, not a real chain. middleware.ts keeps one more hop than this. */
export const TRUST_PROXY_MAX = 5;
