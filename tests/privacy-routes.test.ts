import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SKILLS } from '../lib/skills';
import type { Skill } from '../lib/types';

/** The routes are tested with recording test doubles in place of the vendors. */
const seen: string[] = [];
let transcript = '';
vi.mock('../lib/adapters', () => ({
  getAdapters: () => ({
    stt: { transcribe: async () => transcript },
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

/** A made-up pack with a field that takes 12-digit property numbers. */
const longPack: Skill = {
  ...SKILLS[0],
  id: 'test-long-numbers',
  fields: [{ ...SKILLS[0].fields[0], id: 'tenement_no', type: 'text', allowLongNumbers: true }, SKILLS[0].fields[1]],
};
beforeAll(() => void SKILLS.push(longPack));
afterAll(() => void SKILLS.splice(SKILLS.indexOf(longPack), 1));

const ip = () => ({ 'x-forwarded-for': `t-${Math.random()}` });
async function interpret(text: string, ctx: Record<string, unknown>): Promise<string | undefined> {
  const req = new Request('http://app.test/api/interpret', { method: 'POST', headers: { 'content-type': 'application/json', ...ip() }, body: JSON.stringify({ text, ctx }) });
  expect((await interpretPost(req)).status).toBe(200);
  return seen.at(-1);
}
async function stt(said: string, fields: Record<string, string> = {}): Promise<unknown> {
  transcript = said;
  const fd = new FormData();
  fd.append('file', new Blob(['a'], { type: 'audio/webm' }), 'turn.webm');
  fd.append('lang', 'hi');
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return (await sttPost(new Request('http://app.test/api/stt', { method: 'POST', body: fd, headers: ip() }))).json();
}

describe('the server hides private numbers too (D9)', () => {
  it('never passes an Aadhaar- or mobile-shaped number to the language model', async () => {
    expect(await interpret('my aadhaar is 1234 5678 9012 and reg B/2019/04821', { lang: 'en' })).toBe('my aadhaar is •••• and reg B/2019/04821');
  });

  it('hides a spoken number in the transcript before it leaves the server', async () => {
    expect(await stt('mera mobile 98765 43210 hai')).toEqual({ text: 'mera mobile •••• hai' });
  });
});

describe('a field that takes long numbers (looked up on the server, never trusted from the request)', () => {
  const asked = { lang: 'en', skillId: longPack.id, fieldId: 'tenement_no', awaiting: 'value' };

  it('lets the model see a long property number for that field, but never an Aadhaar or mobile number', async () => {
    expect(await interpret('tenement 1234 5678 9012', asked)).toBe('tenement 1234 5678 9012');
    expect(await interpret('my mobile 98765 43210', asked)).toBe('my mobile ••••');
    expect(await interpret('2345 6789 0124', asked)).toBe('••••');
  });

  it('masks as usual for any other field, a confirm turn, or a flag the request sends itself', async () => {
    expect(await interpret('1234 5678 9012', { ...asked, fieldId: 'correct_name' })).toBe('••••');
    expect(await interpret('1234 5678 9012', { ...asked, awaiting: 'confirm' })).toBe('••••');
    expect(await interpret('1234 5678 9012', { lang: 'en', skillId: 'birth-cert-name-correction', fieldId: 'reg_no', awaiting: 'value', allowLongNumbers: true })).toBe('••••');
  });

  it('keeps a long property number in the transcript only when the browser names that field', async () => {
    expect(await stt('tenement 1234 5678 9012', { skillId: longPack.id, fieldId: 'tenement_no' })).toEqual({ text: 'tenement 1234 5678 9012' });
    expect(await stt('mobile 98765 43210', { skillId: longPack.id, fieldId: 'tenement_no' })).toEqual({ text: 'mobile ••••' });
    expect(await stt('tenement 1234 5678 9012')).toEqual({ text: 'tenement ••••' });
    expect(await stt('tenement 1234 5678 9012', { skillId: longPack.id, fieldId: 'correct_name', allowLongNumbers: 'true' })).toEqual({ text: 'tenement ••••' });
  });
});

describe('the real tenement number field, through both routes', () => {
  const asked = { lang: 'en', skillId: 'property-name-transfer', fieldId: 'tenement_no', awaiting: 'value' };
  it('keeps the tenement number and still hides a mobile number', async () => {
    expect(await interpret('tenement 1234 5678 9012', asked)).toBe('tenement 1234 5678 9012');
    expect(await interpret('tenement 1234 5678 9012 mobile 98765 43210', asked)).toBe('tenement 1234 5678 9012 mobile ••••');
    expect(await stt('1234 5678 9012', { skillId: 'property-name-transfer', fieldId: 'tenement_no' })).toEqual({ text: '1234 5678 9012' });
    expect(await stt('98765 43210', { skillId: 'property-name-transfer', fieldId: 'tenement_no' })).toEqual({ text: '••••' });
  });
});
