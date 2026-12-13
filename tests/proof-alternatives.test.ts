import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Handoffs } from '../components/Handoffs';
import { localInterpret } from '../lib/intents';
import { getSkill, paperKind, SKILLS } from '../lib/skills';
import { t } from '../lib/i18n';
import { expectsYesNo, newSession, paperStop, skillOf, step } from '../lib/engine';
import { altsOf, fieldSource, fieldsReading, inline, kindLabel, mustHave } from '../lib/papers';
import type { Lang, Out, Session, SkillDoc } from '../lib/types';

/**
 * A paper the form reads values from is missing: Mitra asks for a paper that proves the same thing (docs/papers-sources.md),
 * and only when nothing does, or every one is refused, the form ends, saying which proof is needed. Every form and paper of
 * the agreed list, in English, Hindi and Gujarati.
 */

const LANGS: Lang[] = ['en', 'hi', 'gu'];
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
const HAVE_IT: Record<Lang, string> = { en: 'I have it after all', hi: 'मेरे पास है', gu: 'મારી પાસે છે' };
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');

/**
 * Each form's paper that values are read from, the papers that prove the same in its place, and the proof named when
 * nothing does.
 */
const CASES: { form: string; doc: string; alts: string[]; prove: string }[] = [
  { form: 'birth-cert-add-name', doc: 'old_certificate', alts: [], prove: 'prove.birth_record' },
  { form: 'birth-cert-name-correction', doc: 'old_certificate', alts: [], prove: 'prove.birth_record' },
  { form: 'income-certificate', doc: 'aadhaar', alts: ['voter_id', 'pan_card', 'passport', 'driving_licence'], prove: 'prove.identity' },
  { form: 'marriage-registration', doc: 'marriage_invitation', alts: ['marriage_affidavit'], prove: 'prove.marriage' },
  { form: 'non-availability-certificate', doc: 'nac_proof', alts: [], prove: 'prove.birth_or_death' },
  { form: 'property-tax-payment', doc: 'property_tax_bill', alts: ['tax_receipt'], prove: 'prove.tax_record' },
  { form: 'shop-establishment-registration', doc: 'aadhaar', alts: ['voter_id', 'driving_licence', 'passport'], prove: 'prove.owner_identity' },
  { form: 'water-drainage-connection', doc: 'water_plumber_form', alts: [], prove: 'prove.plumber' },
  { form: 'welfare-schemes', doc: 'aadhaar', alts: [], prove: 'prove.identity' },
  { form: 'welfare-schemes', doc: 'welfare_age_proof', alts: ['school_leaving_certificate', 'voter_id'], prove: 'prove.dob' },
];

function atDocs(id: string, lang: Lang): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = say(s, YES[lang]).session;
  for (const g of getSkill(id)!.gates) s = say(s, g.pass ? YES[lang] : NO[lang]).session;
  expect(s.step).toBe('DOCS');
  return s;
}

function restYes(s0: Session): Session {
  let s = s0;
  for (let n = 0; s.step === 'DOCS' && n < 12; n++) s = say(s, YES[s.lang]).session;
  return s;
}

const atField = (s: Session, id: string): Session => ({ ...s, step: 'FIELDS', fieldIdx: skillOf(s)!.fields.findIndex((f) => f.id === id), awaiting: 'value' });

/** A kind's longest name in the person's own script, as they would say it. */
function aliasIn(kind: string, lang: Lang): string {
  const k = paperKind(kind)!;
  const script = lang === 'gu' ? /[઀-૿]/ : lang === 'hi' ? /[ऀ-ॿ]/ : /^[a-z' ]+$/;
  return k.aliases.filter((a) => script.test(a)).sort((a, b) => b.length - a.length)[0] ?? t(lang, k.labelKey);
}

/** "No" to the paper, then "no" to whatever is offered in its place. Every key said on the way is kept. */
function without(form: string, lang: Lang, doc: string): { s: Session; said: Out[] } {
  const said: Out[] = [];
  let o = step(atDocs(form, lang), { intent: 'doc', text: '', docs: { [doc]: false } });
  said.push(o);
  for (let n = 0; o.session.altAsk && n < 4; n++) {
    o = say(o.session, NO[lang]);
    said.push(o);
  }
  return { s: o.session, said };
}

const docOf = (form: string, id: string): SkillDoc => getSkill(form)!.documents.find((d) => d.id === id)!;

describe('the papers values are read from: what proves the same in their place', () => {
  it('lists exactly the agreed alternatives', () => {
    for (const c of CASES) {
      const d = docOf(c.form, c.doc);
      expect(mustHave(getSkill(c.form)!, d), `${c.form}:${c.doc}`).toBe(true);
      expect(altsOf(d), `${c.form}:${c.doc}`).toEqual(c.alts);
      expect(d.proveKey, `${c.form}:${c.doc}`).toBe(c.prove);
    }
  });

  it('every paper a form cannot be done without says what it proves, in every language', () => {
    for (const sk of SKILLS) {
      for (const d of sk.documents.filter((x) => mustHave(sk, x))) {
        expect(d.proveKey, `${sk.id}:${d.id}`).toMatch(/^prove\./);
        for (const lang of LANGS) expect(t(lang, d.proveKey!), `${lang}:${d.proveKey}`).not.toBe(d.proveKey);
      }
    }
  });

  for (const c of CASES) {
    for (const kind of c.alts) {
      for (const lang of LANGS) {
        it(`[${lang}] ${c.form}: the ${kind} instead of the ${c.doc}: its picture, its spot and its wording`, () => {
          const offer = step(atDocs(c.form, lang), { intent: 'doc', text: '', docs: { [c.doc]: false } });
          expect(keys(offer)).toContain('alt.ask');
          expect(offer.session.blocked).toBe(false);
          const s = restYes(say(offer.session, aliasIn(kind, lang)).session);
          expect(s.alts?.[c.doc]).toBe(kind);
          expect(s.step).toBe('FIELDS');
          const sk = skillOf(s)!;
          for (const f of fieldsReading(sk, c.doc)) {
            const at = atField(s, f.id);
            const asked = step(at, { intent: 'repeat', text: '' });
            const alt = f.where!.alts![kind];
            if (alt.choice) {
              // Asked as the person's own choice, with no picture (docs/papers-sources.md lists each one).
              expect(`${c.form}:${f.id}:${kind}`).toBe('property-tax-payment:taxpay_period:tax_receipt');
              expect(keys(asked)).toEqual([alt.choice]);
              expect(fieldSource(sk, at, f)).toBeNull();
              continue;
            }
            expect(keys(asked)).toEqual([f.where!.askAltKey]);
            expect(texts(asked)).toContain(inline(lang, kindLabel(lang, kind)));
            expect(fieldSource(sk, at, f)).toEqual({ doc: c.doc, kind, picture: paperKind(kind)!.picture, box: alt.box });
          }
        });
      }
    }

    for (const lang of LANGS) {
      const how = c.alts.length ? `every alternative refused (${c.alts.join(', ')})` : 'nothing listed in its place';
      it(`[${lang}] ${c.form}: no ${c.doc}, ${how}: the form ends, saying the proof that is needed`, () => {
        const { s, said } = without(c.form, lang, c.doc);
        const d = docOf(c.form, c.doc);
        expect(s.blocked).toBe(true);
        expect(paperStop(s)?.id).toBe(c.doc);
        const all = said.flatMap(keys);
        const stop = said.find((o) => keys(o).some((k) => k.startsWith('stop.no_form')))!;
        expect(stop, all.join(',')).toBeDefined();
        const line = stop.say.find((x) => x.key.startsWith('stop.no_form'))!;
        expect(line.key).toBe(c.alts.length ? 'stop.no_form_alt' : 'stop.no_form');
        expect(line.text).toBe(t(lang, line.key, { proof: t(lang, c.prove), doc: inline(lang, t(lang, d.labelKey)) }));
        expect(line.text).toContain(t(lang, c.prove));
        expect(line.text).not.toMatch(/[{}]/);
        // Whatever is said next, no question read from that paper is asked.
        let at = s;
        for (const next of ['repeat', 'Rudra Patel', '15/02/2026', NO[lang], YES[lang]]) {
          const o = say(at, next);
          all.push(...keys(o));
          at = o.session;
          expect(at.blocked, next).toBe(true);
          expect(at.step, next).toBe('DOCS');
        }
        for (const f of fieldsReading(skillOf(s)!, c.doc)) {
          for (const k of [f.askKey, f.where?.askAltKey, ...Object.values(f.where?.alts ?? {}).map((a) => a.choice)].filter(Boolean)) expect(all, k).not.toContain(k);
        }
        // The card on screen says the same.
        const html = renderToStaticMarkup(createElement(Handoffs, { s, say: [], onAct: () => undefined, onBack: () => undefined, onRestart: () => undefined, onType: () => undefined, onPickLang: () => undefined, onSession: () => undefined, onHave: () => undefined }));
        expect(html).toContain(t(lang, 'stop.title'));
        expect(html).toContain(t(lang, c.prove).replace(/'/g, '&#x27;'));
      });

      it(`[${lang}] ${c.form}: a change of mind at the ${c.doc} stop`, () => {
        const { s } = without(c.form, lang, c.doc);
        // "I have it after all": the paper's own questions and picture come back.
        const back = say(s, HAVE_IT[lang]);
        expect(back.session.blocked).toBe(false);
        expect(back.session.docs[c.doc]).toBe(true);
        const go = restYes(back.session);
        expect(go.step).toBe('FIELDS');
        for (const f of fieldsReading(skillOf(go)!, c.doc)) expect(keys(step(atField(go, f.id), { intent: 'repeat', text: '' }))).toEqual([f.askKey]);
        // A paper listed in its place, named at the stop: it is brought instead, and the form goes on.
        for (const kind of c.alts) {
          const o = say(s, aliasIn(kind, lang));
          expect(o.session.blocked, kind).toBe(false);
          expect(o.session.alts?.[c.doc], kind).toBe(kind);
        }
      });
    }
  }
});
