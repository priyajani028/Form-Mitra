import { describe, expect, it } from 'vitest';
import { asksForForm } from '../lib/intents';
import { promptFor, step } from '../lib/engine';
import { READY_SKILLS, getSkill } from '../lib/skills';
import { stepCode } from '../lib/turn';
import type { Lang, Session } from '../lib/types';
import { at, decided, keys, NO_WORD, offline, withModel, YES_WORD } from './understanding-helpers';

/**
 * QA-03: another form asked for part-way through one ("actually I want a death certificate copy", "असल में मुझे मृत्यु
 * प्रमाणपत्र की कॉपी चाहिए") was taken as an answer: read back as the name DEATH-CERTIFICATE-COPY, as the papers had, or as
 * an invalid date. Now it is never an answer: Mitra offers to switch, warning that the answers will not carry over. Yes starts
 * the other form; no goes back to the same question with nothing changed. Offline and whatever a model labels it.
 */

const DEATH = 'death-certificate-copy';
const ASKED: [Lang, string][] = [
  ['en', 'actually I want a death certificate copy'],
  ['en', 'I want a death certificate copy for my mother'],
  ['hi', 'असल में मुझे मृत्यु प्रमाणपत्र की कॉपी चाहिए'],
  ['hi', 'asal mein mujhe death certificate ki copy chahiye'],
  ['gu', 'ખરેખર મારે મરણ દાખલાની નકલ જોઈએ છે'],
  ['gu', 'kharekhar mare death certificate ni nakal joie che'],
];

const income = getSkill('income-certificate')!;
const POINTS = [
  'gate',
  'docs',
  'docs-alt:address_proof',
  ...income.fields.map((f) => `field:${f.id}`),
  ...income.fields.map((f) => `readback:${f.id}`),
  'review',
];

/** The question that was waiting, as it is asked again after an answer (only the last line at the review). */
const waiting = (s: Session): string[] => (s.step === 'REVIEW' ? promptFor(s).slice(-1) : promptFor(s)).map((x) => x.key);

describe('QA-03: another form asked for part-way through one', () => {
  it('asksForForm: words that ask for something, not a question, not only what it is for', () => {
    for (const [, text] of ASKED) expect(asksForForm(text), text).toBe(true);
    for (const text of ['I need it for the pension', 'मुझे पेंशन के लिए चाहिए', 'પેન્શન માટે જોઈએ છે', 'can I get a death certificate copy?', 'death certificate copy', 'Rudra Patel']) {
      expect(asksForForm(text), text).toBe(false);
    }
  });

  for (const point of POINTS) {
    it(`income certificate, ${point}: offered as a switch, never an answer, offline or with a model's label`, () => {
      for (const [lang, text] of ASKED) {
        const s = at('income-certificate', lang, point);
        const labels = [
          ['offline', offline(s, text)],
          ['model service', withModel(s, text, { intent: 'service', service: DEATH })],
          ['model value', withModel(s, text, { intent: 'value', value: 'DEATH-CERTIFICATE-COPY' })],
          ['model yes', withModel(s, text, { intent: 'yes' })],
          ['model doc', withModel(s, text, { intent: 'doc', docs: { aadhaar: true } })],
        ] as const;
        for (const [how, o] of labels) {
          const where = `${lang} "${text}" ${how}`;
          expect(keys(o), where).toEqual(['switch.offer']);
          expect(o.say[0].text, where).toContain('“');
          expect(decided(o.session), where).toEqual(decided(s));
          expect(o.session.switchTo, where).toEqual([DEATH]);
          expect(stepCode(o.session), where).toBe('switch');
        }
      }
    });
  }

  it('yes starts the other form at its first question, with nothing carried over but the language and the helper', () => {
    for (const [lang, text] of ASKED) {
      for (const point of ['field:applicant_name', 'readback:annual_income', 'docs', 'review']) {
        const s = { ...at('income-certificate', lang, point), helper: true };
        const offer = offline(s, text).session;
        const o = offline(offer, YES_WORD[lang]);
        const death = getSkill(DEATH)!;
        expect(o.session.skillId, `${lang} ${point}`).toBe(DEATH);
        expect(o.session.step).toBe(death.gates.length ? 'GATES' : 'DOCS');
        expect(o.session.answers).toEqual({});
        expect(o.session.docs).toEqual({});
        expect(o.session.switchTo ?? null).toBeNull();
        expect(o.session.helper).toBe(true);
        expect(o.session.lang).toBe(lang);
        expect(keys(o)).toEqual(['switch.started', ...promptFor(o.session).map((x) => x.key)]);
      }
    }
  });

  it('no goes back to the same question, with nothing changed', () => {
    for (const [lang, text] of ASKED) {
      for (const point of POINTS) {
        const s = at('income-certificate', lang, point);
        const offer = offline(s, text).session;
        for (const said of [NO_WORD[lang], { en: 'no, stay on this form', hi: 'नहीं, यही भरो', gu: 'ના, આ જ ભરો' }[lang]]) {
          const o = offline(offer, said);
          expect(decided(o.session), `${lang} ${point} "${said}"`).toEqual(decided(s));
          expect(o.session.switchTo ?? null).toBeNull();
          expect(keys(o)[0], `${lang} ${point} "${said}"`).toBe('switch.stay');
          if (!point.startsWith('docs-alt')) expect(keys(o).slice(1), `${lang} ${point}`).toEqual(waiting(s));
        }
      }
    }
  });

  it('anything else while the offer waits asks it again; a question is answered first; nothing changes', () => {
    const s = at('income-certificate', 'en', 'field:applicant_name');
    const offer = offline(s, 'actually I want a death certificate copy').session;
    const unclear = offline(offer, 'Rudra Patel');
    expect(keys(unclear)).toEqual(['yesno.unclear', 'switch.offer']);
    expect(decided(unclear.session)).toEqual(decided(s));
    expect(unclear.session.switchTo).toEqual([DEATH]);
    const asked = offline(offer, 'is my data safe?');
    expect(keys(asked).at(-1)).toBe('switch.offer');
    expect(asked.session.switchTo).toEqual([DEATH]);
    expect(keys(step(offer, { intent: 'repeat', text: 'say that again' }))).toEqual(['switch.offer']);
    const dontKnow = offline(offer, 'पता नहीं');
    expect(keys(dontKnow)).toEqual(['yesno.dont_know', 'switch.offer']);
    // The language changes, the offer is said again in it.
    const hindi = step(offer, { intent: 'lang', text: '', lang: 'hi' });
    expect(keys(hindi)).toEqual(['lang.switched', 'switch.offer']);
    expect(hindi.say[1].text).toContain('मृत्यु');
    // "Send it" at the review while the offer waits sends nothing.
    const r = offline(at('income-certificate', 'en', 'review'), 'actually I want a death certificate copy').session;
    const sent = step(r, { intent: 'print', text: 'send it' });
    expect(sent.session.step).toBe('REVIEW');
    expect(keys(sent)).toEqual(['yesno.unclear', 'switch.offer']);
  });

  it('at every field and the papers of every form, the request is never kept as a value', () => {
    for (const sk of READY_SKILLS) {
      for (const point of [...sk.fields.map((f) => `field:${f.id}`), 'docs']) {
        for (const [lang, text] of ASKED) {
          const s = at(sk.id, lang, point);
          const o = offline(s, text);
          const m = withModel(s, text, { intent: 'value', value: 'DEATH-CERTIFICATE-COPY' });
          for (const [how, x] of [['offline', o], ['model value', m]] as const) {
            const where = `${sk.id} ${point} ${lang} "${text}" ${how}`;
            expect(x.session.pending ?? '', where).not.toMatch(/death|मृत्यु|મરણ|certificate/i);
            if (sk.id === DEATH) {
              // Already filling it: said so, then the same question again. At its papers, "a death certificate copy" is its paper.
              if (point !== 'docs') expect(keys(x)[0], where).toBe('switch.same');
            } else {
              expect(keys(x), where).toEqual(['switch.offer']);
              expect(decided(x.session), where).toEqual(decided(s));
            }
          }
        }
      }
    }
  });

  it('a request that fits several forms offers to go back to the choice of form', () => {
    const s = at('income-certificate', 'gu', 'field:applicant_name');
    const o = offline(s, 'મારે જન્મનો દાખલો જોઈએ છે');
    expect(keys(o)).toEqual(['switch.offer_other']);
    expect(o.session.switchTo!.length).toBeGreaterThan(1);
    const yes = offline(o.session, 'હા');
    expect(yes.session.step).toBe('WELCOME');
    expect(yes.session.skillId).toBeNull();
    expect(yes.session.choices).toEqual(o.session.switchTo);
    expect(keys(yes)).toEqual(['catalogue.which']);
  });

  it('a form handled at another office says so when it starts', () => {
    const s = at('income-certificate', 'en', 'field:applicant_name');
    const o = withModel(s, 'actually I want to register my marriage', { intent: 'service', service: 'marriage-registration' });
    expect(o.session.switchTo).toEqual(['marriage-registration']);
    const yes = offline(o.session, 'yes');
    expect(yes.session.skillId).toBe('marriage-registration');
    expect(keys(yes).slice(0, 2)).toEqual(['switch.started', 'catalogue.office_note']);
  });

  it('at a failed rule check, another form can be asked for too', () => {
    const sk = getSkill('income-certificate')!;
    let s = at('income-certificate', 'hi', 'gate');
    const g = sk.gates[0];
    s = step(s, { intent: g.pass ? 'no' : 'yes', text: '' }).session;
    expect(s.blocked).toBe(true);
    const o = offline(s, 'असल में मुझे मृत्यु प्रमाणपत्र की कॉपी चाहिए');
    expect(keys(o)).toEqual(['switch.offer']);
    expect(o.session.helper ?? false).toBe(false);
    const yes = offline(o.session, 'हाँ');
    expect(yes.session.skillId).toBe(DEATH);
    expect(yes.session.blocked).toBe(false);
    expect(yes.session.helper ?? false).toBe(false);
    const no = offline(o.session, 'नहीं');
    expect(no.session.blocked).toBe(true);
    expect(keys(no)[0]).toBe('switch.stay');
  });

  it('stopped at a paper the form cannot be done without, another form can be asked for too', () => {
    let s = at('income-certificate', 'en', 'docs');
    s = step(s, { intent: 'doc', text: '', docs: { aadhaar: false } }).session;
    if (s.altAsk) s = step(s, { intent: 'no', text: 'no' }).session;
    expect(s.blocked).toBe(true);
    const o = offline(s, 'actually I want a death certificate copy');
    expect(keys(o)).toEqual(['switch.offer']);
    expect(decided(o.session)).toEqual(decided(s));
    const no = offline(o.session, 'no');
    expect(keys(no)[0]).toBe('switch.stay');
    expect(decided(no.session)).toEqual(decided(s));
    const yes = offline(o.session, 'yes');
    expect(yes.session.skillId).toBe(DEATH);
    expect(yes.session.blocked).toBe(false);
  });

  it('what a value or a paper is for, a paper named at the papers, and a plain value are not requests for a form', () => {
    const cases: [string, Lang, string, string][] = [
      ['income-certificate', 'hi', 'field:purpose', 'मुझे पेंशन के लिए चाहिए'],
      ['income-certificate', 'en', 'field:purpose', 'I need it for the pension'],
      ['income-certificate', 'gu', 'field:purpose', 'પેન્શન માટે જોઈએ છે'],
      ['income-certificate', 'hi', 'gate', 'मुझे पेंशन के लिए चाहिए'],
      ['marriage-registration', 'en', 'docs', 'I want to bring the birth certificate'],
      ['income-certificate', 'en', 'docs', 'I need the property tax bill'],
    ];
    for (const [form, lang, point, text] of cases) {
      const s = at(form, lang, point);
      for (const [how, o] of [['offline', offline(s, text)], ['model service', withModel(s, text, { intent: 'service', service: 'welfare-schemes' })]] as const) {
        expect(o.session.switchTo ?? null, `${form} ${point} "${text}" ${how}`).toBeNull();
        expect(keys(o), `${form} ${point} "${text}" ${how}`).not.toContain('switch.offer');
      }
    }
    // A model that calls a name a request for a form is not followed: there are no words asking for one.
    const s = at('income-certificate', 'en', 'field:applicant_name');
    const o = withModel(s, 'Rudra Patel', { intent: 'service', service: DEATH });
    expect(o.session.pending).toBe('Rudra Patel');
  });
});
