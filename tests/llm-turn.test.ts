import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { currentField, expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import { CATALOGUE, type CatalogueEntry } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { t } from '../lib/i18n';
import { spellWord } from '../lib/corrections';
import { afterHold, interpretTurn, mergeReply, modelContext, prepareTurn, readReply, type ModelDeps, type ModelReply, type TurnSource } from '../lib/turn';
import type { Interp, Lang, Out, Session } from '../lib/types';

/**
 * One turn as the screen runs it (app/start/page.tsx): prepareTurn, then interpretTurn against a fake /api/interpret, then the
 * engine. These pin which sentences reach the model, and that its labels still go through validation, read-back and a yes.
 */

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);

const birth = getSkill('birth-cert-name-correction')!;
const passing = (g: { pass: boolean }) => (g.pass ? 'yes' : 'no');
const atRequest = (lang: Lang = 'en') => run(newSession(lang), 'birth certificate name change');
const atGate = (lang: Lang = 'en') => run(atRequest(lang), 'yes');
const atDocs = (lang: Lang = 'en') => run(atGate(lang), ...birth.gates.map(passing));
const atRegNo = (lang: Lang = 'en') => run(atDocs(lang), 'yes');
const atName = (lang: Lang = 'en') => run(atRegNo(lang), 'B 2019 04821', 'yes');
const atDob = (lang: Lang = 'en') => run(atName(lang), 'Aarav Patel', 'yes');

/**
 * Runs `fn` with a listed-only ('planned') service in the catalogue, made here so these tests do not depend on which real
 * services are still planned. The engine reads the catalogue at each turn, so the entry is seen; it is removed afterwards.
 */
async function withPlanned<T>(fn: (id: string) => Promise<T>): Promise<T> {
  const entry: CatalogueEntry = {
    id: 'listed-only-service', status: 'planned', category: 'welfare', office: 'civic_centre',
    titleKey: 'catalogue.not_ready', descriptionKey: 'catalogue.not_ready', triggers: { gu: [], hi: [], en: [] },
  };
  CATALOGUE.push(entry);
  try {
    return await fn(entry.id);
  } finally {
    CATALOGUE.splice(CATALOGUE.indexOf(entry), 1);
  }
}

const NONE: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0 };

/** A fake server: records what the browser sends and answers with `reply` (or fails, or never answers). */
function server(reply: Partial<ModelReply> | 'error' | 'hang' | 502 = {}, enabled = true) {
  const calls: { url: string; body: { text: string; ctx: Record<string, unknown> } }[] = [];
  const deps: ModelDeps = {
    enabled,
    timeoutMs: 30,
    fetch: async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      if (reply === 'error') throw new TypeError('fetch failed');
      if (reply === 502) return Response.json({ error: 'vendor' }, { status: 502 });
      if (reply === 'hang') return new Promise((_ok, fail) => init.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))));
      return Response.json({ ...NONE, confidence: 0.95, ...reply });
    },
  };
  return { calls, deps };
}

async function turn(s: Session, text: string, srv = server(), source: TurnSource = 'voice', confidence?: number) {
  const p = prepareTurn(s, text, { source, confidence });
  const r = await interpretTurn(s, p, srv.deps);
  return { p, ...r, out: step(s, r.interp), calls: srv.calls };
}

describe('the fast path: answered by code, with no model call', () => {
  const fast: [string, () => Session, string, TurnSource?][] = [
    ['plain yes at a rule question', atGate, 'yes'],
    ['plain no in Gujarati', () => atGate('gu'), 'ના'],
    ['yes with filler in Hindi', () => atGate('hi'), 'हाँ जी'],
    ['yes at the form question', atRequest, 'haan ji'],
    ['all papers, at the papers step', () => atDocs('gu'), 'હા બધા છે'],
    ['no, that is wrong, at a read-back', () => run(atRegNo(), 'B 2019 04821'), "no that's wrong"],
    ['yes at a read-back', () => run(atRegNo(), 'B 2019 04821'), 'yes'],
    ['a bare language name', atRegNo, 'Hindi'],
    ['repeat', atName, 'repeat'],
    ['slowly', atName, 'ધીમે બોલો'],
    ['go back', atName, 'go back'],
    ['start again', atName, 'start again'],
    ['the desk helper', atName, 'call the helper'],
    ['a language Mitra does not speak', atName, 'என் பெயர் ஆரவ்'],
    ['a registration number on its own', atRegNo, 'B 2019 04821'],
    ['a registration number in Gujarati digits', () => atRegNo('gu'), 'બી ૨૦૧૯ ૦૪૮૨૧'],
    ['a date on its own', atDob, '15 August 2019'],
    ['a date with one word around it', () => atDob('gu'), '૧૫ ઓગસ્ટ ૨૦૧૯ છે'],
    ['a new date at the read-back', () => run(atDob(), '15 August 2019'), '16 August 2019'],
    ['print at the review', () => run(atDob(), '15 August 2019', 'yes'), 'print'],
    ['the keypad', atRegNo, 'B201904821', 'keypad'],
    ['the date picker', atDob, '2019-08-15', 'tap'],
    ['the yes button', atGate, 'Yes', 'tap'],
  ];
  for (const [what, at, text, source] of fast) {
    it(what, async () => {
      const r = await turn(at(), text, server(), source ?? 'voice');
      expect(r.p.fast).toBe(true);
      expect(r.via).toBe('fast');
      expect(r.reason).toBe(r.p.reason);
      expect(r.calls).toHaveLength(0);
    });
  }
  it('says which rule answered', async () => {
    const reasons = await Promise.all([
      turn(atGate(), 'yes'),
      turn(atName(), 'repeat'),
      turn(atRegNo(), 'Hindi'),
      turn(atDob(), '15 August 2019'),
      turn(atRegNo(), 'B201904821', server(), 'keypad'),
      turn(atGate(), 'Yes', server(), 'tap'),
      turn(atName(), 'call the helper'),
    ]);
    expect(reasons.map((r) => r.reason)).toEqual(['yes_no', 'repeat', 'lang', 'value', 'keypad', 'tap', 'helper']);
  });
});

describe('commands are whole words, and a name is never taken for one (audit Tier 1 #4)', () => {
  const names: [Lang, string][] = [['gu', 'ધીરેન પટેલ'], ['hi', 'धीरेंद्र कुमार'], ['gu', 'ફરીદા શેખ'], ['en', 'Tom Backer'], ['gu', 'ધીરે પટેલ'], ['en', 'Again Patel']];
  for (const [lang, name] of names) {
    it(`"${name}" at the name question is a name for the model, not a command`, async () => {
      const r = await turn(atName(lang), name, server({ intent: 'value', value: name, confidence: 0.95 }));
      expect(r.p.local.intent).toBe('value');
      expect(r.p.fast).toBe(false);
      expect(r.p.reason).toBe('name');
      expect(r.calls).toHaveLength(1);
      expect(r.out.session.awaiting).toBe('confirm');
    });
  }
  it('reads the name back with no model too, instead of asking the question again forever', () => {
    for (const [lang, name] of names) {
      const p = prepareTurn(atName(lang), name, { source: 'voice' });
      const out = step(atName(lang), p.local);
      expect(out.session.awaiting, name).toBe('confirm');
      expect(keys(out).at(-1), name).toMatch(/^readback\./);
    }
  });
  it('a new name said at the read-back is a correction, not "repeat"', async () => {
    const r = await turn(run(atName('gu'), 'આરવ પટેલ'), 'ફરીદા', server({ intent: 'value', value: 'ફરીદા', confidence: 0.9 }));
    expect(r.p.local.intent).not.toBe('repeat');
    expect(r.p.fast).toBe(false);
  });
  it('still hears a command on its own, or with the words that go with one, anywhere', () => {
    const cmds: [() => Session, string, string][] = [
      [() => atName('gu'), 'ધીમે બોલો', 'slow'],
      [() => atName('gu'), 'ફરીથી બોલો', 'repeat'],
      [() => atName('hi'), 'थोड़ा धीरे बोलिए', 'slow'],
      [() => atName('hi'), 'पीछे जाओ', 'back'],
      [atName, 'please say it again', 'repeat'],
      [atName, 'back', 'back'],
      [atGate, 'repeat the question', 'repeat'],
      [() => newSession('hi'), 'फिर से बोलिए', 'repeat'],
      [() => atRequest('gu'), 'ધીમે બોલો', 'slow'],
    ];
    for (const [at, text, intent] of cmds) {
      const p = prepareTurn(at(), text, { source: 'voice' });
      expect(p.local.intent, text).toBe(intent);
      expect(p.fast, text).toBe(true);
    }
  });
  it('sends a command with other words in it to the model', () => {
    for (const text of ['ok repeat', 'go back to the name']) expect(prepareTurn(atGate(), text, { source: 'voice' }).fast, text).toBe(false);
  });
});

describe('the routing sends what a person would call unclear to the model', () => {
  it('a value with only filler words around it is fast; with anything else it goes to the model', () => {
    expect(prepareTurn(atRegNo(), 'my number is B 2019 04821', { source: 'voice' }).fast).toBe(true);
    expect(prepareTurn(atDob(), 'she was born on 15 August 2019', { source: 'voice' }).fast).toBe(true);
    expect(prepareTurn(atDob(), '15 August 2019 Aarav', { source: 'voice' }).fast).toBe(false);
    expect(prepareTurn(atDob(), 'not 15 August 2019', { source: 'voice' }).fast).toBe(false);
  });
  it('an amount is fast only in digits: words, halves and two numbers go to the model', () => {
    const income = getSkill('income-certificate')!;
    let s = say(newSession('en'), 'income certificate').session;
    s = run(s, 'yes', ...income.gates.map(passing), 'yes', 'Aarav Patel', 'yes');
    expect(currentField(s)?.type).toBe('amount');
    for (const text of ['1,20,000', '₹ 1.2 lakh', '1 lakh 20 thousand', 'my yearly income is 120000 rupees']) expect(prepareTurn(s, text, { source: 'voice' }).fast, text).toBe(true);
    for (const text of ['एक लाख बीस हजार', 'સાડા ત્રણ લાખ', 'two lakh, I have 3 kids', '1 20 000', 'lakh']) expect(prepareTurn(s, text, { source: 'voice' }).fast, text).toBe(false);
  });
  it('a language word inside an answer is not a switch', () => {
    const p = prepareTurn(atName(), 'Hindi teacher', { source: 'voice' });
    expect(p.local.intent).toBe('lang');
    expect(p.fast).toBe(false);
    expect(p.reason).toBe('lang_plus');
    expect(prepareTurn(atName('gu'), 'ગુજરાતીમાં બોલો', { source: 'voice' }).fast).toBe(true);
  });
  it('print or send is fast only when said plainly, and "not yet" or a change is never a send', () => {
    const review = run(atDob(), '15 August 2019', 'yes');
    expect(review.step).toBe('REVIEW');
    expect(prepareTurn(review, 'everything is fine, print it', { source: 'voice' }).fast).toBe(true);
    expect(prepareTurn(review, 'send it to the counter', { source: 'voice' })).toMatchObject({ fast: true, reason: 'print' });
    const no = prepareTurn(review, "don't print yet, change the date", { source: 'voice' });
    // Offline this used to be taken as "print"; it is a change now, and still goes to the model.
    expect(no.local.intent).toBe('change');
    expect(no.fast).toBe(false);
    const notYet = prepareTurn(review, "don't send it yet", { source: 'voice' });
    expect(notYet.local.intent).not.toBe('print');
    expect(notYet.fast).toBe(false);
  });
});

describe('everything else goes to the model', () => {
  const slow: [string, () => Session, string, TurnSource?][] = [
    ['a request at the start', () => newSession('gu'), 'મારે જન્મના દાખલામાં નામ સુધારવું છે'],
    ['a request the word rules route by themselves', () => newSession('en'), 'birth certificate name correction'],
    ['a name, even on its own', atName, 'Aarav Patel'],
    ['a name in a sentence', atName, "my son's name is Aarav Patel"],
    ['a date with other values in the sentence', atDob, '15 August 2019 and his name is Aarav'],
    ['a correction at the read-back', () => run(atName(), 'Aarav Patel'), 'no, the surname is Shah'],
    ['a question about the field', atName, 'why do you need this?'],
    ['a question about data', atDocs, 'is my data safe?'],
    ['papers talk', atDocs, 'I have the Aadhaar but not the old certificate'],
    ['a yes where a value is expected', atName, 'yes'],
    ['words the rules cannot place', atGate, 'well it was registered at the hospital I think'],
    ['the typing box', atName, 'why do you need this', 'typed'],
  ];
  for (const [what, at, text, source] of slow) {
    it(what, async () => {
      const r = await turn(at(), text, server({ intent: 'question', faq: 'unknown' }), source ?? 'voice');
      expect(r.p.fast).toBe(false);
      expect(r.via).toBe('llm');
      expect(r.calls).toHaveLength(1);
    });
  }
  it('says why the model was asked', async () => {
    const r = await turn(atName(), 'Aarav Patel', server({ intent: 'value', value: 'Aarav Patel', confidence: 0.95 }));
    expect(r).toMatchObject({ via: 'llm', reason: 'name' });
    const q = await turn(atDocs(), 'is my data safe?', server({ intent: 'question', faq: 'privacy', confidence: 0.9 }));
    expect(q).toMatchObject({ via: 'llm', reason: 'question' });
  });
  it('sends no request at all without a model, and the offline rules answer as before', async () => {
    const srv = server({}, false);
    const r = await turn(atName(), "my son's name is Aarav Patel", srv);
    expect(srv.calls).toHaveLength(0);
    expect(r.via).toBe('local');
    expect(r.reason).toBe('no_model');
    expect(r.interp).toEqual(r.p.local);
  });
  it('sends ids, the value read back and the sentence: never a prompt, and never a keypad-only number', async () => {
    const r = await turn(run(atName(), 'Aarav Patel'), 'no, the surname is Shah');
    expect(r.calls[0].url).toBe('/api/interpret');
    expect(r.calls[0].body).toEqual({
      text: 'no, the surname is Shah',
      ctx: { lang: 'en', step: 'FIELDS', awaiting: 'confirm', skillId: 'birth-cert-name-correction', fieldId: 'correct_name', gateId: null, readback: 'Aarav Patel' },
    });
    expect(modelContext(atGate())).toMatchObject({ step: 'GATES', gateId: birth.gates[0].id });
    const which = say(newSession('en'), 'birth certificate').session;
    expect(modelContext(which)).toMatchObject({ step: 'WELCOME', choices: which.choices });
  });
});

describe('a hidden number never reaches the model (D9)', () => {
  it('sends nothing when the sentence held an Aadhaar or mobile number, and asks again', async () => {
    for (const text of ['my aadhaar is 2345 6789 0124', 'Aarav, mobile 98765 43210', 'नौ आठ सात छह पांच चार तीन दो एक शून्य']) {
      const r = await turn(atName(), text, server({ intent: 'value', value: 'Aarav', confidence: 0.99 }));
      expect(r.calls, text).toHaveLength(0);
      expect(r.p.masked).toBe(true);
      expect(r).toMatchObject({ via: 'local', reason: 'masked' });
      expect(r.out.session.pending).toBeNull();
      expect(keys(r.out)[0]).toMatch(/^privacy\./);
    }
  });
});

describe('the model labels; the engine still validates, reads back and waits for a yes', () => {
  it('reads back a value the model copied out, from the template, and keeps it only after a yes', async () => {
    const r = await turn(atName(), "my son's name is Aarav Patel", server({ intent: 'value', value: 'Aarav Patel', confidence: 0.95 }));
    expect(r.out.session.awaiting).toBe('confirm');
    expect(r.out.session.pending).toBe('Aarav Patel');
    expect(r.out.session.answers.correct_name).toBeUndefined();
    expect(r.out.say.at(-1)!.key).toBe('readback.person_name');
    expect(r.out.say.at(-1)!.text).toBe(t('en', 'readback.person_name', { spelled: spellWord(r.out.session.pendingLatin!), value: 'Aarav Patel' }));
    const yes = await turn(r.out.session, 'yes');
    expect(yes.calls).toHaveLength(0);
    expect(yes.out.session.answers.correct_name).toMatchObject({ value: 'Aarav Patel', confirmed: true });
  });
  it('turns down a value the parser rejects, whatever the model said', async () => {
    const r = await turn(atRegNo(), 'the number is in the cupboard', server({ intent: 'value', value: 'cupboard', confidence: 0.99 }));
    expect(r.out.session.pending).toBeNull();
    expect(keys(r.out)).toContain('invalid.regno');
  });
  it('remembers another field said in the same sentence, checked by its parser, and reads it back when its turn comes', async () => {
    const r = await turn(atName(), 'Aarav Patel, born 15 August 2019', server({ intent: 'value', value: 'Aarav Patel', fields: { dob: '15 August 2019' }, confidence: 0.95 }));
    expect(r.out.session.prefill.dob).toMatchObject({ value: '2019-08-15' });
    const next = say(r.out.session, 'yes');
    expect(keys(next)).toEqual(['prefill.heard', 'readback.date']);
    expect(next.session.answers.dob).toBeUndefined();
  });
  it('ignores a value the model gives that is not in the sentence, and parses the sentence instead', async () => {
    const none = await turn(atRegNo(), 'I do not remember the number', server({ intent: 'value', value: 'B 2019 04821', confidence: 0.95 }));
    expect(none.interp.value).toBeUndefined();
    expect(none.out.session.pending).toBeNull();
    expect(keys(none.out)).toContain('invalid.regno');
    const date = await turn(atDob(), 'she was born in August', server({ intent: 'value', value: '15 August 2019', confidence: 0.95 }));
    expect(date.out.session.pending).toBeNull();
    const half = await turn(atName(), 'his name is Aarav', server({ intent: 'value', value: 'Aarav Patel', confidence: 0.95 }));
    expect(half.out.session.pending).not.toBe('Aarav Patel');
    const other = await turn(atName(), 'Aarav Patel', server({ intent: 'value', value: 'Aarav Patel', fields: { dob: '15 August 2019' }, confidence: 0.95 }));
    expect(other.out.session.prefill).toEqual({});
    // Said in Gujarati and copied out in Latin letters: the same words, so it counts.
    const gu = await turn(atName('gu'), 'મારા દીકરાનું નામ આરવ પટેલ છે', server({ intent: 'value', value: 'Aarav Patel', confidence: 0.95 }));
    expect(gu.out.session.pending).toBe('Aarav Patel');
  });
  it('falls back to the offline rules on a failure, a timeout, a refusal or an unsure label, and says why', async () => {
    const cases = [
      ['error', 'error'],
      ['hang', 'timeout'],
      [502, 'http'],
      [{ intent: 'value', value: 'Shah', confidence: 0.4 }, 'unsure'],
      [{ intent: 'unknown', confidence: 0.99 }, 'unknown'],
      [{ intent: 'made_up', confidence: 0.99 }, 'bad_reply'],
    ] as const;
    for (const [reply, why] of cases) {
      const r = await turn(atName(), 'Aarav Patel', server(reply as never), 'typed');
      expect(r.calls).toHaveLength(1);
      // The turn log says the offline rules answered, and why.
      expect(r.via).toBe('local');
      expect(r.reason, JSON.stringify(reply)).toBe(why);
      expect(r.interp.intent, JSON.stringify(reply)).toBe(r.p.local.intent);
      expect(r.out.session.pending).toBe('Aarav Patel');
    }
  });
});

describe('after the holding line', () => {
  it('the reply does not open with another acknowledgement, and nothing else is dropped', async () => {
    const r = await turn(atName(), "my son's name is Aarav Patel", server({ intent: 'value', value: 'Aarav Patel', ack: 'got_it', confidence: 0.95 }));
    expect(keys(r.out)).toEqual(['ack.got_it', 'readback.person_name']);
    expect(keys(afterHold(r.out, true))).toEqual(['readback.person_name']);
    expect(afterHold(r.out, false)).toBe(r.out);
    const plain = step(atName(), { intent: 'value', text: 'Aarav Patel' });
    expect(afterHold(plain, true)).toBe(plain);
  });
});

describe('a question asked along with an answer (contract C6)', () => {
  it('reaches the engine with the model\'s label, re-checked for shape', async () => {
    const extra = { intent: 'why', sources: ['help.why.correct_name'], answer: 'This name goes on the new certificate.' };
    const r = await turn(atName(), 'Aarav Patel, why do you need it?', server({ intent: 'value', value: 'Aarav Patel', extra: extra as never, confidence: 0.95 }));
    expect(r.via).toBe('llm');
    expect(r.interp.extra).toEqual(extra);
    expect(readReply({ ...NONE, extra: { intent: 'value' } })!.extra).toBeUndefined();
    expect(readReply({ ...NONE, extra: { intent: 'question', faq: 'privacy', answer: 'Safe.' } })!.extra).toEqual({ intent: 'question', faq: 'privacy' });
  });
  it('is not used when the model\'s label is not', async () => {
    const r = await turn(atName(), 'Aarav Patel, why?', server({ intent: 'value', value: 'Aarav Patel', extra: { intent: 'where' } as never, confidence: 0.3 }), 'typed');
    expect(r.via).toBe('local');
    // The offline rules' own reading of the question part stands, not the model's.
    expect(r.interp.extra).toEqual({ intent: 'why' });
  });
});

describe('a change names its target field, even with no new value (contract C1)', () => {
  const review = () => run(atDob(), '15 August 2019', 'yes');
  it('keeps a field named with an empty value as the target, and in `field`', async () => {
    const r = await turn(review(), 'I want to change the date', server({ intent: 'change', value: '', fields: { dob: '' }, confidence: 0.9 }));
    expect(r.via).toBe('llm');
    expect(r.interp).toMatchObject({ intent: 'change', fields: { dob: '' }, field: 'dob' });
    expect(r.out.session).toMatchObject({ step: 'FIELDS', fieldIdx: 2, awaiting: 'value' });
  });
  it('still grounds a value that is there, and keeps a grounded one with the target', async () => {
    const made = await turn(review(), 'change the name', server({ intent: 'change', fields: { correct_name: 'Rohan Shah' }, confidence: 0.9 }));
    expect(made.interp.fields).toBeUndefined();
    const said = await turn(review(), 'change the date to 16 August 2019', server({ intent: 'change', fields: { dob: '16 August 2019' }, confidence: 0.9 }));
    expect(said.interp.fields).toEqual({ dob: '16 August 2019' });
  });
  it('drops an empty value for any other label, and an id the form does not have', async () => {
    const value = await turn(atName(), 'Aarav Patel', server({ intent: 'value', value: 'Aarav Patel', fields: { dob: '' }, confidence: 0.95 }));
    expect(value.interp.fields).toBeUndefined();
    const odd = await turn(review(), 'change the address', server({ intent: 'change', fields: { address: '' }, confidence: 0.9 }));
    expect(odd.interp.fields).toBeUndefined();
  });
  it('lets a target named in "value" win over one in "fields"', async () => {
    const r = await turn(review(), 'change the name, not the date', server({ intent: 'change', value: 'correct_name', fields: { dob: '' }, confidence: 0.9 }));
    expect(r.interp.field).toBe('correct_name');
  });
});

describe('rule questions take a model\'s yes or no only with a yes or no word in the sentence', () => {
  it('does not pass a rule on a sentence with no yes or no in it, whatever the model says', async () => {
    const at = atGate();
    expect(at.gateIdx).toBe(0);
    const r = await turn(at, 'my son was born in Surat', server({ intent: 'yes', confidence: 0.9 }));
    expect(r.calls).toHaveLength(1);
    expect(r).toMatchObject({ via: 'local', reason: 'unfit' });
    expect(r.interp.intent).not.toBe('yes');
    expect(r.out.session).toMatchObject({ step: 'GATES', gateIdx: 0, blocked: false });
    expect(keys(r.out)).toEqual(['yesno.unclear', birth.gates[0].askKey]);
    const gu = await turn(atGate('gu'), 'મારો દીકરો સુરતમાં જન્મ્યો હતો', server({ intent: 'no', confidence: 0.95 }));
    expect(gu.out.session).toMatchObject({ gateIdx: 0, blocked: false });
  });
  it('takes it when the sentence says yes or no along with more', async () => {
    const yes = await turn(atGate(), 'yes, at the city hospital here', server({ intent: 'yes', confidence: 0.9 }));
    expect(yes.out.session.gateIdx).toBe(1);
    const no = await turn(atGate('hi'), 'नहीं, सूरत में हुआ था', server({ intent: 'no', confidence: 0.9 }));
    expect(no.out.session.blocked).toBe(true);
  });
});

describe('the model picks the form; the engine routes it as before', () => {
  it('a ready form goes to its confirm question', async () => {
    const r = await turn(newSession('gu'), 'મારે આવકનો દાખલો જોઈએ છે', server({ intent: 'service', service: 'income-certificate', confidence: 0.95 }));
    expect(r.out.session).toMatchObject({ step: 'REQUEST', skillId: 'income-certificate' });
    expect(keys(r.out)).toContain('request.confirm.income');
  });
  it('a planned form gets the honest "not yet" line and nothing else', async () => {
    await withPlanned(async (id) => {
      const r = await turn(newSession('en'), 'I need the paper for that service', server({ intent: 'service', service: id, confidence: 0.9 }));
      expect(r.out.session).toMatchObject({ step: 'WELCOME', skillId: null });
      expect(keys(r.out)[0]).toBe('catalogue.planned');
    });
  });
  it('several equal forms are offered as choices, then one is picked', async () => {
    const offered = ['birth-cert-name-correction', 'birth-certificate-copy', 'birth-cert-add-name'];
    const r = await turn(newSession('en'), 'something about my daughter\'s birth paper', server({ intent: 'service', choices: offered, confidence: 0.9 }));
    expect(r.out.session).toMatchObject({ step: 'WELCOME', choices: offered });
    expect(keys(r.out)).toEqual(['catalogue.which']);
    const pick = await turn(r.out.session, 'the copy one', server({ intent: 'service', service: 'birth-certificate-copy', confidence: 0.9 }));
    expect(pick.calls[0].body.ctx.choices).toEqual(offered);
    expect(pick.out.session).toMatchObject({ step: 'REQUEST', skillId: 'birth-certificate-copy' });
  });
  it('keeps the word rules\' routing when the model\'s label means nothing at the start', async () => {
    const r = await turn(newSession('en'), 'birth certificate name correction', server({ intent: 'value', value: 'birth certificate', confidence: 0.9 }));
    expect(r.interp.intent).toBe('service');
    expect(r.out.session).toMatchObject({ step: 'REQUEST', skillId: 'birth-cert-name-correction' });
  });
  it('another form named at the confirm question is routed, and unknown ids are ignored', async () => {
    const r = await turn(atRequest(), 'actually I need a copy instead', server({ intent: 'service', service: 'birth-certificate-copy', confidence: 0.9 }));
    expect(r.out.session.skillId).toBe('birth-certificate-copy');
    const odd = step(newSession('en'), { intent: 'service', text: 'passport please', value: 'passport' });
    expect(odd.session.skillId).toBeNull();
  });
});

describe('answers to questions reword prepared texts, and the question is asked again', () => {
  it('says the model\'s answer in place of the prepared text, then the current question', async () => {
    const answer = 'The employee uses this number to find the old record.';
    const r = await turn(atRegNo(), 'why do you need this number?', server({ intent: 'why', value: 'reg_no', answer, sources: ['help.why.reg_no'], confidence: 0.95 }));
    expect(r.out.say[0]).toEqual({ key: 'answer', text: answer, fixed: false });
    expect(keys(r.out).slice(1)).toEqual(['field.reg_no.ask']);
    expect(r.out.session).toEqual(atRegNo());
  });
  it('answers a question at the start, then asks which form again', async () => {
    const answer = 'A certificate saying that a birth or death record was not found.';
    const r = await turn(newSession('en'), 'what is a non-availability certificate?', server({ intent: 'what', answer, sources: ['svc.non_availability.desc'], confidence: 0.9 }));
    expect(r.out.say).toEqual([{ key: 'answer', text: answer, fixed: false }, { key: 'faq.ask_form', text: t('en', 'faq.ask_form'), fixed: true }]);
  });
  it('uses the prepared text when the model wrote none, and "ask the employee" for a question no text answers', async () => {
    const plain = await turn(atDocs(), 'is my data safe?', server({ intent: 'question', faq: 'privacy', confidence: 0.9 }));
    expect(keys(plain.out)).toEqual(['faq.privacy', 'docs.ask']);
    const fee = await turn(atDocs(), 'how much is the fee?', server({ intent: 'question', faq: 'unknown', answer: 'It is free.', sources: ['faq.next'], confidence: 0.9 }));
    expect(keys(fee.out)).toEqual(['faq.unknown', 'docs.ask']);
    expect(readReply({ ...NONE, intent: 'question', answer: 'Bring your papers.', sources: [] })!.answer).toBe('');
  });
});

describe('a short acknowledgement before the next question (contract C3: an id, said from the language file)', () => {
  const acks = (o: Out) => keys(o).filter((k) => k.startsWith('ack'));
  it('is said before the read-back of a value the model understood, as a fixed line', async () => {
    const r = await turn(atName(), "my son's name is Aarav Patel", server({ intent: 'value', value: 'Aarav Patel', ack: 'got_it', confidence: 0.95 }));
    expect(r.out.say[0]).toEqual({ key: 'ack.got_it', text: t('en', 'ack.got_it'), fixed: true });
    expect(keys(r.out)).toEqual(['ack.got_it', 'readback.person_name']);
  });
  it('is said after papers are noted, and before a chosen form\'s question, in the session language', async () => {
    const docs = await turn(atDocs('gu'), 'જૂનો દાખલો છે પણ આધાર નથી', server({ intent: 'doc', docs: { old_certificate: true, child_aadhaar: false }, ack: 'noted', confidence: 0.9 }));
    expect(docs.out.say[0]).toMatchObject({ key: 'ack.noted', text: t('gu', 'ack.noted') });
    const form = await turn(newSession('en'), 'income certificate please', server({ intent: 'service', service: 'income-certificate', ack: 'good', confidence: 0.9 }));
    expect(keys(form.out)[0]).toBe('ack.good');
  });
  it('is never the model\'s own words: anything but a known id is dropped', async () => {
    for (const ack of ['Got it.', 'Great, you qualify!', 'one_moment', 'ack.ok', '__proto__']) {
      const r = await turn(atName(), "my son's name is Aarav Patel", server({ intent: 'value', value: 'Aarav Patel', ack, confidence: 0.95 }));
      expect(acks(r.out), ack).toEqual([]);
      expect(keys(r.out)).toEqual(['readback.person_name']);
    }
  });
  it('is dropped when nothing moved forward, the value was unsure or invalid, or the reply is an answer', async () => {
    const bad = await turn(atRegNo(), 'it is in the cupboard', server({ intent: 'value', value: 'cupboard', ack: 'got_it', confidence: 0.95 }));
    expect(acks(bad.out)).toEqual([]);
    const unsure = await turn(atName(), 'Arav Patil', server({ intent: 'value', value: 'Arav Patil', ack: 'got_it', confidence: 0.7 }));
    expect(keys(unsure.out)).toEqual(['readback.unsure.person_name']);
    const planned = await withPlanned((id) => turn(newSession('en'), 'that paper', server({ intent: 'service', service: id, ack: 'ok', confidence: 0.9 })));
    expect(acks(planned.out)).toEqual([]);
    const i: Interp = { intent: 'question', text: 'x', faq: 'privacy', ack: 'got_it' };
    expect(acks(step(atDocs(), i))).toEqual([]);
  });
});

describe('recognition confidence when the speech service gives none (Sarvam REST)', () => {
  it('uses the model\'s confidence on a spoken value: "Did you say …?" below FLAG_BELOW', async () => {
    const r = await turn(atName(), 'aa rub pa tell', server({ intent: 'value', value: 'Aarub Patel', confidence: 0.7 }));
    expect(r.interp.confidence).toBe(0.7);
    expect(keys(r.out)).toEqual(['readback.unsure.person_name']);
    expect(r.out.session.unsure).toMatchObject({ field: 'correct_name', pending: true });
  });
  it('still questions a garbled value when the model was too unsure for its label to count', async () => {
    const r = await turn(atName(), 'aa rub pa tell', server({ intent: 'unknown', confidence: 0.3 }));
    expect(r.interp.intent).toBe('value');
    expect(keys(r.out)[0]).toMatch(/^readback\.unsure/);
  });
  it('reads back plainly when the model is sure, when the recogniser gave its own confidence, or when the text was typed', async () => {
    const sure = await turn(atName(), 'Aarav Patel', server({ intent: 'value', value: 'Aarav Patel', confidence: 0.95 }));
    expect(keys(sure.out)).toEqual(['readback.person_name']);
    const stt = await turn(atName(), 'Aarav Patel', server({ intent: 'value', value: 'Aarav Patel', confidence: 0.7 }), 'voice', 0.95);
    expect(stt.interp.confidence).toBe(0.95);
    expect(keys(stt.out)).toEqual(['readback.person_name']);
    const typed = await turn(atName(), 'Aarav Patel', server({ intent: 'value', value: 'Aarav Patel', confidence: 0.7 }), 'typed');
    expect(typed.interp.confidence).toBeUndefined();
    expect(keys(typed.out)).toEqual(['readback.person_name']);
  });
  it('never applies to a question, and needs a reply to apply at all', async () => {
    const q = await turn(atName(), 'why is this needed?', server({ intent: 'why', confidence: 0.7 }));
    expect(q.interp.confidence).toBeUndefined();
    const down = await turn(atName(), 'Aarav Patel', server('error'));
    expect(down.interp.confidence).toBeUndefined();
    expect(mergeReply(atName(), prepareTurn(atName(), 'Aarav', { source: 'voice' }), null).confidence).toBeUndefined();
    expect(currentField(atName())?.id).toBe('correct_name');
  });
});
