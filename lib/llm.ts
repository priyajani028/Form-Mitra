/**
 * What the browser and the server share about the language model's reply, and the warm-up call. No vendor code and no key:
 * safe to import from the engine and from client components.
 */
import type { AckId, Lang } from './types';

/**
 * The acknowledgements a model may pick (contract C3), said from i18n `ack.<id>` before the next question. Short, warm and
 * gender-neutral in all three languages; fixed texts, so their audio can be cached like any prepared line.
 */
export const ACK_IDS: readonly AckId[] = ['ok', 'thanks', 'got_it', 'noted', 'good'];
export const isAckId = (v: unknown): v is AckId => typeof v === 'string' && (ACK_IDS as readonly string[]).includes(v);
/** A fixed holding line ("One moment.") for a turn that waits on the model. Not a model choice: the client says it. */
export const HOLD_KEY = 'ack.one_moment';

/* ---------------------------- warm-up ---------------------------- */

/** The browser asks for the same form and language at most this often; the server keeps its own, longer, window. */
export const WARM_AGAIN_MS = 4 * 60_000;
const warmedAt = new Map<string, number>();

/**
 * Fire-and-forget: asks the server to load the model's instruction for this form and language into the prompt cache, so
 * the person's first sentence about the form is answered warm. Call it when a form is chosen (and with null at the welcome
 * screen), only when /api/health says a model is on. It never throws and never delays the caller; nothing comes back.
 */
export function warmModel(
  skillId: string | null,
  lang: Lang,
  opts: { fetch?: (url: string, init: RequestInit) => Promise<Response>; now?: number } = {},
): Promise<void> {
  const key = `${skillId ?? ''}|${lang}`;
  const now = opts.now ?? Date.now();
  const last = warmedAt.get(key);
  if (last !== undefined && now - last < WARM_AGAIN_MS) return Promise.resolve();
  warmedAt.set(key, now);
  const send = opts.fetch ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!send) return Promise.resolve();
  return Promise.resolve()
    .then(() =>
      send('/api/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warm: true, ctx: { lang, skillId } }),
        keepalive: true,
      }),
    )
    .then(
      () => undefined,
      () => undefined,
    );
}

/** Tests only: forgets which forms were warmed. */
export function resetWarmed(): void {
  warmedAt.clear();
}
