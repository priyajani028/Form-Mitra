import { describe, expect, it } from 'vitest';
import { describeValue, step } from '../lib/engine';
import { t } from '../lib/i18n';
import { getSkill } from '../lib/skills';
import { at, keys } from './understanding-helpers';

/**
 * Wording: an optional paper's name mid-sentence is in lower case ("That's fine, old copy of the certificate is not
 * required."); the Jan Seva Kendra's name has no "(state)"; free text heard in lower case starts with a capital on the
 * review ("Purpose: Scholarship").
 */
describe('wording', () => {
  it('an optional paper said to be missing is named in the sentence in lower case', () => {
    for (const form of ['birth-certificate-copy', 'death-certificate-copy']) {
      const sk = getSkill(form)!;
      const d = sk.documents.find((x) => x.required === false)!;
      const s = at(form, 'en', 'docs');
      const o = step(s, { intent: 'doc', text: '', docs: { [d.id]: false } });
      const line = o.say.find((x) => x.key === 'docs.optional' || x.key === 'docs.optional_ok');
      expect(line, form).toBeTruthy();
      expect(line!.text, form).toContain(`fine, ${t('en', d.labelKey).charAt(0).toLowerCase()}`);
    }
  });

  it('no "(state)" in the office name, in any language', () => {
    for (const lang of ['en', 'hi', 'gu'] as const) expect(t(lang, 'office.jan_seva_kendra'), lang).not.toMatch(/[()]/);
  });

  it('a free text in lower case starts with a capital on the review and in the read-back', () => {
    const sk = getSkill('income-certificate')!;
    const f = sk.fields.find((x) => x.type === 'text')!;
    const s = at('income-certificate', 'en', 'review');
    expect(s.answers[f.id].value).toBe('scholarship');
    const v = describeValue(s, f, s.answers[f.id]);
    expect(v.display).toBe('Scholarship');
    expect(v.spoken).toBe('Scholarship');
    expect(keys(step(s, { intent: 'repeat', text: '' })).length).toBeGreaterThan(0);
    // Gujarati and Hindi text, and a value that already starts with a capital, stay as they are.
    expect(describeValue(s, f, { value: 'શિષ્યવૃત્તિ' }).display).toBe('શિષ્યવૃત્તિ');
    expect(describeValue(s, f, { value: 'School fees' }).display).toBe('School fees');
  });
});
