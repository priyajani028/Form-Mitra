import { describe, expect, it } from 'vitest';
import { NUMBER_TABLES } from '../lib/numwords';
import { parseAmount } from '../lib/parsers';
import type { Lang } from '../lib/types';
import { at, keys, offline, withModel } from './understanding-helpers';

/**
 * QA-08: amounts with fractions or number words were read wrong, silently: "साढ़े तीन लाख" as ₹3,00,000 (the unknown
 * "साढ़े" was skipped), "पच्चीस हज़ार" as ₹5,000. Now every number word 1 to 99 in English, Hindi and Gujarati (their
 * scripts and Latin letters) is read, with साढ़े/સાડા (+½), सवा/સવા (+¼), पौने/પોણા (−¼), डेढ़/દોઢ (1½), ढाई/અઢી (2½) and
 * "and a half"; anything that cannot be read for sure is asked again rather than guessed.
 */

const READ: [string, string][] = [
  // QA's table (qa/layerA/amounts.mjs)
  ['एक लाख बीस हज़ार', '120000'], ['एक लाख बीस हजार', '120000'], ['એક લાખ વીસ હજાર', '120000'], ['one lakh twenty thousand', '120000'],
  ['ek lakh bees hazaar', '120000'], ['ek lakh bees hazar', '120000'], ['साढ़े तीन लाख', '350000'], ['સાડા ત્રણ લાખ', '350000'],
  ['saadhe teen lakh', '350000'], ['1,20,000', '120000'], ['120000 rupees', '120000'], ['1.2 lakh', '120000'], ['डेढ़ लाख', '150000'],
  ['દોઢ લાખ', '150000'], ['सवा लाख', '125000'], ['पौने दो लाख', '175000'], ['ढाई लाख', '250000'], ['અઢી લાખ', '250000'], ['સવા લાખ', '125000'],
  ['two and a half lakh', '250000'], ['three and a half lakh', '350000'], ['साढ़े तीन लाख रुपये', '350000'], ['साढ़े चार हज़ार', '4500'],
  ['पच्चीस हज़ार', '25000'], ['પચીસ હજાર', '25000'], ['fifteen thousand', '15000'], ['पंद्रह हज़ार', '15000'], ['પંદર હજાર', '15000'],
  ['eighty five thousand', '85000'], ['पचासी हज़ार', '85000'],
  // more fractions and combinations
  ['सवा दो लाख', '225000'], ['पौने तीन लाख', '275000'], ['પોણા બે લાખ', '175000'], ['સાડા ચાર હજાર', '4500'], ['sava do lakh', '225000'],
  ['paune lakh', '75000'], ['dedh lakh', '150000'], ['dhai lakh', '250000'], ['adhi lakh', '250000'], ['dodh lakh', '150000'], ['aadha lakh', '50000'],
  ['અડધો લાખ', '50000'], ['half a lakh', '50000'], ['one lakh and a half', '150000'], ['a lakh', '100000'], ['one and a half lakh', '150000'],
  ['do lakh pachas hazaar paanch sau', '250500'], ['be lakh pachas hajar', '250000'], ['ek hazaar do sau pachas', '1250'], ['dedh sau', '150'],
  ['twenty-five thousand five hundred', '25500'], ['ninety nine thousand nine hundred ninety nine', '99999'], ['ek crore pachas lakh', '15000000'],
  ['ek lakh aur bees hazaar', '120000'], ['એક લાખ અને પચ્ચીસ હજાર', '125000'], ['ચાળીસ હજાર', '40000'], ['chalis hajar', '40000'], ['satrah hazaar', '17000'],
  ['my income is 1 lakh 20 thousand per year', '120000'], ['Rs 1,20,000', '120000'], ['₹ 1.2 lakh', '120000'], ['50k', '50000'], ['1 20 000', '120000'],
  ['૧,૨૦,૦૦૦', '120000'], ['१ लाख २० हज़ार', '120000'], ['मेरी सालाना आय साढ़े तीन लाख है', '350000'], ['મારી વાર્ષિક આવક સવા બે લાખ છે', '225000'],
];

const NOT_READ = [
  'ek lakh blah hazaar', // a word that is not part of an amount between its parts
  '2 children, income 50000',
  '50000 60000', // two numbers side by side
  'do teen lakh', // "two or three lakh"
  'bees hazaar ek lakh', // multipliers out of order
  'sattar hazaar', // 70 in Hindi, 17 in Gujarati
  '1 lakh 20', // 1,20,000 or 1,00,020?
  'saadhe lakh', 'lakh', 'no idea', 'I do not know', 'teen', 'sava',
];

/** Every way a number 1 to 99 is written in one table: its spellings split by "|". */
const spellings = (table: string[]) => table.flatMap((ws, n) => (n ? ws.split('|').map((w) => [w, n] as const) : []));
const english = (n: number) => {
  const { enOnes, enTens } = NUMBER_TABLES;
  if (n < 20) return [enOnes[n]];
  const ones = n % 10;
  return ones ? [`${enTens[Math.floor(n / 10)]} ${enOnes[ones]}`, `${enTens[Math.floor(n / 10)]}-${enOnes[ones]}`] : [enTens[n / 10]];
};

describe('QA-08: amounts with fractions and number words', () => {
  it('reads QA\'s table, the fractions and combinations', () => {
    for (const [said, want] of READ) expect(parseAmount(said), said).toBe(want);
  });

  it('asks again rather than guess: unknown words inside, numbers side by side, a word that is two numbers', () => {
    for (const said of NOT_READ) expect(parseAmount(said), said).toBeNull();
  });

  it('every number word 1 to 99, in English, Hindi and Gujarati, in their scripts and in Latin letters', () => {
    const { hi, gu, hiLatin, guLatin } = NUMBER_TABLES;
    const all: [string, number, string][] = [
      ...hi.flatMap((w, n) => (n ? [[w, n, 'हज़ार'] as [string, number, string]] : [])),
      ...gu.flatMap((w, n) => (n ? [[w, n, 'હજાર'] as [string, number, string]] : [])),
      ...spellings(hiLatin).filter(([w]) => w !== 'sattar').map(([w, n]) => [w, n, 'hazaar'] as [string, number, string]),
      ...spellings(guLatin).filter(([w]) => w !== 'sattar').map(([w, n]) => [w, n, 'hajar'] as [string, number, string]),
      ...Array.from({ length: 99 }, (_, i) => english(i + 1).map((w) => [w, i + 1, 'thousand'] as [string, number, string])).flat(),
    ];
    expect(all.length).toBeGreaterThan(5 * 99);
    for (const [w, n, mult] of all) {
      expect(parseAmount(`${w} ${mult}`), `${w} ${mult}`).toBe(String(n * 1000));
      expect(parseAmount(`${w} lakh`), `${w} lakh`).toBe(String(n * 100000));
    }
    // With a fraction before it, and with "lakh" and "hazaar" together.
    for (const [w, n] of spellings(hiLatin).filter(([x]) => x !== 'sattar')) {
      expect(parseAmount(`saadhe ${w} hazaar`), `saadhe ${w} hazaar`).toBe(String(n * 1000 + 500));
      expect(parseAmount(`ek lakh ${w} hazaar`), `ek lakh ${w} hazaar`).toBe(String(100000 + n * 1000));
    }
  });

  const SAID: [Lang, string, string][] = [
    ['hi', 'साढ़े तीन लाख', '350000'],
    ['hi', 'saadhe teen lakh', '350000'],
    ['gu', 'સાડા ત્રણ લાખ', '350000'],
    ['gu', 'પોણા બે લાખ', '175000'],
    ['en', 'two and a half lakh', '250000'],
    ['hi', 'पच्चीस हज़ार', '25000'],
  ];

  it('at the income question: read back as said, offline or when a model gets the amount wrong', () => {
    for (const [lang, said, want] of SAID) {
      const s = at('income-certificate', lang, 'field:annual_income');
      const o = offline(s, said);
      expect(o.session.pending, `${lang} "${said}"`).toBe(want);
      expect(keys(o), `${lang} "${said}"`).toEqual(['readback.amount']);
      // A model's wrong number is not in the words, so the words are read instead.
      const m = withModel(s, said, { intent: 'value', value: String(Number(want) - 50000) });
      expect(m.session.pending, `${lang} "${said}" model`).toBe(want);
      // A correction at the read-back is read the same way.
      const r = at('income-certificate', lang, 'readback:annual_income');
      const c = offline(r, `${{ en: 'no', hi: 'नहीं', gu: 'ના' }[lang]}, ${said}`);
      expect(c.session.pending, `${lang} "no, ${said}"`).toBe(want);
    }
  });

  it('an amount that cannot be read for sure is asked again, never guessed', () => {
    for (const said of ['ek lakh blah hazaar', 'sattar hazaar', '1 lakh 20']) {
      const s = at('income-certificate', 'hi', 'field:annual_income');
      const o = offline(s, said);
      expect(o.session.awaiting, said).toBe('value');
      expect(o.session.pending, said).toBeNull();
      expect(keys(o)[0], said).toMatch(/^invalid\.amount|^field\.annual_income/);
    }
  });
});
