import { describe, expect, it } from 'vitest';
import { newSession } from '../lib/engine';
import { prepareTurn } from '../lib/turn';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline } from './understanding-helpers';

/**
 * QA-06: "गुजराती में बोलो" never switched to Gujarati: the language names were known only in some scripts (Gujarati in
 * Gujarati and Latin letters, not in Devanagari). Every language's name in every script now switches, alone or in a sentence
 * asking for it, at every step, with the model down; nothing else changes.
 */

const ASKS: Record<Lang, string[]> = {
  gu: ['ગુજરાતી', 'ગુજરાતીમાં', 'ગુજરાતીમાં બોલો', 'गुजराती में बोलो', 'गुजराती में', 'गुजराती', 'in Gujarati', 'Gujarati mein', 'gujrati me bolo', 'please speak in Gujarati', 'क्या आप गुजराती में बात कर सकते हैं', 'can you talk to me in gujarati please'],
  hi: ['हिंदी', 'हिंदी में', 'हिन्दी में बोलिए', 'હિન્દીમાં બોલો', 'હિંદીમાં', 'in Hindi', 'Hindi mein bolo', 'please speak in Hindi', 'મારી સાથે હિન્દીમાં વાત કરો'],
  en: ['अंग्रेजी में', 'अंग्रेज़ी में बोलो', 'इंग्लिश में', 'અંગ્રેજીમાં', 'અંગ્રેજીમાં બોલો', 'ઇંગ્લિશમાં વાત કરો', 'in English', 'English please', 'angrezi mein bolo', 'speak in English'],
};
const POINTS = ['confirm', 'gate', 'docs', 'field:applicant_name', 'field:annual_income', 'field:purpose', 'readback:applicant_name', 'readback:annual_income', 'review'];

describe('QA-06: a language asked for by its name in any script', () => {
  for (const from of ['en', 'hi', 'gu'] as Lang[]) {
    it(`from ${from}: every name of every other language switches, at every step, offline`, () => {
      for (const to of (['en', 'hi', 'gu'] as Lang[]).filter((x) => x !== from)) {
        for (const text of ASKS[to]) {
          const w = newSession(from);
          const o = offline(w, text);
          expect(o.session.lang, `welcome ${from} "${text}"`).toBe(to);
          for (const point of POINTS) {
            const s = at('income-certificate', from, point);
            const x = offline(s, text);
            const where = `${point} ${from} -> ${to} "${text}"`;
            expect(x.session.lang, where).toBe(to);
            expect(keys(x)[0], where).toBe('lang.switched');
            expect(decided(x.session), where).toEqual(decided(s));
          }
        }
      }
    });
  }

  it('a bare name or "in <language>" is answered at once, without the model', () => {
    const s = at('income-certificate', 'hi', 'field:applicant_name');
    for (const text of ['गुजराती में बोलो', 'ગુજરાતીમાં', 'अंग्रेजी में', 'in Gujarati', 'હિન્દીમાં બોલો']) expect(prepareTurn(s, text, { source: 'voice' }).fast, text).toBe(true);
  });

  it('a value that mentions a language in passing is not a switch', () => {
    const s = at('income-certificate', 'en', 'field:purpose');
    for (const text of ["for my son's English medium school admission", 'admission in the Gujarati medium school next year']) {
      const o = offline(s, text);
      expect(o.session.lang, text).toBe('en');
      expect(o.session.awaiting, text).toBe('confirm');
    }
  });
});
