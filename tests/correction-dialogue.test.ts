import { describe, expect, it } from 'vitest';
import { nameForms } from '../lib/parsers';
import { localInterpret, stripPolarity } from '../lib/intents';
import { expectsYesNo, nameFix, newSession, pickNamePart, skillOf, step } from '../lib/engine';
import type { FieldType, Interp, Lang, Out, Session } from '../lib/types';

/** Correcting a value at its read-back, replayed turn by turn through the engine, the way the screen drives it. */

const RMP = 'Rudra Mahendrabhai Patel';
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const keys = (o: Out) => o.say.map((x) => x.key);
/** A spoken sentence with a recognition confidence, as the voice layer passes it. */
const heard = (s: Session, text: string, confidence?: number): Out => step(s, { ...localInterpret(text, ctxOf(s)), confidence });
const BIRTH = 'birth certificate name change';
const INCOME = 'I need an income certificate';

/**
 * Asked for the first field of a type. Each gate is answered from the pack itself (the answer that passes it) and the papers
 * with "yes", then the question moves straight to that field, so a pack that gains a gate or a field does not break these tests.
 */
function atField(lang: Lang, type: FieldType, request = BIRTH): Session {
  let s = run(newSession(lang), request, 'yes');
  for (const g of skillOf(s)!.gates) s = say(s, g.pass ? 'yes' : 'no').session;
  s = say(s, 'yes').session;
  const idx = skillOf(s)!.fields.findIndex((f) => f.type === type);
  expect(s.step).toBe('FIELDS');
  expect(idx).toBeGreaterThanOrEqual(0);
  return { ...s, fieldIdx: idx, awaiting: 'value', pending: null, pendingLatin: null, pendingLocal: null };
}
const atName = (lang: Lang) => atField(lang, 'person_name');

describe('conversation: correcting a name at the read-back', () => {
  it('replays the demo in English: spelled read-back, "two As", read again, and only a yes keeps it', () => {
    let o = say(atName('en'), 'Rudra Mahendrabhai Patel');
    expect(texts(o)).toBe('I heard R-U-D-R-A, Rudra Mahendrabhai Patel. Correct?');
    o = say(o.session, 'No, Rudra with two As.');
    expect(texts(o)).toBe('Got it, R-U-D-R-A-A. Let me read it once more. Rudraa Mahendrabhai Patel. Correct?');
    expect(o.session).toMatchObject({ awaiting: 'confirm', pending: 'Rudraa Mahendrabhai Patel', pendingLatin: 'RUDRAA MAHENDRABHAI PATEL' });
    expect(o.session.pendingLocal).toBe('રુદ્રા મહેન્દ્રભાઈ પટેલ');
    expect(o.session.answers.correct_name).toBeUndefined();
    const nameIdx = o.session.fieldIdx;
    o = say(o.session, 'yes');
    expect(o.session.answers.correct_name).toMatchObject({ confirmed: true, value: 'Rudraa Mahendrabhai Patel', latin: 'RUDRAA MAHENDRABHAI PATEL' });
    expect(o.session.fieldIdx).toBe(nameIdx + 1);
  });

  it('replays the demo in Gujarati', () => {
    let o = say(atName('gu'), 'રુદ્ર મહેન્દ્રભાઈ પટેલ');
    expect(texts(o)).toBe('મેં સાંભળ્યું R-U-D-R-A, રુદ્ર મહેન્દ્રભાઈ પટેલ. બરાબર?');
    o = say(o.session, 'ના, રુદ્રમાં બે A');
    expect(texts(o)).toBe('સમજાઈ ગયું, R-U-D-R-A-A. ફરી એક વાર વાંચું છું. રુદ્રા મહેન્દ્રભાઈ પટેલ. બરાબર?');
    expect(o.session.answers.correct_name).toBeUndefined();
    o = say(o.session, 'હા');
    expect(o.session.answers.correct_name).toMatchObject({ confirmed: true, latin: 'RUDRAA MAHENDRABHAI PATEL', local: 'રુદ્રા મહેન્દ્રભાઈ પટેલ' });
  });

  it('replays the demo in Hindi', () => {
    let o = say(atName('hi'), 'रुद्र महेंद्रभाई पटेल');
    expect(texts(o)).toBe('मैंने सुना R-U-D-R-A, रुद्र महेंद्रभाई पटेल। सही है?');
    o = say(o.session, 'नहीं, रुद्र में दो ए');
    expect(texts(o)).toBe('समझ गया, R-U-D-R-A-A। एक बार फिर पढ़ता हूँ। रुद्रा महेंद्रभाई पटेल। सही है?');
    expect(o.session.answers.correct_name).toBeUndefined();
    o = say(o.session, 'हाँ');
    expect(o.session.answers.correct_name).toMatchObject({ confirmed: true, value: 'रुद्रा महेंद्रभाई पटेल', latin: 'RUDRAA MAHENDRABHAI PATEL' });
  });

  it('asks which part is wrong when it cannot tell, then asks for that part only', () => {
    const at = say(atName('en'), RMP).session;
    let o = say(at, 'No, Shah');
    expect(texts(o)).toBe('Which part is wrong? Say it or tap it.');
    expect(o.session.pending).toBe(RMP);
    expect(nameFix(o.session)).toEqual({ words: [{ local: 'રુદ્ર', latin: 'RUDRA' }, { local: nameForms('Mahendrabhai').local, latin: 'MAHENDRABHAI' }, { local: 'પટેલ', latin: 'PATEL' }], chosen: null });
    o = say(o.session, 'the surname');
    expect(texts(o)).toBe('What should Patel be?');
    expect(nameFix(o.session)?.chosen).toBe(2);
    o = say(o.session, 'Shah');
    expect(texts(o)).toBe('Got it, S-H-A-H. Let me read it once more. Rudra Mahendrabhai Shah. Correct?');
    expect(nameFix(o.session)).toBeNull();
    expect(o.session.answers.correct_name).toBeUndefined();
    o = say(o.session, 'yes');
    expect(o.session.answers.correct_name).toMatchObject({ confirmed: true, latin: 'RUDRA MAHENDRABHAI SHAH', local: `રુદ્ર ${nameForms('Mahendrabhai').local} શાહ` });
  });

  it('takes a tap on a word, and a spelled answer for it', () => {
    const which = say(say(atName('en'), RMP).session, 'no');
    expect(texts(which)).toBe('Which part is wrong? Say it or tap it.');
    const tapped = pickNamePart(which.session, 2);
    expect(texts(tapped)).toBe('What should Patel be?');
    expect(nameFix(tapped.session)?.chosen).toBe(2);
    const o = say(tapped.session, 'S H A H');
    expect(o.session.pendingLatin).toBe('RUDRA MAHENDRABHAI SHAH');
    // A tap outside a name read-back changes nothing.
    expect(pickNamePart(atName('en'), 0).session.fixing).toBeFalsy();
  });

  it('says "which part" in the chosen language, and repeats it on request', () => {
    const which = say(say(atName('gu'), 'રુદ્ર મહેન્દ્રભાઈ પટેલ').session, 'ના');
    expect(texts(which)).toBe('કયો ભાગ ખોટો છે? બોલો અથવા દબાવો.');
    expect(texts(say(which.session, 'ફરીથી'))).toBe('કયો ભાગ ખોટો છે? બોલો અથવા દબાવો.');
    expect(texts(say(which.session, 'हिंदी'))).toMatch(/कौन सा हिस्सा गलत है/);
    const part = say(which.session, 'અટક');
    expect(texts(part)).toBe('પટેલ ની જગ્યાએ શું લખું?');
    expect(say(part.session, 'શાહ').session.pending).toBe('રુદ્ર મહેન્દ્રભાઈ શાહ');
  });

  it('never confirms by itself: a yes to "which part?" reads the name back again', () => {
    const which = say(say(atName('en'), RMP).session, 'no');
    const o = say(which.session, 'yes');
    expect(texts(o)).toBe(`I heard R-U-D-R-A, ${RMP}. Correct?`);
    expect(o.session.answers.correct_name).toBeUndefined();
    expect(nameFix(o.session)).toBeNull();
    expect(say(o.session, 'yes').session.answers.correct_name?.confirmed).toBe(true);
  });

  it('offers the buttons after two unclear answers', () => {
    const at = say(atName('en'), RMP).session;
    const o = say(say(at, 'No, Shah').session, 'Kumar');
    expect(texts(o)).toBe("Which part is wrong? Say it or tap it. Let's use the buttons or typing instead.");
  });

  it('forgets a half-done correction once the value is asked again', () => {
    const which = say(say(atName('en'), RMP).session, 'no');
    const back = say(which.session, 'go back');
    expect(back.session.awaiting).toBe('value');
    const again = say(back.session, RMP);
    expect(texts(again)).toBe(`I heard R-U-D-R-A, ${RMP}. Correct?`);
    expect(nameFix(again.session)).toBeNull();
  });

  it('applies the same correction whichever label a model gave the sentence', () => {
    const at = say(atName('en'), RMP).session;
    for (const intent of ['no', 'value', 'unknown'] as const) {
      const o = step(at, { intent, text: 'No, Rudra with two As', value: intent === 'value' ? 'Rudra with two' : undefined } as Interp);
      expect(o.session.pendingLatin, intent).toBe('RUDRAA MAHENDRABHAI PATEL');
    }
    // A model's value is only a fallback, and goes through the same checks.
    expect(step(at, { intent: 'value', text: 'umm the end bit is wrong yaar', value: 'Patil' } as Interp).session.pendingLatin).toBe('RUDRA MAHENDRABHAI PATIL');
    // "Yes, but ..." still corrects; a plain yes keeps it.
    expect(step(at, { intent: 'yes', text: 'yes, but the surname is Shah' }).session.pendingLatin).toBe('RUDRA MAHENDRABHAI SHAH');
    expect(step(at, { intent: 'yes', text: 'yes' }).session.answers.correct_name?.confirmed).toBe(true);
  });

  it('keeps the edit boxes working during a correction', () => {
    const which = say(say(atName('en'), RMP).session, 'no');
    const o = step(which.session, { intent: 'set', text: '', local: 'રુદ્રા પટેલ', latin: 'RUDRAA PATEL' });
    expect(o.session).toMatchObject({ pendingLatin: 'RUDRAA PATEL', pendingLocal: 'રુદ્રા પટેલ', awaiting: 'confirm' });
    expect(nameFix(o.session)).toBeNull();
    expect(texts(o)).toBe('I heard R-U-D-R-A-A, રુદ્રા પટેલ. Correct?');
  });

  it('works for any name field, such as the applicant on the income certificate', () => {
    let o = say(atField('en', 'person_name', INCOME), 'Meera Sha');
    expect(texts(o)).toBe('I heard M-E-E-R-A, Meera Sha. Correct?');
    o = say(o.session, 'no, the surname is Shah');
    expect(o.session.pendingLatin).toBe('MEERA SHAH');
  });
});

describe('conversation: everyday ways of saying yes at a read-back', () => {
  it('keeps the name on "theek hai", "હો", "બરોબર છે", "yup" and "bilkul sahi hai"', () => {
    for (const [lang, name, yes] of [['hi', 'रुद्र महेंद्रभाई पटेल', 'theek hai'], ['gu', 'રુદ્ર મહેન્દ્રભાઈ પટેલ', 'હો'], ['gu', 'રુદ્ર મહેન્દ્રભાઈ પટેલ', 'બરોબર છે'], ['en', RMP, 'yup'], ['hi', RMP, 'bilkul sahi hai']] as const) {
      const o = say(say(atName(lang), name).session, yes);
      expect(o.session.answers.correct_name?.confirmed, yes).toBe(true);
    }
  });

  it('still hears a no in "theek nahi hai", and takes no soft yes at a rule check', () => {
    const o = say(say(atName('hi'), RMP).session, 'theek nahi hai');
    expect(o.session.answers.correct_name).toBeUndefined();
    expect(texts(o)).toBe('कौन सा हिस्सा गलत है? बोलिए या दबाइए।');
    const gate = { step: 'GATES' as const, expectYesNo: true, inField: false };
    for (const soft of ['theek hai', 'fine', 'chalega', 'બરોબર છે', 'yup']) expect(localInterpret(soft, gate).intent, soft).not.toBe('yes');
    expect(localInterpret('yes', gate).intent).toBe('yes');
    expect(localInterpret('theek nahi hai', gate).intent).toBe('no');
    expect(localInterpret('ho sakta hai', gate).intent).not.toBe('yes');
    // At a gate the question is asked again rather than passed.
    const gateAt = run(newSession('hi'), BIRTH, 'yes');
    expect(gateAt.step).toBe('GATES');
    const atGate = say(gateAt, 'theek hai').session;
    expect(atGate.gateIdx).toBe(gateAt.gateIdx);
    expect(atGate.step).toBe('GATES');
  });
});

describe('conversation: a no-word turns "ठीक" and "ઠીક" into a no', () => {
  it('does not start the form on "ठीक नहीं है" or "ઠીક નથી"', () => {
    for (const [lang, no, plain] of [['hi', 'ठीक नहीं है', 'नहीं'], ['hi', 'ठीक नहीं', 'नहीं'], ['gu', 'ઠીક નથી', 'ના']] as const) {
      const req = run(newSession(lang), BIRTH);
      expect(req.step, no).toBe('REQUEST');
      const o = say(req, no).session;
      expect(o.step, no).not.toBe('GATES');
      expect(o, no).toEqual(say(req, plain).session);
    }
  });

  it('turns the read-back down, and never skips the field', () => {
    const hi = say(say(atName('hi'), 'रुद्र महेंद्रभाई पटेल').session, 'ठीक नहीं है');
    expect(hi.session.answers.correct_name).toBeUndefined();
    expect(hi.session.awaiting).toBe('confirm');
    expect(texts(hi)).toBe('कौन सा हिस्सा गलत है? बोलिए या दबाइए।');
    const gu = say(say(atName('gu'), 'રુદ્ર મહેન્દ્રભાઈ પટેલ').session, 'ઠીક નથી');
    expect(gu.session.answers.correct_name).toBeUndefined();
    expect(texts(gu)).toBe('કયો ભાગ ખોટો છે? બોલો અથવા દબાવો.');
    const date = say(say(atField('gu', 'date'), '15 August 2019').session, 'ઠીક નથી').session;
    expect(date.answers.dob).toBeUndefined();
    expect(date.awaiting).toBe('value');
    // However the sentence was labelled.
    const at = say(atName('en'), RMP).session;
    const o = step(at, { intent: 'dont_have', text: "I don't have it" });
    expect(o.session.answers.correct_name).toBeUndefined();
    expect(o.session.fieldIdx).toBe(at.fieldIdx);
  });

  it('leaves a plain yes word with a no-word undecided, as before', () => {
    const ctx = { step: 'FIELDS' as const, expectYesNo: true, inField: false };
    expect(localInterpret('not correct', ctx).intent).toBe('no');
    expect(localInterpret('yes no problem', ctx).intent).toBe('unknown');
    expect(localInterpret('हाँ, नहीं', ctx).intent).toBe('unknown');
  });
});

describe('conversation: a reply that says nothing about the name', () => {
  it('asks for a yes or no again with the read-back, not "which part"', () => {
    const at = say(atName('en'), RMP).session;
    for (const reply of ['next', 'go ahead', 'Shah']) {
      const o = say(at, reply);
      expect(texts(o), reply).toBe(`I didn't catch a yes or no. I heard R-U-D-R-A, ${RMP}. Correct?`);
      expect(o.session.pending, reply).toBe(RMP);
      expect(nameFix(o.session), reply).toBeNull();
    }
    // "Wait" asks Mitra to wait (lib/checkin.ts): the value is kept as it is, and the read-back comes when the person is back.
    const wait = say(at, 'wait');
    expect(texts(wait)).toBe("Of course, take your time. Tap the mic or type when you're ready.");
    expect(wait.session).toEqual(at);
    expect(wait.pause).toBe(true);
    // With a no, something unclear still asks which part is wrong.
    expect(texts(say(at, 'No, Shah'))).toBe('Which part is wrong? Say it or tap it.');
    // Whatever label a model gave it.
    expect(step(at, { intent: 'value', text: 'go ahead', value: 'go ahead' }).session.pending).toBe(RMP);
  });

  it('hears "one second" as time, not as the second word', () => {
    const at = say(atName('en'), RMP).session;
    // "One second" asks Mitra to wait: nothing changes, and no word of the name is chosen.
    const o = say(at, 'one second');
    expect(texts(o)).toBe("Of course, take your time. Tap the mic or type when you're ready.");
    expect(o.session).toEqual(at);
    expect(nameFix(o.session)).toBeNull();
    // Asked "which part is wrong?", a bare "second" picks the second word, but "one second" still does not.
    const which = say(at, 'no').session;
    expect(texts(say(which, 'second'))).toBe('What should Mahendrabhai be?');
    expect(say(which, 'one second').session).toEqual(which);
    expect(texts(say(which, 'one second'))).not.toMatch(/Mahendrabhai/);
  });

  it('never turns such a reply into a one-word name', () => {
    const one = say(atName('en'), 'Rudra').session;
    const o = say(one, 'go ahead');
    expect(o.session.pending).toBe('Rudra');
    expect(texts(o)).toBe("I didn't catch a yes or no. I heard R-U-D-R-A, Rudra. Correct?");
    expect(say(one, 'Aarav').session.pending).toBe('Aarav');
  });
});

describe('conversation: "change ..." while a value is read back', () => {
  it('corrects the value being read back instead of asking for it again', () => {
    const at = say(atName('en'), RMP).session;
    const o = say(at, 'change the surname to Shah');
    expect(texts(o)).toBe('Got it, S-H-A-H. Let me read it once more. Rudra Mahendrabhai Shah. Correct?');
    expect(o.session).toMatchObject({ awaiting: 'confirm', pendingLatin: 'RUDRA MAHENDRABHAI SHAH', editing: false });
    expect(o.session.answers.correct_name).toBeUndefined();
    expect(say(at, 'fix the spelling to Rudraa').session.pendingLatin).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(texts(say(at, 'change the name'))).toBe('Which part is wrong? Say it or tap it.');
  });

  it('hears "the correct spelling is Rudraa" as a correction, though "correct" is also a yes word', () => {
    const at = say(atName('en'), RMP).session;
    const o = say(at, 'the correct spelling is Rudraa');
    expect(o.session.pendingLatin).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(o.session.answers.correct_name).toBeUndefined();
    // A plain "correct" still keeps the name.
    expect(say(at, 'correct').session.answers.correct_name?.confirmed).toBe(true);
  });

  it('does the same in Gujarati and Hindi', () => {
    expect(say(say(atName('gu'), 'રુદ્ર મહેન્દ્રભાઈ પટેલ').session, 'અટક બદલો, શાહ').session.pending).toBe('રુદ્ર મહેન્દ્રભાઈ શાહ');
    expect(say(say(atName('hi'), 'रुद्र महेंद्रभाई पटेल').session, 'नाम बदलो, रुद्रा').session.pendingLatin).toBe('RUDRAA MAHENDRABHAI PATEL');
  });

  it('takes a model\'s change with no field as a correction too', () => {
    const at = say(atName('en'), RMP).session;
    expect(step(at, { intent: 'change', text: 'make the surname Shah' }).session.pendingLatin).toBe('RUDRA MAHENDRABHAI SHAH');
  });

  it('still jumps to another field when the change names it', () => {
    const at = say(atName('en'), RMP).session;
    const o = say(at, 'change the date of birth');
    const dob = skillOf(at)!.fields.findIndex((f) => f.type === 'date');
    expect(o.session).toMatchObject({ fieldIdx: dob, awaiting: 'value', pending: null, editing: true });
    expect(step(at, { intent: 'change', text: '', field: 'dob' }).session.fieldIdx).toBe(dob);
  });

  it('corrects other kinds of value the same way', () => {
    const date = say(atField('en', 'date'), '15 August 2019').session;
    expect(say(date, 'change it to the 16th').session.pending).toBe('2019-08-16');
    expect(say(date, 'change the date to 16 September 2019').session).toMatchObject({ pending: '2019-09-16', awaiting: 'confirm', editing: false });
    const regno = say(atField('en', 'regno'), 'B 2019 04821').session;
    expect(say(regno, 'change it to B 2019 04812').session.pending).toBe('B/2019/04812');
  });
});

describe('conversation: "but" in a correction', () => {
  it('asks for the surname on "theek hai par surname galat hai", and never makes "Par" a surname', () => {
    const o = say(say(atName('hi'), RMP).session, 'theek hai par surname galat hai');
    expect(texts(o)).toBe('Patel की जगह क्या लिखूँ?');
    expect(o.session.pending).toBe(RMP);
  });

  it('hears "વચ્ચેનું" and "बीच वाला" as the middle part', () => {
    expect(texts(say(say(atName('gu'), 'રુદ્ર મહેન્દ્રભાઈ પટેલ').session, 'વચ્ચેનું ખોટું છે'))).toBe('મહેન્દ્રભાઈ ની જગ્યાએ શું લખું?');
    expect(texts(say(say(atName('hi'), 'रुद्र महेंद्रभाई पटेल').session, 'नहीं, बीच वाला'))).toBe('महेंद्रभाई की जगह क्या लिखूँ?');
  });
});

describe('conversation: corrections and the low-confidence ladder', () => {
  it('asks "Did you say …?" for a name heard unsurely, still spelling the first name', () => {
    expect(texts(heard(atName('en'), RMP, 0.5))).toBe(`Did you say R-U-D-R-A, ${RMP}?`);
    expect(texts(heard(atName('gu'), 'રુદ્ર મહેન્દ્રભાઈ પટેલ', 0.5))).toBe('તમે R-U-D-R-A, રુદ્ર મહેન્દ્રભાઈ પટેલ કહ્યું?');
    expect(texts(heard(atName('hi'), 'रुद्र महेंद्रभाई पटेल', 0.5))).toBe('क्या आपने R-U-D-R-A, रुद्र महेंद्रभाई पटेल कहा?');
  });

  it('a plain no to an unsure read-back asks to say it slowly; to a sure one of a longer name, which part is wrong', () => {
    const unsure = heard(atName('en'), RMP, 0.5).session;
    for (const no of ['no', 'no, that is wrong']) {
      const o = say(unsure, no);
      expect(o.slow, no).toBe(true);
      expect(keys(o)[0], no).toBe('unsure.slow');
      expect(o.session.awaiting, no).toBe('value');
    }
    const sure = heard(atName('en'), RMP, 0.95).session;
    for (const no of ['no', 'no, that is wrong']) {
      const o = say(sure, no);
      expect(o.slow, no).toBeUndefined();
      expect(texts(o), no).toBe('Which part is wrong? Say it or tap it.');
      expect(o.session.pending, no).toBe(RMP);
    }
  });

  it('reads a correction heard unsurely back as "Did you say …?", and a plain no then asks to say it slowly', () => {
    const sure = heard(atName('en'), 'Arav Patel', 0.95).session;
    const o = heard(sure, 'no, Aarav Patel', 0.3);
    expect(texts(o)).toBe('Did you say A-A-R-A-V, Aarav Patel?');
    expect(o.session).toMatchObject({ pending: 'Aarav Patel', awaiting: 'confirm', unsure: { field: 'correct_name', pending: true } });
    expect(say(o.session, 'no').slow).toBe(true);
    expect(texts(heard(heard(atName('en'), RMP, 0.95).session, 'No, Rudra with two As', 0.4))).toBe('Did you say R-U-D-R-A-A, Rudraa Mahendrabhai Patel?');
    // Heard surely, the correction keeps its "Got it".
    expect(texts(heard(sure, 'no, Aarav Patel', 0.95))).toBe('Got it, A-A-R-A-V. Let me read it once more. Aarav Patel. Correct?');
    // Other fields too.
    const date = heard(atField('en', 'date'), '15 August 2019', 0.95).session;
    expect(texts(heard(date, 'No, the 16th', 0.4))).toBe('Did you say 16 August 2019?');
  });

  it('keeps the which-part flow working while a name is in doubt', () => {
    const unsure = heard(atName('en'), RMP, 0.5).session;
    let o = heard(unsure, 'no, the surname', 0.5);
    expect(texts(o)).toBe('What should Patel be?');
    expect(nameFix(o.session)?.chosen).toBe(2);
    // A yes or no too unsure to act on asks for the part again, not the whole name.
    expect(texts(heard(o.session, 'yes', 0.3))).toBe("I'm not sure I heard that. Please say yes or no, or tap a button below. What should Patel be?");
    // A yes to the part question keeps nothing and asks again, still as a question.
    const yes = heard(o.session, 'yes', 0.9);
    expect(texts(yes)).toBe(`Did you say R-U-D-R-A, ${RMP}?`);
    expect(yes.session.answers.correct_name).toBeUndefined();
    expect(yes.session.unsure?.pending).toBe(true);
    // The new part, heard unsurely, is asked as a question; heard surely, it is "Got it".
    o = heard(o.session, 'Shah', 0.4);
    expect(texts(o)).toBe('Did you say R-U-D-R-A, Rudra Mahendrabhai Shah?');
    expect(nameFix(o.session)).toBeNull();
    expect(texts(heard(heard(unsure, 'no, the surname', 0.9).session, 'Shah', 0.95))).toBe('Got it, S-H-A-H. Let me read it once more. Rudra Mahendrabhai Shah. Correct?');
    // A sure read-back, a no, then "which part" works as before; the yes that follows keeps the name.
    const which = say(heard(atName('en'), RMP, 0.95).session, 'no').session;
    expect(texts(heard(which, 'second', 0.9))).toBe('What should Mahendrabhai be?');
    expect(say(say(which, 'yes').session, 'yes').session.answers.correct_name?.confirmed).toBe(true);
  });
});

describe('conversation: correcting a date at the read-back', () => {
  it('changes only the day or the month, and still needs a yes', () => {
    const at = say(atField('en', 'date'), '15 August 2019').session;
    expect(at.pending).toBe('2019-08-15');
    let o = say(at, 'No, the 16th');
    expect(o.session.pending).toBe('2019-08-16');
    expect(texts(o)).toBe('16 August 2019. Correct?');
    o = say(o.session, 'No, September');
    expect(o.session.pending).toBe('2019-09-16');
    expect(o.session.answers.dob).toBeUndefined();
    expect(say(o.session, 'yes').session.answers.dob).toMatchObject({ value: '2019-09-16', confirmed: true });
  });
});

describe('conversation: a correction keeps its digits', () => {
  it('hears "no, B 2019 04812" at a registration-number read-back', () => {
    const at = say(atField('en', 'regno'), 'B 2019 04821').session;
    expect(at.pending).toBe('B/2019/04821');
    expect(say(at, 'no, B 2019 04812').session.pending).toBe('B/2019/04812');
    expect(say(at, 'no, B/2019/04812').session.pending).toBe('B/2019/04812');
    expect(say(at, 'ના, ૨૦૧૯૦૪૮૧૨').session.pending).toBe('B/2019/04812');
  });

  it('hears a whole new date or amount after a no', () => {
    const date = say(atField('en', 'date'), '15 August 2019').session;
    expect(say(date, 'no, 16 August 2019').session.pending).toBe('2019-08-16');
    expect(say(date, 'no, 16/08/2019').session.pending).toBe('2019-08-16');
    const amount = say(atField('en', 'amount', INCOME), '1 lakh').session;
    expect(amount.pending).toBe('100000');
    expect(say(amount, 'no, 1,50,000').session.pending).toBe('150000');
    expect(say(amount, 'nahi, 150000').session.pending).toBe('150000');
  });

  it('keeps numbers, with their slashes, when it drops the yes and no words', () => {
    expect(stripPolarity('no, B 2019 04812')).toBe('B 2019 04812');
    expect(stripPolarity('no 15/08/2019')).toBe('15/08/2019');
    expect(stripPolarity('નહીં ૧૫ ઓગસ્ટ ૨૦૧૯')).toBe('૧૫ ઓગસ્ટ ૨૦૧૯');
    expect(stripPolarity('no it is 1,20,000')).toBe('it is 1,20,000');
  });
});
