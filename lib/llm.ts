/**
 * What the browser and the server share about the language model, and the warm-up call. No vendor code and no key:
 * safe to import from the engine and from client components.
 */
import type { Lang } from './types';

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
