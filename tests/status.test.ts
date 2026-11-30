import { describe, expect, it } from 'vitest';
import { markService, onServiceChange, servicesDown } from '../lib/status';

describe('service status', () => {
  it('remembers a service that did not answer until it answers again, and tells listeners only on a change', () => {
    let calls = 0;
    const off = onServiceChange(() => calls++);
    markService('tts', false);
    markService('tts', false);
    expect(servicesDown().has('tts')).toBe(true);
    expect(calls).toBe(1);
    markService('tts', true);
    expect(servicesDown().has('tts')).toBe(false);
    expect(calls).toBe(2);
    off();
    markService('llm', false);
    expect(calls).toBe(2);
    markService('llm', true);
  });
});
