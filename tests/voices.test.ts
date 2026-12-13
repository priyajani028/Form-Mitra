import { describe, expect, it } from 'vitest';
import { VOICES, browserRate, clipRate, findVoice, isPace, rankBrowserVoices, sanitizePrefs, ttsPace, voicesFor, type BrowserVoiceLike } from '../lib/voiceCatalog';

// Sarvam's bulbul:v3 speakers, copied from https://docs.sarvam.ai/api-reference/text-to-speech/convert (29 Nov 2026).
const V3 = 'shubh aditya ritu priya neha rahul pooja rohan simran kavya amit dev ishita shreya ratan varun manan sumit roopa kabir aayan ashutosh advait anand tanya tarun sunny mani gokul vijay shruti suhani mohit kavitha rehan soham rupali'.split(' ');
// The bulbul:v4-flash personas this app lists, as spelled in the same page's speaker enum.
const V4 = ['bhavik_gu_conversation', 'pooja_gu_conversational', 'pooja_gu_customer', 'aparna_hi_customer', 'shubh_hi_customer', 'aparna_en_companion', 'simran_enhi_customer', 'shubh_enhi_companion'];

describe('voice list', () => {
  it('pairs every speaker with its own model, exactly as the vendor spells it', () => {
    for (const v of VOICES) {
      if (v.model === 'bulbul:v3') expect(V3, v.id).toContain(v.id);
      else {
        expect(v.model).toBe('bulbul:v4-flash');
        expect(V4, v.id).toContain(v.id);
        expect(v.id).toMatch(/^[a-z]+_[a-z]+_[a-z_]+$/);
      }
    }
  });
  it('has unique ids, a gender and at least one recommended language each', () => {
    expect(new Set(VOICES.map((v) => v.id)).size).toBe(VOICES.length);
    for (const v of VOICES) {
      expect(['female', 'male']).toContain(v.gender);
      expect(v.best.length).toBeGreaterThan(0);
      expect(v.label.length).toBeGreaterThan(0);
    }
  });
  it('offers a woman and a man recommended for each language', () => {
    for (const l of ['gu', 'hi', 'en'] as const) {
      const rec = VOICES.filter((v) => v.best.includes(l));
      expect(rec.some((v) => v.gender === 'female'), l).toBe(true);
      expect(rec.some((v) => v.gender === 'male'), l).toBe(true);
    }
  });
  it('includes the Gujarati personas and the v3 picks for Gujarati', () => {
    for (const id of ['bhavik_gu_conversation', 'pooja_gu_conversational', 'pooja_gu_customer', 'ratan', 'priya', 'ritu', 'shubh']) expect(findVoice(id)?.id).toBe(id);
  });
  it('finds only exact listed ids', () => {
    expect(findVoice('Pooja_gu_conversational')).toBeNull();
    expect(findVoice('anything')).toBeNull();
    expect(findVoice(42)).toBeNull();
    expect(findVoice('')).toBeNull();
  });
  it('lists the voices recommended for the current language first', () => {
    const gu = voicesFor('gu');
    expect(gu).toHaveLength(VOICES.length);
    const firstOther = gu.findIndex((v) => !v.best.includes('gu'));
    expect(gu.slice(0, firstOther).every((v) => v.best.includes('gu'))).toBe(true);
    expect(gu.slice(firstOther).some((v) => v.best.includes('gu'))).toBe(false);
  });
});

describe('speed', () => {
  it('makes the voice at natural speed, and slower ones inside the vendor range', () => {
    expect(ttsPace('normal', false)).toBe(1);
    for (const p of ['normal', 'slower'] as const) {
      for (const slow of [false, true]) {
        expect(ttsPace(p, slow)).toBeGreaterThanOrEqual(0.5);
        expect(ttsPace(p, slow)).toBeLessThanOrEqual(2);
      }
      expect(ttsPace(p, true)).toBeLessThan(ttsPace(p, false));
      expect(browserRate(p, true)).toBeLessThan(browserRate(p, false));
      expect(clipRate(p, true)).toBeLessThan(clipRate(p, false));
    }
    expect(ttsPace('slower', false)).toBeLessThan(ttsPace('normal', false));
    expect(clipRate('normal', false)).toBe(1);
  });
  it('knows its two speeds', () => {
    expect(isPace('normal')).toBe(true);
    expect(isPace('slower')).toBe(true);
    expect(isPace('fast')).toBe(false);
  });
});

describe('saved voice choice', () => {
  it('keeps listed voices, short browser names and a known speed', () => {
    expect(sanitizePrefs({ server: { gu: 'pooja_gu_customer', hi: 'nope', xx: 'priya' }, browser: { en: 'Google UK English Female', gu: 'x'.repeat(201) }, pace: 'slower' })).toEqual({
      server: { gu: 'pooja_gu_customer' },
      browser: { en: 'Google UK English Female' },
      pace: 'slower',
    });
  });
  it('falls back to the default for anything broken', () => {
    const d = { server: {}, browser: {}, pace: 'normal' };
    expect(sanitizePrefs(null)).toEqual(d);
    expect(sanitizePrefs('x')).toEqual(d);
    expect(sanitizePrefs({ server: 'priya', browser: 3, pace: 9 })).toEqual(d);
  });
});

describe('browser voices', () => {
  const v = (name: string, lang: string, localService = true): BrowserVoiceLike => ({ name, lang, voiceURI: name, localService });
  it('puts the exact locale and natural or online voices first, and drops other languages', () => {
    const list = [v('Lekha', 'hi-IN'), v('Samantha', 'en-US'), v('Google हिन्दी', 'hi-IN', false), v('Microsoft Swara Online (Natural) - Hindi (India)', 'hi-IN', false), v('Hindi other', 'hi')];
    expect(rankBrowserVoices(list, 'hi-IN').map((x) => x.name)).toEqual(['Google हिन्दी', 'Microsoft Swara Online (Natural) - Hindi (India)', 'Lekha', 'Hindi other']);
    expect(rankBrowserVoices(list, 'gu-IN')).toEqual([]);
  });
  it('prefers Indian English over other English voices', () => {
    const list = [v('Daniel', 'en-GB'), v('Rishi', 'en-IN'), v('Google US English', 'en-US', false)];
    expect(rankBrowserVoices(list, 'en-IN')[0].name).toBe('Rishi');
  });
});
