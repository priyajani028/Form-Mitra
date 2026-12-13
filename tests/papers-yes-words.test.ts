import { describe, expect, it } from 'vitest';
import { t } from '../lib/i18n';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * At "Do you have these papers?", "मुझे आम पसंद है", "આજે હવામાન કેવું છે?" and "આજ મૌસમ કૈસા હૈ?" were taken as "yes, I have
 * all the papers" (every paper marked had), even with the model on: their "है" or "છે" was read as "I have them". And "I have
 * the wedding photo", something not on the list, was a yes to them all too. Now "है" and "છે" say "I have them" only with
 * nothing else said (or with "all", or "them"); a sentence that says something else is had is told it is not on the list
 * (docs.not_listed) and the papers are asked again. "Yes, I have all of them", "હા બધા છે", "सब हैं" and a plain yes still
 * have them all (QA-01).
 */

const FORMS = ['income-certificate', 'birth-certificate-copy', 'marriage-registration'];

const UNRELATED: [Lang, string][] = [
  ['hi', 'मुझे आम पसंद है'],
  ['hi', 'आज मौसम कैसा है?'],
  ['hi', 'aaj mausam kaisa hai'],
  ['gu', 'આજે હવામાન કેવું છે?'],
  ['gu', 'આજ મૌસમ કૈસા હૈ?'],
  ['gu', 'મને કેરી ગમે છે'],
  ['gu', 'અહીં પાર્કિંગ છે?'],
  ['hi', 'यहाँ पार्किंग है?'],
  ['en', 'I like mangoes'],
  ['en', 'I have a question'],
];

const NOT_LISTED: [Lang, string][] = [
  ['en', 'I have the wedding photo'],
  ['en', 'yes I have the wedding photo'],
  ['en', "I've got my school bag"],
  ['hi', 'मेरे पास शादी की फोटो है'],
  ['hi', 'हाँ, मेरे पास शादी की फोटो है'],
  ['hi', 'mere paas shaadi ki photo hai'],
  ['gu', 'મારી પાસે લગ્નનો ફોટો છે'],
  ['gu', 'હા, મારી પાસે લગ્નનો ફોટો છે'],
  ['gu', 'mari pase lagnano photo che'],
];

const HAVE_ALL: [Lang, string][] = [
  ['en', 'yes'],
  ['en', 'yes I have all of them'],
  ['en', 'I have them, let\'s go'],
  ['en', 'all three are there'],
  ['en', 'I have the papers'],
  ['hi', 'हाँ'],
  ['hi', 'है'],
  ['hi', 'सब हैं'],
  ['hi', 'हाँ सब हैं'],
  ['hi', 'मेरे पास तीनों हैं'],
  ['hi', 'मेरे पास सारे कागज़ हैं'],
  ['hi', 'haan sab hai'],
  ['gu', 'હા'],
  ['gu', 'છે'],
  ['gu', 'હા બધા છે'],
  ['gu', 'હા, ત્રણેય છે'],
  ['gu', 'મારી પાસે બધું છે'],
  ['gu', 'badha document lai ne aavyo chu'],
];

describe('a "है" or "છે" in a sentence about something else is not "I have them"', () => {
  for (const form of FORMS) {
    it(form, () => {
      for (const [lang, text] of UNRELATED) {
        const s = at(form, lang, 'docs');
        const where = `${form} ${lang} "${text}"`;
        const o = offline(s, text);
        expect(o.label.intent, where).not.toBe('yes');
        expect(keys(o), where).not.toContain('docs.all');
        expect(decided(o.session), where).toEqual(decided(s));
        // Nor with a model that calls it a yes, or is unsure.
        for (const intent of ['yes', 'unknown']) {
          const m = withModel(s, text, { intent });
          expect(keys(m), `${where} model ${intent}`).not.toContain('docs.all');
          expect(decided(m.session), `${where} model ${intent}`).toEqual(decided(s));
        }
      }
    });
  }
});

describe('something had that is not on the list', () => {
  it('has its own line in each language', () => {
    expect(t('en', 'docs.not_listed')).toBe('That is not one of the papers on the list.');
    for (const lang of ['hi', 'gu'] as Lang[]) expect(t(lang, 'docs.not_listed'), lang).not.toBe('docs.not_listed');
  });

  for (const form of FORMS) {
    it(`${form}: said not to be on the list, the papers asked again, nothing changed`, () => {
      for (const [lang, text] of NOT_LISTED) {
        const s = at(form, lang, 'docs');
        const where = `${form} ${lang} "${text}"`;
        const o = offline(s, text);
        expect(keys(o), where).toEqual(['docs.not_listed', 'docs.ask']);
        expect(decided(o.session), where).toEqual(decided(s));
        for (const reply of [{ intent: 'yes' }, { intent: 'partial' }, { intent: 'doc' }, { intent: 'unknown' }]) {
          const m = withModel(s, text, reply);
          expect(keys(m), `${where} model ${reply.intent}`).toEqual(['docs.not_listed', 'docs.ask']);
          expect(decided(m.session), `${where} model ${reply.intent}`).toEqual(decided(s));
        }
      }
    });
  }

  it('a paper on the list, or one listed in place of one, is still taken', () => {
    expect(offline(at('marriage-registration', 'en', 'docs'), 'I have the wedding card').session.docs).toMatchObject({ marriage_invitation: true });
    expect(offline(at('income-certificate', 'en', 'docs'), 'I have the aadhaar card').session.docs).toMatchObject({ aadhaar: true });
    expect(keys(offline(at('income-certificate', 'en', 'docs'), 'I have a ration card'))[0]).toBe('alt.noted');
    // How many, not what: "which ones are missing?"
    expect(offline(at('income-certificate', 'en', 'docs'), 'I have only two of them').session.docMode).toBe('which');
  });
});

describe('"I have them all" still has them all (QA-01)', () => {
  for (const form of FORMS) {
    it(form, () => {
      for (const [lang, text] of HAVE_ALL) {
        const s = at(form, lang, 'docs');
        const o = offline(s, text);
        const where = `${form} ${lang} "${text}"`;
        expect(keys(o), where).toContain('docs.all');
        expect(o.session.step, where).toBe('FIELDS');
        // A model's off-topic or yes changes nothing of that.
        expect(keys(withModel(s, text, { intent: 'yes' })), where).toContain('docs.all');
      }
    });
  }
});
