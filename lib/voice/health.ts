/**
 * Which server upgrades are on (/api/health): the server's speech to text, its voice, and the model. Read once when a page
 * starts (loadHealth); every other part of the voice layer asks getHealth(). Until then, and when the server cannot be
 * reached, everything runs on the browser.
 */
import type { Health } from '../types';

let health: Health = { stt: false, tts: false, llm: false };
export const getHealth = (): Health => health;

export async function loadHealth(): Promise<Health> {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' });
    if (r.ok) health = (await r.json()) as Health;
  } catch {
    /* offline or server down: stay on browser providers */
  }
  return health;
}
