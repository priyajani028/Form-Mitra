import { describe, expect, it } from 'vitest';
import { MAX_TURN_MS, NO_SPEECH_MS, SILENCE_MS, SILENCE_MS_MAX, SILENCE_MS_MIN, silenceMsFor } from '../lib/thresholds';
import { SKILLS } from '../lib/skills';

const field = (type: string, silenceMs?: number) => ({ type, silenceMs });

describe('silence that ends a turn', () => {
  it('is short for yes/no questions', () => {
    expect(silenceMsFor({ step: 'GATES', awaiting: 'value' })).toBe(SILENCE_MS.yesNo);
    expect(silenceMsFor({ step: 'REQUEST', awaiting: 'value' })).toBe(SILENCE_MS.yesNo);
    expect(SILENCE_MS.yesNo).toBeLessThan(SILENCE_MS.default);
  });
  it('is long while a name is said, and the default otherwise', () => {
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'value' }, field('person_name'))).toBe(1500);
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'value' }, field('date'))).toBe(800);
    expect(silenceMsFor({ step: 'WELCOME', awaiting: 'value' })).toBe(800);
    expect(silenceMsFor({ step: 'DOCS', awaiting: 'value' })).toBe(800);
  });
  it('keeps the default while a value is confirmed, so "no, it is …" is not cut', () => {
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'confirm' }, field('person_name'))).toBe(800);
  });
  it('follows a field of its own, kept inside a safe range', () => {
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'value' }, field('regno', 1200))).toBe(1200);
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'value' }, field('person_name', 1000))).toBe(1000);
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'value' }, field('text', 10))).toBe(SILENCE_MS_MIN);
    expect(silenceMsFor({ step: 'FIELDS', awaiting: 'value' }, field('text', 99_999))).toBe(SILENCE_MS_MAX);
  });
  it('bounds a turn and the wait for the first sound', () => {
    expect(NO_SPEECH_MS).toBeLessThan(MAX_TURN_MS);
  });
  it('accepts every silenceMs a skill sets', () => {
    for (const s of SKILLS) {
      for (const f of s.fields) {
        if (f.silenceMs === undefined) continue;
        expect(f.silenceMs, `${s.id}.${f.id}`).toBeGreaterThanOrEqual(SILENCE_MS_MIN);
        expect(f.silenceMs, `${s.id}.${f.id}`).toBeLessThanOrEqual(SILENCE_MS_MAX);
      }
    }
  });
});
