import { describe, expect, it } from 'vitest';
import { sourcesFor } from '../lib/adapters/sources';
import { ANSWER_MAX_WORDS, answerProblem, blockedStem, guardAck, guardAnswer, inScript } from '../lib/adapters/guards';
import { ACK_IDS } from '../lib/llm';
import { t } from '../lib/i18n';

/** The free text a model may write: an answer that rewords prepared texts, and a short acknowledgement (design D7, §6). */

describe('the prepared texts a model may reword (D7)', () => {
  it('holds the form\'s field help, paper texts, rule texts, prepared answers and catalogue descriptions, in the session language', () => {
    const en = sourcesFor('birth-cert-name-correction', 'en');
    for (const k of ['help.why.reg_no', 'help.what.correct_name', 'help.where.dob', 'doc.where.child_aadhaar', 'gate.age', 'gate.age.fail', 'faq.privacy', 'faq.docs', 'faq.eligibility', 'svc.income.desc']) expect(en, k).toHaveProperty([k]);
    expect(en['faq.docs']).toContain(t('en', 'doc.child_aadhaar'));
    expect(sourcesFor('birth-cert-name-correction', 'gu')['help.why.reg_no']).toBe(t('gu', 'help.why.reg_no'));
  });
  it('never offers "ask the employee" as a text to reword, nor another form\'s texts', () => {
    const en = sourcesFor('birth-cert-name-correction', 'en');
    expect(en).not.toHaveProperty(['faq.unknown']);
    expect(en).not.toHaveProperty(['help.why.income']);
    expect(sourcesFor(null, 'en')).not.toHaveProperty(['help.why.reg_no']);
    expect(sourcesFor(null, 'en')).toHaveProperty(['svc.death_copy.desc']);
  });
});

describe('answer guard', () => {
  const supplied = sourcesFor('birth-cert-name-correction', 'en');
  it('keeps a short answer in the session language that cites supplied texts', () => {
    expect(guardAnswer('The employee needs this number to find the old record.', ['help.why.reg_no'], supplied, 'en')).toEqual({ text: 'The employee needs this number to find the old record.', sources: ['help.why.reg_no'] });
    expect(guardAnswer('  Only one   correction is allowed.\n', ['gate.corrected_before.fail', 'gate.corrected_before.fail'], supplied, 'en')).toEqual({ text: 'Only one correction is allowed.', sources: ['gate.corrected_before.fail'] });
  });
  it('drops an answer with no sources, a made-up source, or a source this request did not supply', () => {
    expect(guardAnswer('Bring your papers.', [], supplied, 'en')).toBeNull();
    expect(guardAnswer('Bring your papers.', undefined, supplied, 'en')).toBeNull();
    expect(guardAnswer('Bring your papers.', ['faq.docs', 'help.why.made_up'], supplied, 'en')).toBeNull();
    expect(guardAnswer('Please ask the employee.', ['faq.unknown'], supplied, 'en')).toBeNull();
    expect(guardAnswer('The income is for one year.', ['help.why.income'], supplied, 'en')).toBeNull();
    expect(guardAnswer('Bring your papers.', ['__proto__'], supplied, 'en')).toBeNull();
    expect(guardAnswer('Bring your papers.', [7], supplied, 'en')).toBeNull();
  });
  it('drops a number the cited texts do not have, in any script, and keeps one they do', () => {
    expect(guardAnswer('This is for children under 15 years old.', ['gate.age'], supplied, 'en')).not.toBeNull();
    expect(guardAnswer('This is for children under 18 years old.', ['gate.age'], supplied, 'en')).toBeNull();
    expect(guardAnswer('The fee is 50 rupees.', ['faq.docs'], supplied, 'en')).toBeNull();
    expect(guardAnswer('It takes 7 days.', ['faq.next'], supplied, 'en')).toBeNull();
    const gu = sourcesFor('birth-cert-name-correction', 'gu');
    expect(guardAnswer('આ ૧૫ વર્ષથી નાના બાળકો માટે છે.', ['gate.age'], gu, 'gu')).not.toBeNull();
    expect(guardAnswer('ફી ૫૦ રૂપિયા છે.', ['faq.docs'], gu, 'gu')).toBeNull();
  });
  it('drops an answer that is too long, has a web address or markup, or is in another script', () => {
    const long = Array.from({ length: ANSWER_MAX_WORDS + 1 }, () => 'record').join(' ');
    expect(guardAnswer(long, ['help.why.reg_no'], supplied, 'en')).toBeNull();
    expect(guardAnswer('Download it from uidai.gov.in today.', ['doc.where.child_aadhaar'], supplied, 'en')).toBeNull();
    expect(guardAnswer('See https://example.com for the Aadhaar.', ['doc.where.child_aadhaar'], supplied, 'en')).toBeNull();
    expect(guardAnswer('**Bring** the old certificate.', ['doc.what.old_certificate'], supplied, 'en')).toBeNull();
    expect(guardAnswer('કર્મચારી આ નંબરથી જૂનો રેકોર્ડ શોધે છે.', ['help.why.reg_no'], supplied, 'en')).toBeNull();
    expect(inScript('Aadhaar કાર્ડ પર નામ છે', 'gu')).toBe(true);
  });
});

describe('answer guard: no fee, time or verdict, and mostly the cited texts\' own words', () => {
  const en = sourcesFor('birth-cert-name-correction', 'en');
  const hi = sourcesFor('birth-cert-name-correction', 'hi');
  const gu = sourcesFor('birth-cert-name-correction', 'gu');
  it('drops the reviewer\'s examples, so the prepared text is said instead', () => {
    expect(guardAnswer('There is no fee for this correction.', ['gate.corrected_before.fail'], en, 'en')).toBeNull();
    expect(guardAnswer('It takes seven days to get the new certificate.', ['faq.next'], en, 'en')).toBeNull();
    expect(guardAnswer('You are eligible, go ahead.', ['gate.registered.fail'], en, 'en')).toBeNull();
  });
  it('blocks fee, time and verdict words in every language unless a cited text has the word', () => {
    expect(guardAnswer('This correction is free at the counter.', ['gate.corrected_before.fail'], en, 'en')).toBeNull();
    expect(guardAnswer('The counter decides; you qualify.', ['gate.registered.fail'], en, 'en')).toBeNull();
    expect(guardAnswer('Only one correction is allowed, ₹ at the counter.', ['gate.corrected_before.fail'], en, 'en')).toBeNull();
    expect(guardAnswer('यह सुधार मुफ्त है, काउंटर तय करेगा।', ['gate.corrected_before.fail'], hi, 'hi')).toBeNull();
    expect(guardAnswer('आप पात्र हैं।', ['gate.registered.fail'], hi, 'hi')).toBeNull();
    expect(guardAnswer('આ સુધારા માટે કોઈ ફી નથી.', ['gate.corrected_before.fail'], gu, 'gu')).toBeNull();
    expect(guardAnswer('તમે લાયક છો.', ['gate.registered.fail'], gu, 'gu')).toBeNull();
    // "day, month and year" are in the cited date help, so they may be said.
    expect(guardAnswer('Say the day, month and year of birth.', ['help.what.dob'], en, 'en')).not.toBeNull();
  });
  it('counts number words like digits, in all three languages', () => {
    expect(guardAnswer('Only two corrections are allowed.', ['gate.corrected_before.fail'], en, 'en')).toBeNull();
    expect(guardAnswer('This is for children under twenty years old.', ['gate.age'], en, 'en')).toBeNull();
    expect(guardAnswer('बच्चे की उम्र बीस साल से कम होनी चाहिए।', ['gate.age'], hi, 'hi')).toBeNull();
    expect(guardAnswer('બાળકની ઉંમર વીસ વર્ષથી ઓછી હોવી જોઈએ.', ['gate.age'], gu, 'gu')).toBeNull();
    // The same number as the cited text, in words, is fine.
    expect(guardAnswer('This is for children under fifteen years old.', ['gate.age'], en, 'en')).not.toBeNull();
    expect(guardAnswer('बच्चे की उम्र पंद्रह साल से कम होनी चाहिए।', ['gate.age'], hi, 'hi')).not.toBeNull();
    expect(guardAnswer('બાળકની ઉંમર પંદર વર્ષથી ઓછી હોવી જોઈએ.', ['gate.age'], gu, 'gu')).not.toBeNull();
    expect(guardAnswer('Only one correction is allowed on a birth certificate.', ['gate.corrected_before.fail'], en, 'en')).not.toBeNull();
  });
  it('drops an answer whose words are mostly not in the cited texts', () => {
    expect(guardAnswer('The counter is open on all weekdays from morning.', ['faq.next'], en, 'en')).toBeNull();
    expect(guardAnswer('Bring a passport photo and a stamped envelope.', ['faq.docs'], en, 'en')).toBeNull();
    expect(guardAnswer('The employee uses this number to find the old record.', ['help.why.reg_no'], en, 'en')).not.toBeNull();
    expect(guardAnswer('આ ૧૫ વર્ષથી નાના બાળકો માટે છે.', ['gate.age'], gu, 'gu')).not.toBeNull();
  });
});

describe('answer guard: money, today and tomorrow, loanwords and stems (audit Tier 1 #7)', () => {
  const en = sourcesFor('birth-cert-name-correction', 'en');
  const hi = sourcesFor('birth-cert-name-correction', 'hi');
  const gu = sourcesFor('birth-cert-name-correction', 'gu');
  it('drops the audit\'s examples, which passed before', () => {
    expect(guardAnswer('No money is needed.', ['faq.docs'], en, 'en')).toBeNull();
    expect(guardAnswer('You will get it tomorrow.', ['faq.next'], en, 'en')).toBeNull();
    expect(guardAnswer('यह फ्री है।', ['gate.corrected_before.fail'], hi, 'hi')).toBeNull();
    expect(guardAnswer('કોઈ ફીમાં નથી.', ['gate.corrected_before.fail'], gu, 'gu')).toBeNull();
    expect(guardAnswer('તમે લાયકાત ધરાવો છો.', ['gate.registered.fail'], gu, 'gu')).toBeNull();
  });
  it('drops dates, delays and money said with other words or endings, in every language', () => {
    expect(guardAnswer('The employee needs this number today.', ['help.why.reg_no'], en, 'en')).toBeNull();
    expect(guardAnswer('Payment is at the counter.', ['faq.next'], en, 'en')).toBeNull();
    expect(guardAnswer('आज ही काउंटर पर जाइए।', ['faq.next'], hi, 'hi')).toBeNull();
    expect(guardAnswer('कल प्रमाणपत्र मिलेगा।', ['faq.next'], hi, 'hi')).toBeNull();
    expect(guardAnswer('इसके लिए पैसे नहीं लगते।', ['faq.docs'], hi, 'hi')).toBeNull();
    expect(guardAnswer('आप इसके लायक हैं।', ['gate.registered.fail'], hi, 'hi')).toBeNull();
    expect(guardAnswer('તમને આજે દાખલો મળશે.', ['faq.next'], gu, 'gu')).toBeNull();
    expect(guardAnswer('કાલે કાઉન્ટર પર આવો.', ['faq.next'], gu, 'gu')).toBeNull();
    expect(guardAnswer('આ માટે ફ્રી છે.', ['faq.next'], gu, 'gu')).toBeNull();
    expect(guardAnswer('થોડા દિવસમાં મળશે.', ['faq.next'], gu, 'gu')).toBeNull();
  });
  it('matches stems with their endings, not other words that start the same', () => {
    expect(blockedStem('fees')).toBe('fee');
    expect(blockedStem('feel')).toBeNull();
    expect(blockedStem('payment')).toBe('pay');
    expect(blockedStem('eligibility')).toBe('eligib');
    expect(blockedStem('ફીમાં')).toBe('ફી');
    expect(blockedStem('લાયકાત')).toBe('લાયક');
    expect(blockedStem('આજે')).toBe('આજ');
    expect(blockedStem('पैसे')).toBe('पैस');
    expect(blockedStem('दिनों')).toBe('दिन');
    expect(blockedStem('दिनांक')).toBeNull();
    expect(blockedStem('कल')).toBe('कल');
    expect(blockedStem('कला')).toBeNull();
    for (const w of ['money', 'free', 'today', 'tomorrow', 'फ्री', 'पैसा', 'आज', 'ફ્રી', 'કાલે', 'લાયક']) expect(blockedStem(w), w).not.toBeNull();
  });
  it('allows at most two content words that the cited texts lack', () => {
    const base = 'The employee needs this number to find the old record';
    expect(guardAnswer(`${base}.`, ['help.why.reg_no'], en, 'en')).not.toBeNull();
    expect(guardAnswer(`${base} quickly.`, ['help.why.reg_no'], en, 'en')).not.toBeNull();
    expect(guardAnswer(`${base} quickly and carefully.`, ['help.why.reg_no'], en, 'en')).not.toBeNull();
    expect(guardAnswer(`${base} quickly, carefully and politely.`, ['help.why.reg_no'], en, 'en')).toBeNull();
  });
  it('still lets a cited text\'s own word through, in any of its forms', () => {
    expect(guardAnswer('Say the day, month and year of birth.', ['help.what.dob'], en, 'en')).not.toBeNull();
  });
});

describe('answerProblem: why the guard dropped an answer (for the doctor\'s report)', () => {
  const en = sourcesFor('birth-cert-name-correction', 'en');
  it('names the first guard that fails, and null for an answer that passes', () => {
    expect(answerProblem('The employee needs this number to find the old record.', ['help.why.reg_no'], en, 'en')).toBeNull();
    expect(answerProblem('', ['faq.docs'], en, 'en')).toBe('empty');
    expect(answerProblem('Bring your papers.', [], en, 'en')).toBe('no_sources');
    expect(answerProblem('Bring your papers.', ['help.why.made_up'], en, 'en')).toBe('unknown_source');
    expect(answerProblem('See uidai.gov.in for it.', ['doc.where.child_aadhaar'], en, 'en')).toBe('url');
    expect(answerProblem('It takes 7 days.', ['faq.next'], en, 'en')).toBe('number');
    expect(answerProblem('Yes, it is free.', ['faq.docs'], en, 'en')).toBe('blocked:free');
    expect(answerProblem('Bring a passport photo and a stamped envelope.', ['faq.docs'], en, 'en')).toBe('novel_words');
  });
});

describe('acknowledgement guard (contract C3): an id from the fixed list, never words', () => {
  it('keeps a known id', () => {
    for (const id of ACK_IDS) expect(guardAck(id)).toBe(id);
  });
  it('drops anything else: words in any language, a holding line, a key, or a non-string', () => {
    for (const bad of ['Got it.', 'સમજાઈ ગયું.', 'ठीक है।', 'Great, you qualify!', 'one_moment', 'ack.ok', 'OK', '', 42, null, ['ok']]) expect(guardAck(bad), String(bad)).toBe('');
  });
  it('has a short text for every id, and the holding line, in all three languages', () => {
    for (const lang of ['gu', 'hi', 'en'] as const) {
      for (const id of [...ACK_IDS, 'one_moment']) {
        const text = t(lang, `ack.${id}`);
        expect(text, `${lang}:${id}`).not.toBe(`ack.${id}`);
        expect(text.split(/\s+/).length, `${lang}:${id}`).toBeLessThanOrEqual(4);
        expect(inScript(text, lang), `${lang}:${id}`).toBe(true);
      }
    }
  });
});
