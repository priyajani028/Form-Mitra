/**
 * Which optional services failed when they were last used in this tab: the speech service (listening), the voice, the
 * model. A key that is not set is known from /api/health; this is for a key that is set but whose service does not answer
 * (no internet, the vendor down, the key refused, credit used up). Each next success clears it. Nothing is stored.
 */
export type Service = 'stt' | 'tts' | 'llm';

const down = new Set<Service>();
const listeners = new Set<() => void>();

export function markService(s: Service, ok: boolean): void {
  if (ok === !down.has(s)) return;
  if (ok) down.delete(s);
  else down.add(s);
  for (const f of Array.from(listeners)) f();
}

export const servicesDown = (): Set<Service> => new Set(down);

export function onServiceChange(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
