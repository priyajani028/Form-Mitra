import { describe, expect, it, vi } from 'vitest';

/** The routes are tested with recording test doubles in place of the vendors. */
const seen: string[] = [];
vi.mock('../lib/adapters', () => ({
  getAdapters: () => ({
    stt: { transcribe: async () => 'mera mobile 98765 43210 hai' },
    tts: { speak: async () => ({ audio: '', mime: 'audio/mpeg' }) },
    interpret: {
      interpret: async (text: string) => {
        seen.push(text);
        return { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', faq: '', confidence: 0 };
      },
    },
  }),
}));

const { POST: interpretPost } = await import('../app/api/interpret/route');
const { POST: sttPost } = await import('../app/api/stt/route');

describe('the server hides private numbers too (D9)', () => {
  it('never passes an Aadhaar- or mobile-shaped number to the language model', async () => {
    const req = new Request('http://app.test/api/interpret', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `t-${Math.random()}` },
      body: JSON.stringify({ text: 'my aadhaar is 1234 5678 9012 and reg B/2019/04821', ctx: { lang: 'en' } }),
    });
    expect((await interpretPost(req)).status).toBe(200);
    expect(seen.at(-1)).toBe('my aadhaar is •••• and reg B/2019/04821');
  });

  it('hides a spoken number in the transcript before it leaves the server', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['a'], { type: 'audio/webm' }), 'turn.webm');
    fd.append('lang', 'hi');
    const res = await sttPost(new Request('http://app.test/api/stt', { method: 'POST', body: fd, headers: { 'x-forwarded-for': `t-${Math.random()}` } }));
    expect(await res.json()).toEqual({ text: 'mera mobile •••• hai' });
  });
});
