import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../middleware';
import { rightHops } from '../lib/forwarded';
import { clientIp, FORWARDED_COPY } from '../lib/server';
import { TRUST_PROXY_MAX } from '../lib/env';

const req = (method: string, origin?: string) =>
  new NextRequest('http://app.test/api/say', { method, headers: { host: 'app.test', ...(origin ? { origin } : {}) } });

describe('origin check', () => {
  it('lets our own pages and tools without an Origin through', () => {
    expect(middleware(req('POST', 'http://app.test')).status).toBe(200);
    expect(middleware(req('POST')).status).toBe(200);
  });
  it('rejects a state-changing call from another site', () => {
    expect(middleware(req('POST', 'http://evil.test')).status).toBe(403);
    expect(middleware(req('POST', 'not a url')).status).toBe(403);
  });
  it('does not touch reads', () => {
    expect(middleware(req('GET', 'http://evil.test')).status).toBe(200);
  });
});

describe('X-Forwarded-For', () => {
  const call = (headers: Record<string, string>) =>
    middleware(new NextRequest('http://app.test/api/submit', { method: 'POST', headers: { host: 'app.test', ...headers } }));
  /** The request headers the route will see, as Next's middleware passes them on. */
  const passed = (res: Response) => {
    const names = (res.headers.get('x-middleware-override-headers') ?? '').split(',').filter(Boolean);
    return Object.fromEntries(names.map((n) => [n, res.headers.get(`x-middleware-request-${n}`)]));
  };

  it('keeps the incoming header aside and removes it, so Next fills it with the connection address', () => {
    const seen = passed(call({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'x-real-ip': '203.0.113.9' }));
    expect(seen['x-fm-forwarded-for']).toBe('203.0.113.9, 10.0.0.1');
    expect(seen).not.toHaveProperty('x-forwarded-for');
    expect(seen).not.toHaveProperty('x-real-ip');
  });

  it('keeps the right end of an oversized header, so padding cannot push out the address the proxy added', () => {
    // A client behind one proxy pads the header past any length limit and puts the address it wants just before the end;
    // the proxy then appends the client's real address on the right.
    const padded = (claimed: string) => `${'10.9.8.7, '.repeat(400)}${claimed}, 198.51.100.23`;
    expect(padded('x').length).toBeGreaterThan(4000);
    const seen = passed(call({ 'x-forwarded-for': padded('203.0.113.66') }));
    const copy = seen[FORWARDED_COPY] ?? '';
    expect(copy.split(', ')).toHaveLength(TRUST_PROXY_MAX + 1);
    expect(copy.endsWith('203.0.113.66, 198.51.100.23')).toBe(true);
    // As the route sees it behind one proxy (TRUST_PROXY=1): the copy, then Next's own X-Forwarded-For (the proxy).
    const route = (claimed: string) =>
      new Request('http://app.test/api/submit', { headers: { [FORWARDED_COPY]: passed(call({ 'x-forwarded-for': padded(claimed) }))[FORWARDED_COPY] ?? '', 'x-forwarded-for': '10.0.0.2' } });
    for (const claimed of ['203.0.113.1', '203.0.113.2', 'a'.repeat(900)]) expect(clientIp(route(claimed), 1)).toBe('198.51.100.23');
    // One huge entry is cut to 64 characters; an empty header leaves no copy.
    expect(rightHops(`${'b'.repeat(5000)}`)).toBe('b'.repeat(64));
    expect(passed(call({ 'x-forwarded-for': ' , ,' }))).not.toHaveProperty(FORWARDED_COPY);
  });

  it('a client cannot plant its own copy', () => {
    expect(passed(call({ 'x-fm-forwarded-for': '1.2.3.4' }))).not.toHaveProperty('x-fm-forwarded-for');
    expect(passed(call({ 'x-fm-forwarded-for': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' }))['x-fm-forwarded-for']).toBe('5.6.7.8');
  });
});
