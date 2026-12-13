import { describe, expect, it } from 'vitest';
import { parseAmount } from '../lib/parsers';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * Off-topic sentences were kept as answers: at the name question "I like mangoes" was read back as the name "mangoes", and
 * "मुझे आम पसंद", "મને કેરી ગમે" and "एक चुटकुला सुनाओ" as names; at the amount question "एक चुटकुला सुनाओ" became ₹1. They are
 * now off the forms (faq.off_topic, then the same question), offline and whatever a model labels them, and "एक"/"એક" alone
 * ("a") is no amount. Real names, including names that are also words ("Mausam", "Geet") and names said with "my name is",
 * and real amounts (QA-08) read back as before.
 */

const OFF: [Lang, string][] = [
  ['en', 'I like mangoes'],
  ['en', 'I love cricket'],
  ['en', 'tell me a joke'],
  ['hi', 'मुझे आम पसंद'],
  ['hi', 'मुझे आम पसंद है'],
  ['hi', 'एक चुटकुला सुनाओ'],
  ['hi', 'ek chutkula sunao'],
  ['hi', 'एक गाना सुनाओ'],
  ['gu', 'મને કેરી ગમે'],
  ['gu', 'મને કેરી ગમે છે'],
  ['gu', 'એક જોક કહો'],
  ['gu', 'mane keri game che'],
];

const NAME_POINTS: [string, string][] = [
  ['income-certificate', 'field:applicant_name'],
  ['marriage-registration', 'field:husband_name'],
  ['birth-certificate-copy', 'field:copy_name'],
  ['income-certificate', 'readback:applicant_name'],
];

describe('an off-topic sentence is never a name', () => {
  for (const [form, point] of NAME_POINTS) {
    it(`${form}, ${point}`, () => {
      for (const [lang, text] of OFF) {
        const s = at(form, lang, point);
        const where = `${lang} "${text}" at ${form} ${point}`;
        const o = offline(s, text);
        expect(keys(o)[0], where).toBe('faq.off_topic');
        expect(keys(o).length, where).toBeGreaterThan(1);
        expect(decided(o.session), where).toEqual(decided(s));
        // A model that copies out a "name", or is unsure: still off the forms, nothing read back.
        for (const reply of [{ intent: 'value', value: 'mangoes' }, { intent: 'value', value: text }, { intent: 'unknown' }]) {
          const m = withModel(s, text, reply);
          expect(keys(m)[0], `${where} model ${reply.intent}`).toBe('faq.off_topic');
          expect(decided(m.session), `${where} model ${reply.intent}`).toEqual(decided(s));
        }
      }
    });
  }
});

describe('an off-topic sentence is never an amount', () => {
  for (const point of ['field:annual_income', 'readback:annual_income']) {
    it(`income certificate, ${point}`, () => {
      for (const [lang, text] of OFF) {
        const s = at('income-certificate', lang, point);
        const where = `${lang} "${text}" at ${point}`;
        const o = offline(s, text);
        expect(keys(o)[0], where).toBe('faq.off_topic');
        expect(decided(o.session), where).toEqual(decided(s));
        for (const reply of [{ intent: 'value', value: 'एक' }, { intent: 'value', value: '1' }, { intent: 'unknown' }]) {
          const m = withModel(s, text, reply);
          expect(keys(m)[0], `${where} model ${reply.intent} ${reply.value ?? ''}`).toBe('faq.off_topic');
          expect(decided(m.session), `${where} model`).toEqual(decided(s));
        }
      }
    });
  }

  it('"एक", "એક" alone are "a", not ₹1; with a lakh or a thousand they count', () => {
    for (const text of ['एक', 'એક', 'एक चुटकुला', 'એક જોક']) expect(parseAmount(text), text).toBeNull();
    expect(parseAmount('एक लाख')).toBe('100000');
    expect(parseAmount('એક લાખ')).toBe('100000');
    expect(parseAmount('एक लाख बीस हज़ार')).toBe('120000');
    expect(parseAmount('એક હજાર')).toBe('1000');
    expect(parseAmount('साढ़े एक लाख')).toBe('150000');
    const s = at('income-certificate', 'hi', 'field:annual_income');
    expect(offline(s, 'एक चुटकुला').session.pending ?? null).toBeNull();
  });
});

describe('real names and amounts still read back', () => {
  const NAMES: [Lang, string, string][] = [
    ['en', 'Mausam Patel', 'Mausam Patel'],
    ['en', 'my name is Mausam Shah', 'Mausam Shah'],
    ['en', 'Geet Shah', 'Geet Shah'],
    ['en', 'Keri Patel', 'Keri Patel'],
    ['en', 'Prem Patel', 'Prem Patel'],
    ['hi', 'मौसम पटेल', 'मौसम पटेल'],
    ['hi', 'गीत शर्मा', 'गीत शर्मा'],
    ['hi', 'मेरा नाम गीत पटेल है', 'गीत पटेल'],
    ['hi', 'प्रेम पटेल', 'प्रेम पटेल'],
    ['gu', 'મૌસમ પટેલ', 'મૌસમ પટેલ'],
    ['gu', 'ગીત શાહ', 'ગીત શાહ'],
    ['gu', 'મારું નામ મૌસમ છે', 'મૌસમ'],
    ['gu', 'કેરી પટેલ', 'કેરી પટેલ'],
  ];
  it('names that are also words', () => {
    for (const [lang, text, name] of NAMES) {
      const o = offline(at('income-certificate', lang, 'field:applicant_name'), text);
      expect(keys(o)[0], `${lang} "${text}"`).toBe('readback.person_name');
      expect(o.session.pending, `${lang} "${text}"`).toBe(name);
    }
  });

  it('shop names and businesses that hold such words', () => {
    for (const [point, text] of [['field:shop_name', 'Hotel Rajdhani'], ['field:shop_name', 'Mango Fashion'], ['field:shop_business', 'we book train tickets'], ['field:shop_business', 'cricket bats and balls'], ['field:shop_address', 'near Hotel Taj, Ashram Road']]) {
      const o = offline(at('shop-establishment-registration', 'en', point), text);
      expect(keys(o)[0], `"${text}"`).toMatch(/^readback\./);
    }
  });

  it('amounts (QA-08)', () => {
    const AMOUNTS: [Lang, string, string][] = [
      ['en', '1,20,000', '120000'],
      ['en', 'one lakh twenty thousand', '120000'],
      ['en', 'two and a half lakh', '250000'],
      ['hi', 'एक लाख', '100000'],
      ['hi', 'साढ़े तीन लाख', '350000'],
      ['hi', 'ek lakh bees hazaar', '120000'],
      ['gu', 'એક લાખ', '100000'],
      ['gu', 'અઢી લાખ', '250000'],
    ];
    for (const [lang, text, value] of AMOUNTS) {
      const o = offline(at('income-certificate', lang, 'field:annual_income'), text);
      expect(keys(o)[0], `${lang} "${text}"`).toMatch(/^readback\.amount/);
      expect(o.session.pending, `${lang} "${text}"`).toBe(value);
    }
  });
});
