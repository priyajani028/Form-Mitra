import { TRUST_PROXY_MAX } from './thresholds';

/**
 * The right end of an X-Forwarded-For: its last TRUST_PROXY_MAX + 1 entries, each at most 64 characters. The proxies add
 * their entries on the right, and lib/server.ts clientIp reads at most TRUST_PROXY_MAX hops from there, so this is all
 * it can need. Whatever a client pads on the left is dropped, however long, and can never push the proxies' entries out.
 */
export function rightHops(forwarded: string): string {
  return forwarded
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(-(TRUST_PROXY_MAX + 1))
    .map((x) => x.slice(0, 64))
    .join(', ');
}
