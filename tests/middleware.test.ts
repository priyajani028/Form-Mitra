import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../middleware';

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
