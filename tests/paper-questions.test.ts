import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Handoffs } from '../components/Handoffs';
import { PaperTiles } from '../components/PaperTiles';
import { FieldVisual } from '../components/FieldVisual';
import PaperPanel, { openPaper } from '../components/PaperPanel';
import { getPicture } from '../lib/pictures';
import { localInterpret } from '../lib/intents';
import { getSkill, paperKind, SKILLS } from '../lib/skills';
import { t } from '../lib/i18n';
import { currentField, expectsYesNo, newSession, paperStop, pickAlt, skillOf, step, toggleDoc } from '../lib/engine';
import { altsOf, fieldSource, fieldsReading, inline, kindLabel, mustHave, mustTag, ownKind, proofOf } from '../lib/papers';
import { resumeFromGate, GATE_COUNTDOWN_KEY } from '../lib/gatestop';
import { SESSION_KEY } from '../lib/tabStorage';
import type { Lang, Out, Session, Skill, SkillDoc, SkillField } from '../lib/types';

/**
 * A question read from a paper the person brings something else in place of: asked from that paper, by its name, with its
 * picture and the spot on it. Every form, every paper a question reads from, every paper it may be replaced by, in English,
 * Hindi and Gujarati.
 */

const LANGS: Lang[] = ['en', 'hi', 'gu'];
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');

/** At the papers step of a form: confirmed, every rule question passed. */
function atDocs(id: string, lang: Lang = 'en'): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = say(s, YES[lang]).session;
  for (const g of getSkill(id)!.gates) s = say(s, g.pass ? YES[lang] : NO[lang]).session;
  expect(s.step).toBe('DOCS');
  return s;
}

/** A name of a kind of paper in the language's own script ("પાસપોર્ટ", "पासपोर्ट", "passport"), as a person would say it. */
export function aliasIn(kind: string, lang: Lang): string {
  const k = paperKind(kind)!;
  const script = lang === 'gu' ? /[઀-૿]/ : lang === 'hi' ? /[ऀ-ॿ]/ : /^[a-z' ]+$/;
  const own = k.aliases.filter((a) => script.test(a));
  return own.sort((a, b) => b.length - a.length)[0] ?? t(lang, k.labelKey);
}

/** "Yes" to every paper asked about, until the papers step is over. */
function restYes(s0: Session): Session {
  let s = s0;
  for (let n = 0; s.step === 'DOCS' && n < 12; n++) s = say(s, YES[s.lang]).session;
  return s;
}

/** The session as it would be at this question, waiting for its value. */
function atField(s: Session, id: string): Session {
  const idx = skillOf(s)!.fields.findIndex((f) => f.id === id);
  return { ...s, step: 'FIELDS', fieldIdx: idx, awaiting: 'value' };
}

const sourced = (sk: Skill): { f: SkillField; d: SkillDoc }[] =>
  sk.fields.flatMap((f) => {
    const d = sk.documents.find((x) => x.id === f.where?.doc);
    return d ? [{ f, d }] : [];
  });

/** Missing paper said, then the alternative named in the person's language: the papers step goes on. */
function bringing(id: string, lang: Lang, doc: string, kind: string): Session {
  const offer = step(atDocs(id, lang), { intent: 'doc', text: '', docs: { [doc]: false } });
  expect(keys(offer), `${id}:${doc}`).toContain('alt.ask');
  const o = say(offer.session, aliasIn(kind, lang));
  expect(o.session.alts?.[doc], `${id}:${doc}:${kind}:${lang}`).toBe(kind);
  return restYes(o.session);
}

describe('a question read from a paper brought in its place', () => {
  for (const sk of SKILLS) {
    for (const { f, d } of sourced(sk)) {
      for (const kind of altsOf(d)) {
        for (const lang of LANGS) {
          it(`[${lang}] ${sk.id}: ${f.id} from the ${kind} instead of the ${d.id}`, () => {
            const s = bringing(sk.id, lang, d.id, kind);
            expect(s.step).toBe('FIELDS');
            expect(s.docs[d.id]).toBe(true);
            const at = atField(s, f.id);
            const o = step(at, { intent: 'repeat', text: '' });
            // The person's own choice, which that paper does not show (docs/papers-sources.md): its own question, no picture.
            const choice = f.where!.alts![kind].choice;
            if (choice) {
              expect(keys(o)).toEqual([choice]);
              expect(fieldSource(sk, at, f)).toBeNull();
              expect(keys(step(at, { intent: 'where', text: '' }))).toEqual(['where.no_paper', choice]);
              return;
            }
            // Asked by the paper's name, in the person's language.
            expect(keys(o)).toEqual([f.where!.askAltKey]);
            const name = inline(lang, kindLabel(lang, kind));
            expect(texts(o)).toContain(name);
            // Its picture, and the spot on it.
            const src = fieldSource(sk, at, f)!;
            expect(src).toEqual({ doc: d.id, kind, picture: paperKind(kind)!.picture, box: f.where!.alts![kind].box });
            // "Where is it?" points at that paper, then the same question again.
            const where = step(at, { intent: 'where', text: '' });
            expect(keys(where)).toEqual(['where.on_alt', f.where!.askAltKey]);
            expect(texts(where)).toContain(name);
          });
        }
      }
    }
  }
});

describe('the same question from the paper itself', () => {
  for (const sk of SKILLS) {
    for (const { f, d } of sourced(sk)) {
      it(`${sk.id}: ${f.id} from the ${d.id}`, () => {
        const s = restYes(atDocs(sk.id, 'en'));
        expect(s.step).toBe('FIELDS');
        const at = atField(s, f.id);
        expect(keys(step(at, { intent: 'repeat', text: '' }))).toEqual([f.askKey]);
        expect(fieldSource(sk, at, f)).toEqual({ doc: d.id, picture: d.picture ?? d.id, box: f.where!.box });
      });
    }
  }
});

describe('asked in the flow of the form', () => {
  const NAME: Record<Lang, string> = { en: 'Rudra Mahendrabhai Patel', gu: 'રુદ્ર મહેન્દ્રભાઈ પટેલ', hi: 'रुद्र महेंद्रभाई पटेल' };
  for (const lang of LANGS) {
    it(`[${lang}] name correction: the child's name from the school leaving certificate, right after the number`, () => {
      let s = bringing('birth-cert-name-correction', lang, 'child_aadhaar', 'school_leaving_certificate');
      expect(currentField(s)?.id).toBe('reg_no');
      s = say(s, 'B 2019 04821').session;
      const o = say(s, YES[lang]);
      expect(currentField(o.session)?.id).toBe('correct_name');
      expect(keys(o)).toContain('field.correct_name.ask_alt');
      expect(texts(o)).toContain(inline(lang, kindLabel(lang, 'school_leaving_certificate')));
      // The value is kept and read back as usual.
      const v = say(say(o.session, NAME[lang]).session, YES[lang]).session;
      expect(v.answers.correct_name?.value).toBeTruthy();
    });

    it(`[${lang}] property transfer: the first question, from the tax receipt`, () => {
      const s = bringing('property-name-transfer', lang, 'property_tax_bill', 'tax_receipt');
      const o = step(s, { intent: 'repeat', text: '' });
      expect(keys(o)).toEqual(['field.tenement_no.ask_alt']);
    });

    it(`[${lang}] welfare: the date of birth from the voter ID, after the name`, () => {
      let s = bringing('welfare-schemes', lang, 'welfare_age_proof', 'voter_id');
      expect(currentField(s)?.id).toBe('welfare_name');
      s = say(s, NAME[lang]).session;
      const o = say(s, YES[lang]);
      expect(currentField(o.session)?.id).toBe('welfare_dob');
      expect(keys(o)).toContain('field.welfare_dob.ask_alt');
    });
  }

  it('a paper picked on its panel counts the same as one said', () => {
    const offer = step(atDocs('birth-cert-name-correction', 'en'), { intent: 'doc', text: '', docs: { child_aadhaar: false } });
    const s = restYes(pickAlt(offer.session, 'child_aadhaar', 'passport').session);
    const at = atField(s, 'correct_name');
    expect(keys(step(at, { intent: 'repeat', text: '' }))).toEqual(['field.correct_name.ask_alt']);
    expect(fieldSource(skillOf(at), at, currentField(at)!)?.picture).toBe(paperKind('passport')!.picture);
  });

  it('"I have it after all" brings back the paper\'s own question and picture', () => {
    const offer = step(atDocs('birth-cert-name-correction', 'en'), { intent: 'doc', text: '', docs: { child_aadhaar: false } });
    const noted = say(offer.session, 'passport').session;
    const back = say(noted, "actually I have the child's aadhaar").session;
    expect(back.alts?.child_aadhaar).toBeUndefined();
    const at = atField(restYes(back), 'correct_name');
    expect(keys(step(at, { intent: 'repeat', text: '' }))).toEqual(['field.correct_name.ask']);
    expect(fieldSource(skillOf(at), at, currentField(at)!)?.kind).toBeUndefined();
  });
});

describe('an optional paper the person does not have', () => {
  it('its questions are still asked, as said, with no picture to look at', () => {
    const s = restYes(step(atDocs('birth-certificate-copy', 'en'), { intent: 'doc', text: '', docs: { old_copy: false } }).session);
    expect(s.step).toBe('FIELDS');
    const sk = skillOf(s)!;
    for (const f of sk.fields.filter((x) => x.where?.doc === 'old_copy')) {
      const at = atField(s, f.id);
      expect(keys(step(at, { intent: 'repeat', text: '' }))).toEqual([f.askKey]);
      expect(fieldSource(sk, at, f)).toBeNull();
    }
  });
});

/* ---------- a paper the form cannot be done without ---------- */

const HAVE_IT: Record<Lang, string> = { en: 'I have it after all', hi: 'मेरे पास है', gu: 'મારી પાસે છે' };
const BACK: Record<Lang, string> = { en: 'go back', hi: 'पीछे जाओ', gu: 'પાછળ જાઓ' };
const musts = (sk: Skill): SkillDoc[] => sk.documents.filter((d) => mustHave(sk, d));
/** Every way a question read from this paper could be asked. */
const asksFrom = (sk: Skill, d: SkillDoc): string[] => fieldsReading(sk, d.id).flatMap((f) => [f.askKey, ...(f.where?.askAltKey ? [f.where.askAltKey] : [])]);

/**
 * The papers asked one by one ("no", then "no" to "which are missing?"): "yes" to each, "no" to this one, and "no" to what
 * may be brought in its place. Every key said on the way is kept.
 */
function walkWithout(id: string, lang: Lang, d: SkillDoc): { s: Session; said: string[] } {
  const said: string[] = [];
  const talk = (s: Session, text: string) => {
    const o = say(s, text);
    said.push(...keys(o));
    return o.session;
  };
  let s = talk(talk(atDocs(id, lang), NO[lang]), NO[lang]);
  expect(s.docMode).toBe('each');
  for (let n = 0; s.step === 'DOCS' && !s.blocked && n < 12; n++) {
    const asked = s.altAsk ? s.altAsk.doc : skillOf(s)!.documents[s.docIdx]?.id;
    s = talk(s, asked === d.id ? NO[lang] : YES[lang]);
  }
  return { s, said };
}

describe('a paper the form cannot be done without: no form, and none of its questions', () => {
  for (const sk of SKILLS) {
    for (const d of musts(sk)) {
      for (const lang of LANGS) {
        const how = altsOf(d).length ? `"no" to it and to ${altsOf(d).join(', ')}` : '"no" to it, with nothing listed in its place';
        it(`[${lang}] ${sk.id}: ${how}`, () => {
          const { s, said } = walkWithout(sk.id, lang, d);
          // Said as soon as it is known: the form stops at the papers step, at this paper.
          expect(s.step).toBe('DOCS');
          expect(s.blocked).toBe(true);
          expect(paperStop(s)?.id).toBe(d.id);
          expect(said).toContain(altsOf(d).length ? 'stop.no_form_alt' : 'stop.no_form');
          expect(said).toContain(d.needKey);
          expect(said).toContain('stop.handoff');
          // Whatever is said next, the stop stays, and no question read from the paper is ever asked.
          let at = s;
          for (const next of ['repeat', 'Rudra Patel', '12345678', NO[lang], YES[lang]]) {
            const o = say(at, next);
            said.push(...keys(o));
            at = o.session;
            expect(at.step, next).toBe('DOCS');
            expect(at.blocked, next).toBe(true);
          }
          expect(at.helper).toBe(true);
          for (const k of asksFrom(sk, d)) expect(said, k).not.toContain(k);
          expect(toggleDoc(at, d.id)).toBe(at);
        });

        it(`[${lang}] ${sk.id}: "I have it after all" at the ${d.id} stop brings its questions back`, () => {
          const { s } = walkWithout(sk.id, lang, d);
          const o = say(s, HAVE_IT[lang]);
          expect(o.session.blocked).toBe(false);
          expect(o.session.docs[d.id]).toBe(true);
          expect(keys(o)[0]).toBe('stop.found');
          const go = restYes(o.session);
          expect(go.step).toBe('FIELDS');
          for (const f of fieldsReading(sk, d.id)) {
            const at = atField(go, f.id);
            expect(keys(step(at, { intent: 'repeat', text: '' }))).toEqual([f.askKey]);
            expect(fieldSource(sk, at, f)?.picture).toBe(d.picture ?? d.id);
          }
        });
      }

      it(`${sk.id}: "go back" at the ${d.id} stop asks about that paper again`, () => {
        const { s } = walkWithout(sk.id, 'en', d);
        const o = say(s, BACK.en);
        expect(o.session.blocked).toBe(false);
        expect(o.session.docs[d.id]).toBeUndefined();
        expect(o.session.docMode).toBe('each');
        expect(sk.documents[o.session.docIdx].id).toBe(d.id);
        expect(keys(o)[0]).toBe('gate.again');
      });

      it(`${sk.id}: the card's "I have it" button at the ${d.id} stop`, () => {
        const { s } = walkWithout(sk.id, 'en', d);
        const o = step(s, { intent: 'doc', text: '', docs: { [d.id]: true } });
        expect(o.session.blocked).toBe(false);
        expect(o.session.docs[d.id]).toBe(true);
      });

      for (const kind of altsOf(d)) {
        it(`${sk.id}: the ${kind} named or tapped at the ${d.id} stop is brought in its place`, () => {
          const { s } = walkWithout(sk.id, 'en', d);
          for (const o of [say(s, `I have the ${aliasIn(kind, 'en')}`), pickAlt(s, d.id, kind)]) {
            expect(o.session.blocked).toBe(false);
            expect(o.session.alts?.[d.id]).toBe(kind);
            const go = restYes(o.session);
            expect(go.step).toBe('FIELDS');
            for (const f of fieldsReading(sk, d.id)) expect(keys(step(atField(go, f.id), { intent: 'repeat', text: '' }))).toEqual([f.where!.alts![kind].choice ?? f.where!.askAltKey]);
          }
        });
      }
    }
  }

  it('says it plainly, in each language', () => {
    for (const lang of LANGS) {
      const o = step(atDocs('birth-cert-name-correction', lang), { intent: 'doc', text: '', docs: { old_certificate: false } });
      expect(keys(o)).toEqual(['need.old_certificate_correction', 'stop.no_form', 'stop.handoff', 'gate.timer_note']);
      expect(texts(o)).toContain(inline(lang, t(lang, 'doc.old_certificate')));
      expect(texts(o)).not.toMatch(/[{}]/);
    }
  });

  it('answers "why?" and "where do I get it?" about the paper, and keeps the stop', () => {
    const s = step(atDocs('welfare-schemes'), { intent: 'doc', text: '', docs: { aadhaar: false } }).session;
    const why = say(s, 'why?');
    expect(keys(why)[0]).toBe('kb.aadhaar.why_welfare');
    expect(why.session.blocked).toBe(true);
    const where = step(s, { intent: 'where', text: 'where do I get it?' });
    expect(keys(where)[0]).toBe('doc.where.aadhaar');
    expect(say(s, 'how much is the fee?').session.blocked).toBe(true);
    expect(say(s, 'ફી કેટલી છે?').session.blocked).toBe(true);
  });

  it('several papers said missing at once: stops at the one nothing can replace', () => {
    const o = step(atDocs('birth-cert-name-correction'), { intent: 'doc', text: '', docs: { old_certificate: false, child_aadhaar: false, parent_id: false } });
    expect(paperStop(o.session)?.id).toBe('old_certificate');
    // Found after all: the child's Aadhaar, still missing, is offered before the form goes on.
    const found = say(o.session, 'I found the old certificate');
    expect(found.session.blocked).toBe(false);
    const done = restYes(found.session);
    expect(done.altAsk?.doc ?? done.step).toBe('child_aadhaar');
  });

  it('a tile tapped as missing is caught before the questions start', () => {
    const s = toggleDoc(atDocs('welfare-schemes'), 'aadhaar');
    expect(s.docs.aadhaar).toBe(false);
    const o = say(s, 'yes');
    expect(o.session.step).toBe('DOCS');
    expect(paperStop(o.session)?.id).toBe('aadhaar');
  });

  it('an optional paper is never a must', () => {
    for (const sk of SKILLS) for (const d of sk.documents.filter((x) => x.required === false)) expect(mustHave(sk, d), `${sk.id}:${d.id}`).toBe(false);
  });

  it('comes back after a reload with its countdown, like a failed rule', () => {
    const s = step(atDocs('welfare-schemes'), { intent: 'doc', text: '', docs: { aadhaar: false } }).session;
    const now = 1_000_000;
    const mem: Record<string, string> = { [SESSION_KEY]: JSON.stringify(s), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 60_000, pausedAt: null }) };
    const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => void (mem[k] = v), removeItem: (k: string) => void delete mem[k] };
    const out = resumeFromGate(store, now)!;
    expect(paperStop(out.session)?.id).toBe('aadhaar');
    expect(keys(out)).toEqual(['need.aadhaar_welfare', 'stop.no_form', 'stop.handoff']);
  });
});

describe('on screen', () => {
  const noop = () => undefined;
  it('the stop card shows the paper, why it is needed, that the form cannot go on, and the ways on', () => {
    for (const lang of LANGS) {
      const s = step(atDocs('birth-cert-name-correction', lang), { intent: 'doc', text: '', docs: { old_certificate: false } }).session;
      const html = renderToStaticMarkup(createElement(Handoffs, { s, say: [], onAct: noop, onBack: noop, onRestart: noop, onType: noop, onPickLang: noop, onSession: noop, onHave: noop }));
      expect(html).toContain('paperstop');
      for (const k of ['stop.title', 'stop.have', 'helper.call', 'ui.restart', 'need.old_certificate_correction']) expect(html, `${lang}:${k}`).toContain(t(lang, k).replace(/'/g, '&#x27;'));
      expect(html).toContain(getPicture(ownKind(paperStop(s)!)).src);
    }
  });

  it('the question\'s picture is the paper brought instead, with "instead of" its own name', () => {
    for (const lang of LANGS) {
      const s = bringing('birth-cert-name-correction', lang, 'child_aadhaar', 'school_leaving_certificate');
      const sk = skillOf(s)!;
      const f = sk.fields.find((x) => x.id === 'correct_name')!;
      const html = renderToStaticMarkup(createElement(FieldVisual, { lang, field: f, skill: sk, s }));
      expect(html).toContain(getPicture('school_leaving_certificate').src);
      expect(html).toContain(kindLabel(lang, 'school_leaving_certificate'));
      expect(html).toContain('where-instead');
      expect(html).not.toContain(getPicture('child_aadhaar').src);
    }
  });

  it('an optional paper the person lacks: no picture, "just say it"', () => {
    const s = restYes(step(atDocs('birth-certificate-copy'), { intent: 'doc', text: '', docs: { old_copy: false } }).session);
    const sk = skillOf(s)!;
    const html = renderToStaticMarkup(createElement(FieldVisual, { lang: 'en', field: sk.fields[0], skill: sk, s }));
    expect(html).toContain(t('en', 'where.no_paper'));
    expect(html).not.toContain('<img');
  });
});

describe('the papers list marks what the form cannot be done without', () => {
  const noop = () => undefined;
  const tags = (html: string) => Array.from(html.matchAll(/data-paper="([^"]+)"[\s\S]*?<\/button>/g)).map((m) => [m[1], /class="doc-must">([^<]*)</.exec(m[0])?.[1] ?? null]);
  for (const lang of LANGS) {
    it(`[${lang}] on the tiles, while the paper is not there`, () => {
      const s = atDocs('birth-cert-name-correction', lang);
      const sk = skillOf(s)!;
      const html = renderToStaticMarkup(createElement(PaperTiles, { skill: sk, s, onToggle: noop }));
      // What each proves: "Needed as proof of the birth registration: no form without it".
      expect(tags(html)).toEqual([
        ['old_certificate', mustTag(lang, sk.documents[0]).replace(/'/g, '&#x27;')],
        ['child_aadhaar', mustTag(lang, sk.documents[1]).replace(/'/g, '&#x27;')],
        ['parent_id', null],
      ]);
      // Had, or brought something in its place: no tag.
      const had = { ...s, docs: { old_certificate: true, child_aadhaar: true }, alts: { child_aadhaar: 'passport' } };
      expect(tags(renderToStaticMarkup(createElement(PaperTiles, { skill: skillOf(s)!, s: had, onToggle: noop }))).every(([, tag]) => tag === null)).toBe(true);
    });

    it(`[${lang}] on the paper's panel`, () => {
      const s = atDocs('welfare-schemes', lang);
      const sk = skillOf(s)!;
      const doc = (id: string) => sk.documents.find((d) => d.id === id)!;
      const html = renderToStaticMarkup(createElement(PaperPanel, { s, skill: sk, open: openPaper('aadhaar'), onPick: noop, onClose: noop }));
      expect(html).toContain(`class="pp-must">${mustTag(lang, doc('aadhaar'))}<`);
      expect(mustTag(lang, doc('aadhaar'))).toBe(t(lang, 'ui.doc_must', { proof: t(lang, 'prove.identity') }));
      const alt = renderToStaticMarkup(createElement(PaperPanel, { s, skill: sk, open: openPaper('welfare_passbook'), onPick: noop, onClose: noop }));
      expect(alt).toContain(`class="pp-must">${mustTag(lang, doc('welfare_passbook'))}<`);
      expect(mustTag(lang, doc('welfare_passbook'))).toBe(t(lang, 'ui.doc_must_alt', { proof: t(lang, 'prove.bank_account') }));
    });

    it(`[${lang}] asked one by one, the paper says the form cannot be filled without it`, () => {
      const s = say(say(atDocs('birth-cert-name-correction', lang), NO[lang]).session, NO[lang]);
      expect(keys(s)).toEqual(['doc.one.ask_must']);
      const old = getSkill('birth-cert-name-correction')!.documents[0];
      expect(texts(s)).toBe(t(lang, 'doc.one.ask_must', { doc: t(lang, 'doc.old_certificate'), proof: proofOf(lang, old) }));
      expect(texts(s)).toContain(t(lang, 'prove.birth_record'));
      // The child's Aadhaar has papers listed in its place: asked as usual.
      expect(keys(say(s.session, YES[lang]))).toEqual(['doc.one.ask']);
    });
  }
});
