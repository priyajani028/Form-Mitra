import { describe, expect, it } from 'vitest';
import { sourcesFor } from '../lib/adapters/sources';
import { ACK_MAX_WORDS, ANSWER_MAX_WORDS, guardAck, guardAnswer, inScript } from '../lib/adapters/guards';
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

describe('acknowledgement guard', () => {
  it('keeps a few words in the session language', () => {
    expect(guardAck('Got it.', 'en')).toBe('Got it.');
    expect(guardAck('સમજાઈ ગયું.', 'gu')).toBe('સમજાઈ ગયું.');
    expect(guardAck('ठीक है।', 'hi')).toBe('ठीक है।');
  });
  it('drops digits, questions, long text, other scripts, and any word the person said or the value read back', () => {
    expect(guardAck('Got 2 of them.', 'en')).toBe('');
    expect(guardAck('૧ મિનિટ', 'gu')).toBe('');
    expect(guardAck('Got it?', 'en')).toBe('');
    expect(guardAck(Array.from({ length: ACK_MAX_WORDS + 1 }, () => 'ok').join(' '), 'en')).toBe('');
    expect(guardAck('Got it.', 'gu')).toBe('');
    expect(guardAck('Thank you, Aarav.', 'en', ['my son is aarav patel'])).toBe('');
    expect(guardAck('Noted, Patel.', 'en', ['', 'Aarav Patel'])).toBe('');
    expect(guardAck('Thank you.', 'en', ['my son is aarav patel'])).toBe('Thank you.');
    expect(guardAck(42, 'en')).toBe('');
  });
});
