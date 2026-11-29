import { describe, expect, it } from 'vitest';
import { SKILLS } from '../lib/skills';
import { currentField, expectsYesNo, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import { localInterpret } from '../lib/intents';
import { parseAmount, parseDate, parseRegNo } from '../lib/parsers';
import { MASK, createIdleWatch, hasPersonalData, keypadOnly, longNumbersAllowed, looksPrivate, maskPrivateNumbers, verhoeffValid } from '../lib/privacy';
import { IDLE_WIPE_MS } from '../lib/thresholds';
import { t } from '../lib/i18n';
import type { Out, Session, Skill } from '../lib/types';

/** A session for this pack with every field answered and confirmed. */
function filled(sk: Skill): Session {
  const s = newSession('en');
  s.skillId = sk.id;
  s.step = 'REVIEW';
  for (const f of sk.fields) s.answers[f.id] = { value: `${f.id}-value`, confirmed: true };
  return s;
}

/** The birth pack with a made-up private field, listed in the QR on purpose. */
function withMobile(): Skill {
  const base = SKILLS[0];
  return {
    ...base,
    fields: [...base.fields, { id: 'mobile', type: 'text', labelKey: 'x', askKey: 'x', whyKey: 'x', whatKey: 'x', sensitive: true, input: 'keypad' }],
    print: { ...base.print, qrFields: [...base.print.qrFields, 'mobile'] },
  };
}

describe('private numbers stay out of the QR (D2)', () => {
  it('skips a sensitive field even when the pack lists it in print.qrFields', () => {
    const sk = withMobile();
    const s = filled(sk);
    s.answers.mobile = { value: '9876543210', confirmed: true };
    const payload = qrPayload(s, sk);
    expect(Object.keys(JSON.parse(payload))).not.toContain('mobile');
    expect(payload).not.toContain('9876543210');
    expect(JSON.parse(payload).reg_no).toBe('reg_no-value');
  });

  it('no pack puts a sensitive field in the QR', () => {
    for (const sk of SKILLS) {
      const keys = Object.keys(JSON.parse(qrPayload(filled(sk))));
      for (const f of sk.fields.filter((x) => x.sensitive)) expect(keys, `${sk.id}: ${f.id}`).not.toContain(f.id);
    }
  });
});

describe('private numbers are keypad-only (D9)', () => {
  it('every sensitive field in every pack takes keypad input only, never voice', () => {
    for (const sk of [...SKILLS, withMobile()]) {
      for (const f of sk.fields) {
        if (f.input !== undefined) expect(['voice', 'keypad', 'voice_or_keypad'], `${sk.id}: ${f.id}`).toContain(f.input);
        if (f.sensitive) expect(f.input, `${sk.id}: ${f.id} is sensitive, so it must be keypad-only`).toBe('keypad');
      }
    }
  });
});

describe('spoken or typed Aadhaar and mobile numbers are hidden (D9)', () => {
  const hidden = (text: string) => {
    const m = maskPrivateNumbers(text);
    expect(m.masked, text).toBe(true);
    expect(m.text, text).not.toMatch(/[0-9૦-૯०-९]/);
    return m.text;
  };
  const kept = (text: string) => {
    const m = maskPrivateNumbers(text);
    expect(m, text).toEqual({ text: text.normalize('NFC'), masked: false });
  };

  it('hides 10 to 12 digit numbers, typed or spoken, in any of the three scripts', () => {
    expect(hidden('9876543210')).toBe(MASK);
    expect(hidden('my mobile is 98765 43210')).toBe(`my mobile is ${MASK}`);
    expect(hidden('+91 98765-43210')).toBe(`+${MASK}`);
    expect(hidden('aadhaar 1234 5678 9012 che')).toBe(`aadhaar ${MASK} che`);
    expect(hidden('mobile9876543210')).toBe(`mobile${MASK}`);
    hidden('૯૮૭૬૫ ૪૩૨૧૦');
    hidden('मेरा नंबर ९८७६५४३२१० है');
  });

  it('hides numbers said digit by digit, with digit words in Gujarati, Hindi and English', () => {
    expect(hidden('nine eight seven six five four three two one zero')).toBe(MASK);
    expect(hidden('નવ આઠ સાત છ પાંચ ચાર ત્રણ બે એક શૂન્ય')).toBe(MASK);
    expect(hidden('नौ आठ सात छह पांच चार तीन दो एक शून्य')).toBe(MASK);
    expect(hidden('98765 four three two one zero')).toBe(MASK);
    expect(hidden('nine, eight, seven, six, five, four, three, two, one, zero')).toBe(MASK);
    expect(hidden('nine eight double seven six five four three two one')).toBe(MASK);
  });

  it('hides every number in a sentence that has two', () => {
    expect(hidden('mobile 9876543210 and aadhaar 1234-5678-9012')).toBe(`mobile ${MASK} and aadhaar ${MASK}`);
  });

  it('keeps registration numbers, amounts and dates, so the form still works', () => {
    for (const t of ['B/2019/04821', 'B 2019 04821', 'B201904821', 'બી ૨૦૧૯ ૦૪૮૨૧', 'two zero one nine zero four eight two one', 'B/2019/04821. Two copies']) kept(t);
    for (const t of ['1,20,000', '120000', '1.2 lakh', 'બે લાખ', '50 hazaar', 'one lakh twenty thousand', 'मेरी आय 2,50,000 है']) kept(t);
    for (const t of ['15/08/2019', '2019-08-15', '15 August 2019', 'હા', 'Aarav Patel']) kept(t);
    expect(parseRegNo(maskPrivateNumbers('B 2019 04821').text)).toBe('B/2019/04821');
    expect(parseAmount(maskPrivateNumbers('my income is 1,20,000').text)).toBe('120000');
    expect(parseDate(maskPrivateNumbers('15/08/2019').text)).toBe('2019-08-15');
  });

  it('keeps a registration number said together with a date or a year', () => {
    for (const t of [
      'B 2019 04821 15 August 2019',
      'B/2019/04821 15/08/2019',
      'B 2019 04821 15th August 2019',
      'August 15, 2019 B 2019 04821',
      '2019-08-15 B 2019 04821',
      '15 08 2019 B201904821',
      'બી ૨૦૧૯ ૦૪૮૨૧ ૧૫/૦૮/૨૦૧૯',
      'બી ૨૦૧૯ ૦૪૮૨૧ ૧૫ ઓગસ્ટ ૨૦૧૯',
      'बी २०१९ ०४८२१ १५ अगस्त २०१९',
      'बी २०१९ ०४८२१ १५-०८-२०१९',
      'income 250000, 2024-25',
      'आय 2,50,000 वर्ष 2024-2025',
    ]) kept(t);
  });

  it('still hides a long number that only looks like a date or registration number in part', () => {
    expect(hidden('201904821123')).toBe(MASK);
    expect(hidden('98 76 54 32 10')).toBe(MASK);
    expect(hidden('2019 0482 1234')).toBe(MASK);
    expect(maskPrivateNumbers('B 2019 04821 9876543210')).toEqual({ text: `B 2019 04821 ${MASK}`, masked: true });
    expect(maskPrivateNumbers('15/08/2019 98765 43210')).toEqual({ text: `15/08/2019 ${MASK}`, masked: true });
    expect(hidden('2019 98765 43210')).toBe(MASK); // a year and a mobile, not a registration number
    expect(maskPrivateNumbers('B 2019 98765 43210 15 August 2019')).toEqual({ text: `B ${MASK} 15 August 2019`, masked: true });
  });

  it('lets a field that takes long numbers keep them, but never an Aadhaar or mobile number', () => {
    const allowLong = { allowLong: true };
    // 234567890124 is a made-up number that passes the Verhoeff check; 234567890123 does not.
    expect(verhoeffValid('234567890124')).toBe(true);
    expect(verhoeffValid('234567890123')).toBe(false);
    for (const t of ['tenement 1234 5678 9012', '0123 4567 8901', '234567890123', '12345678901234', 'property no 5555 6666 7777']) {
      expect(maskPrivateNumbers(t, allowLong), t).toEqual({ text: t, masked: false });
      expect(maskPrivateNumbers(t).masked, t).toBe(true);
    }
    for (const t of ['9876543210', '+91 98765 43210', '098765 43210', '2345 6789 0124', 'nine eight seven six five four three two one zero']) {
      expect(maskPrivateNumbers(t, allowLong).masked, t).toBe(true);
    }
    expect(looksPrivate('5987654321')).toBe(false); // a mobile starts with 6 to 9
  });

  it('decides "takes long numbers" from the skill pack only', () => {
    expect(longNumbersAllowed('birth-cert-name-correction', 'reg_no')).toBe(false);
    expect(longNumbersAllowed('no-such-skill', 'x')).toBe(false);
    expect(longNumbersAllowed(null, null)).toBe(false);
  });

  it('reports a number hidden earlier, for example by the server speech route', () => {
    expect(maskPrivateNumbers(`my number is ${MASK}`)).toEqual({ text: `my number is ${MASK}`, masked: true });
  });

  it('treats a sensitive or keypad field as keypad-only', () => {
    const f = SKILLS[0].fields[0];
    expect(keypadOnly(f)).toBe(false);
    expect(keypadOnly({ ...f, sensitive: true, input: 'keypad' })).toBe(true);
    expect(keypadOnly({ ...f, input: 'keypad' })).toBe(true);
    expect(keypadOnly(null)).toBe(false);
  });
});

/** What the screen does with a sentence: hide private numbers, label it offline, flag the masking, then step. */
function hear(s: Session, said: string): Out {
  const { text, masked } = maskPrivateNumbers(said);
  const i = localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
  return step(s, masked ? { ...i, masked: true } : i);
}
const run = (s: Session, ...lines: string[]) => lines.reduce((acc, l) => hear(acc, l).session, s);
/** Yes to the form, each gate's passing answer from the pack, then yes to the papers: the way to the first field. */
const toFields = (id: string) => ['yes', ...SKILLS.find((x) => x.id === id)!.gates.map((g) => (g.pass ? 'yes' : 'no')), 'yes'];
const birthFields = () => run(newSession('en'), 'birth certificate name change', ...toFields('birth-cert-name-correction'));

describe('the engine with a hidden number', () => {
  it('uses nothing from the sentence, asks once not to say such numbers aloud, and asks again', () => {
    const s = birthFields();
    expect(s.step).toBe('FIELDS');
    const o = hear(s, 'my mobile is 98765 43210');
    expect(o.say.map((x) => x.key)).toEqual(['privacy.masked', 'field.reg_no.ask']);
    expect(o.say.filter((x) => x.key === 'privacy.masked')).toHaveLength(1);
    expect({ ...o.session, privacyWarned: undefined }).toEqual({ ...s, privacyWarned: undefined });
    expect(o.session.privacyWarned).toBe(true);
    const again = hear(o.session, '1234 5678 9012');
    expect(again.say.map((x) => x.key)).toEqual(['privacy.masked_field']);
    expect(again.say[0].text).toBe('I hid a long number. Please say only the Registration no., or type it.');
    expect(again.session).toEqual(o.session);
  });

  it('says a short line on every later hidden number, away from the fields too', () => {
    let s = run(newSession('en'), 'birth certificate name change', ...toFields('birth-cert-name-correction').slice(0, -1));
    expect(s.step).toBe('DOCS');
    s = hear(s, 'my aadhaar is 2345 6789 0123').session;
    for (let n = 0; n < 2; n++) expect(hear(s, 'mobile 98765 43210').say.map((x) => x.key)).toEqual(['privacy.masked_short', 'docs.ask']);
  });

  it('never fills any field of any pack from a spoken private number', () => {
    for (const sk of SKILLS) {
      sk.fields.forEach((f, idx) => {
        const s = { ...newSession('en'), skillId: sk.id, step: 'FIELDS' as const, fieldIdx: idx };
        for (const said of ['9876543210', `my ${f.id} is nine eight seven six five four three two one zero`, '૧૨૩૪ ૫૬૭૮ ૯૦૧૨']) {
          const o = hear(s, said).session;
          expect(o.pending, `${sk.id}.${f.id}: ${said}`).toBeNull();
          expect(o.answers, `${sk.id}.${f.id}: ${said}`).toEqual({});
          expect(o.prefill, `${sk.id}.${f.id}: ${said}`).toEqual({});
        }
      });
    }
  });

  it('keeps the normal flow for registration numbers and amounts', () => {
    expect(hear(birthFields(), 'B 2019 04821').session.pending).toBe('B/2019/04821');
    const income = run(newSession('en'), 'income certificate', ...toFields('income-certificate'), 'Rudra Shah', 'yes');
    expect(income.step).toBe('FIELDS');
    expect(hear(income, 'my income is 1,20,000').session.pending).toBe('120000');
    expect(hear(income, 'two lakh fifty thousand').session.pending).toBe('250000');
  });

  it('still remembers a date said together with the registration number', () => {
    for (const said of ['B 2019 04821 15 August 2019', 'બી ૨૦૧૯ ૦૪૮૨૧ ૧૫ ઓગસ્ટ ૨૦૧૯', 'बी २०१९ ०४८२१ १५ अगस्त २०१९']) {
      const o = hear(birthFields(), said);
      expect(o.say.map((x) => x.key), said).not.toContain('privacy.masked');
      expect(o.session.prefill.dob?.value, said).toBe('2019-08-15');
    }
  });

  it('changes nothing on the print step', () => {
    const s = { ...birthFields(), step: 'PRINT' as const };
    expect(step(s, { intent: 'unknown', text: MASK, masked: true }).say).toEqual([]);
  });
});

describe('the session is wiped after 5 minutes idle', () => {
  it('waits five minutes, as the privacy answer tells people', () => {
    expect(IDLE_WIPE_MS).toBe(5 * 60 * 1000);
    for (const lang of ['gu', 'hi', 'en'] as const) expect(t(lang, 'faq.privacy'), lang).toContain(`${IDLE_WIPE_MS / 60000} `);
  });

  it('fires once after the wait, and every interaction starts the wait again', () => {
    let now = 0;
    let wiped = 0;
    const w = createIdleWatch(IDLE_WIPE_MS, () => wiped++, () => now);
    now = IDLE_WIPE_MS - 1;
    w.check();
    expect(wiped).toBe(0);
    w.poke();
    now += IDLE_WIPE_MS - 1;
    w.check();
    expect(wiped).toBe(0);
    now += 1;
    w.check();
    w.check();
    expect(wiped).toBe(1);
    w.poke();
    now += IDLE_WIPE_MS;
    w.check();
    expect(wiped).toBe(2);
  });

  it('counts real time, so a tab that slept past the wait is wiped on its next check', () => {
    let now = 1_000;
    let wiped = false;
    const w = createIdleWatch(IDLE_WIPE_MS, () => (wiped = true), () => now);
    now += 60 * 60 * 1000;
    w.check();
    expect(wiped).toBe(true);
  });
});

describe('"Start again" asks first when there are answers to lose', () => {
  it('asks only once the person has said something about themselves', () => {
    const fresh = birthFields();
    expect(hasPersonalData(newSession('gu'))).toBe(false);
    expect(hasPersonalData(fresh)).toBe(false); // a chosen form, gates and papers hold nothing personal
    const pending = hear(fresh, 'B 2019 04821').session;
    expect(hasPersonalData(pending)).toBe(true); // a value waiting for its yes
    expect(hasPersonalData(hear(pending, 'yes').session)).toBe(true); // a kept answer
    expect(hasPersonalData({ ...fresh, prefill: { dob: { value: '2019-08-15' } } })).toBe(true); // a value heard early
  });
});

describe('a private number typed on the keypad is never spoken', () => {
  it('reads back and reviews only the last four digits, so the full number never reaches Say.text', () => {
    const sk: Skill = { ...withMobile(), id: 'test-private', gates: [] };
    sk.fields = sk.fields.filter((f) => f.id === 'mobile').map((f) => ({ ...f, labelKey: 'field.reg_no.label', askKey: 'field.reg_no.ask' }));
    SKILLS.push(sk);
    try {
      const s = { ...newSession('en'), skillId: sk.id, step: 'FIELDS' as const };
      const typed = step(s, { intent: 'value', text: '9876543210' }); // the keypad entry, which is not masked
      expect(typed.session.pending).toBe('9876543210');
      expect(typed.say.map((x) => x.text)).toEqual(['the number ending in 3 2 1 0. Correct?']);
      const review = step(typed.session, { intent: 'yes', text: 'yes' });
      expect(review.session.step).toBe('REVIEW');
      for (const o of [typed, review]) expect(JSON.stringify(o.say)).not.toMatch(/98765|9876543210/);
      expect(review.say.map((x) => x.text).join(' ')).toContain('3 2 1 0');
      expect(rowDisplay(review.session, sk.fields[0])).toBe('9876543210'); // the printed sheet still shows it
    } finally {
      SKILLS.splice(SKILLS.indexOf(sk), 1);
    }
  });
});

describe('a real field that takes long numbers: the property form\'s tenement number', () => {
  /** What the screen does: hide private numbers (keeping long ones where the field takes them), label offline, then step. */
  const hearAt = (s: Session, said: string): Out => {
    const allowLong = s.step === 'FIELDS' && s.awaiting === 'value' && !!currentField(s)?.allowLongNumbers;
    const { text, masked } = maskPrivateNumbers(said, { allowLong });
    const i = localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
    return step(s, masked ? { ...i, masked: true } : i);
  };
  const atTenement = (): Session => {
    const s = run(newSession('en'), 'property tax name transfer', ...toFields('property-name-transfer'));
    expect(currentField(s)?.id).toBe('tenement_no');
    expect(currentField(s)?.allowLongNumbers).toBe(true);
    return s;
  };

  it('keeps a 12-digit tenement number, typed or spoken, and reads it back', () => {
    for (const said of ['1234 5678 9012', 'tenement number 123456789012', 'one two three four five six seven eight nine zero one two']) {
      const o = hearAt(atTenement(), said);
      expect(o.say.map((x) => x.key), said).not.toContain('privacy.masked');
      expect(o.session.pending, said).toBe('123456789012');
    }
  });

  it('still hides a mobile or Aadhaar number said in that field, and uses nothing from it', () => {
    for (const said of ['my mobile is 98765 43210', '2345 6789 0124']) {
      const o = hearAt(atTenement(), said);
      expect(o.say[0].key, said).toBe('privacy.masked');
      expect(o.session.pending, said).toBeNull();
    }
  });

  it('is looked up from the pack', () => {
    expect(longNumbersAllowed('property-name-transfer', 'tenement_no')).toBe(true);
    expect(longNumbersAllowed('property-name-transfer', 'seller_name')).toBe(false);
  });
});
