import 'server-only';
import { noStoreJson } from '../../server';
import { StoreError } from './types';

/**
 * A store failure as a response: 503, and one log line with its code only, never a value. Used by POST /api/submit, and
 * by the desk routes, which pass deskJson (lib/desk/server.ts).
 */
export function storeFailure(e: unknown, reply: (body: unknown, init?: ResponseInit) => Response = noStoreJson): Response {
  const code = e instanceof StoreError ? e.code : 'failed';
  if (process.env.NODE_ENV !== 'test') console.error(`[store] ${code}${e instanceof StoreError && e.status ? ` ${e.status}` : ''}`);
  return reply({ error: 'store_unavailable', code }, { status: 503 });
}
