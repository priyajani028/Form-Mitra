/**
 * The X-Forwarded-For handling shared by middleware.ts and lib/server.ts clientIp: the middleware keeps the incoming
 * header's right end under FORWARDED_COPY, and clientIp reads the client's address from there, at most TRUST_PROXY_MAX hops
 * from the right. No imports, so the middleware stays small.
 */

/** The most proxies TRUST_PROXY may name: more than this is a mistake, not a real chain. middleware.ts keeps one more hop than this. */
export const TRUST_PROXY_MAX = 5;

/** Where middleware.ts keeps the X-Forwarded-For the request arrived with (it overwrites any copy a client sent). */
export const FORWARDED_COPY = 'x-fm-forwarded-for';

/** The longest entry kept from the header, and the longest address the rate limits count. */
export const HOP_MAX_CHARS = 64;

/**
 * The right end of an X-Forwarded-For: its last TRUST_PROXY_MAX + 1 entries, each at most HOP_MAX_CHARS characters. The
 * proxies add their entries on the right, and lib/server.ts clientIp reads at most TRUST_PROXY_MAX hops from there, so this
 * is all it can need. Whatever a client pads on the left is dropped, however long, and can never push the proxies' entries out.
 */
export function rightHops(forwarded: string): string {
  return forwarded
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(-(TRUST_PROXY_MAX + 1))
    .map((x) => x.slice(0, HOP_MAX_CHARS))
    .join(', ');
}
