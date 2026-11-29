import { describe, expect, it, vi } from 'vitest';

/** LLM_ACK in lib/thresholds.ts switches the model's acknowledgement off without touching anything else. */
vi.mock('../lib/thresholds', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/thresholds')>()), LLM_ACK: false }));

const { newSession, step } = await import('../lib/engine');

describe('the acknowledgement switch', () => {
  it('drops the acknowledgement when LLM_ACK is false', () => {
    const on = step(newSession('en'), { intent: 'service', text: 'income certificate', value: 'income-certificate', ack: 'good' });
    expect(on.session.step).toBe('REQUEST');
    expect(on.say.map((x) => x.key).filter((k) => k.startsWith('ack'))).toEqual([]);
  });
});
