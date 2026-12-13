import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import { PaperTiles } from '../components/PaperTiles';
import PaperPanel, { openPaper } from '../components/PaperPanel';
import { SKILLS, getSkill, paperKind } from '../lib/skills';
import { checklist, expectsYesNo, newSession, pickAlt, skillOf, step, toggleDoc } from '../lib/engine';
import { kbKey } from '../lib/kb';
import { altsOf, mustHave } from '../lib/papers';
import { getPicture } from '../lib/pictures';
import { localInterpret } from '../lib/intents';
import type { Interp, Lang, Out, Session, SkillDoc } from '../lib/types';

/**
 * Before what can be brought in a paper's place (or that nothing is listed), Mitra says why the form asks for the paper, in
 * one sentence that names the requirement it meets (`needKey` on each paper in skills/*.json). The papers grid then shows
 * what the person will bring.
 */

const DICT = { en, gu, hi } as unknown as Record<Lang, Record<string, string>>;
const LANGS: Lang[] = ['en', 'gu', 'hi'];
const text = (lang: Lang, key: string) => DICT[lang][key] ?? '';
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const YES: Interp = { intent: 'yes', text: 'yes' };
const NO: Interp = { intent: 'no', text: 'no' };
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, line: string): Out => step(s, localInterpret(line, ctxOf(s)));
const missing = (s: Session, id: string): Out => step(s, { intent: 'doc', text: '', docs: { [id]: false }, confidence: 0.9 });

function atDocs(id: string, lang: Lang = 'en'): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = step(s, YES).session;
  for (const g of getSkill(id)!.gates) s = step(s, g.pass ? YES : NO).session;
  expect(s.step).toBe('DOCS');
  return s;
}

const PAPERS: [string, SkillDoc][] = SKILLS.flatMap((sk) => sk.documents.map((d): [string, SkillDoc] => [sk.id, d]));

describe('every paper has its reason (needKey)', () => {
  it('covers every paper of all 12 forms', () => {
    expect(SKILLS).toHaveLength(12);
    expect(PAPERS.length).toBeGreaterThanOrEqual(33);
  });

  it('is one sentence in all three languages, plain, and its own', () => {
    for (const [form, d] of PAPERS) {
      const at = `${form}:${d.id}`;
      expect(d.needKey, at).toMatch(/^need\.[a-z_]+$/);
      for (const lang of LANGS) {
        const s = text(lang, d.needKey);
        expect(s, `${at}:${lang}`).not.toBe('');
        expect(s, `${at}:${lang}`).not.toMatch(/[{}]|₹|https?:|www\.|[0-9०-९૦-૯]/);
        expect(s, `${at}:${lang}`).toMatch(/[.।]$/);
        // One sentence, said aloud: no second full stop inside.
        expect(s.slice(0, -1), `${at}:${lang}`).not.toMatch(/[.।]\s/);
        // Not the "why" answer or the "what else" answer said again in other words' place.
        expect(s, `${at}:${lang}`).not.toBe(text(lang, kbKey(d, 'why')));
        expect(s, `${at}:${lang}`).not.toBe(text(lang, kbKey(d, 'alt')));
      }
      // A needed paper names what it is asked for (as proof of …, or because …); an optional one says it is not required.
      expect(text('en', d.needKey), at).toMatch(d.required ? /is asked for (as proof|because)/ : /is not required/);
    }
  });

  it('is unique within a form, and every need.* text belongs to some paper', () => {
    for (const sk of SKILLS) {
      const ks = sk.documents.map((d) => d.needKey);
      expect(new Set(ks).size, sk.id).toBe(ks.length);
    }
    const used = new Set(PAPERS.map(([, d]) => d.needKey));
    for (const k of Object.keys(en).filter((x) => x.startsWith('need.'))) expect(used.has(k), `unused ${k}`).toBe(true);
  });
});

describe('a paper said to be missing: the reason first', () => {
  it('for every paper of every form, in all three languages', () => {
    for (const [form, d] of PAPERS) {
      for (const lang of LANGS) {
        const o = missing(atDocs(form, lang), d.id);
        const at = `${form}:${d.id}:${lang}`;
        expect(texts(o), at).not.toMatch(/[{}]/);
        if (!d.required) {
          // Optional: "that's fine, it is not required", with nothing to offer and no reason.
          expect(keys(o), at).toContain('docs.optional');
          expect(keys(o), at).not.toContain(d.needKey);
          continue;
        }
        // Nothing listed in its place: on the checklist, or, when a question reads from it, the form stops there.
        const next = altsOf(d).length ? ['alt.offer', 'alt.ask'] : mustHave(getSkill(form)!, d) ? ['stop.no_form'] : ['alt.none_list'];
        expect(keys(o).slice(0, next.length + 1), at).toEqual([d.needKey, ...next]);
      }
    }
  });

  it('reads as one short reason, then what shows the same', () => {
    const o = say(atDocs('income-certificate'), "I don't have the electricity bill");
    expect(texts(o)).toBe(
      'The electricity bill is asked for as proof of your address. In its place, the counter may take a paper that shows the same: ration card, water bill or bank passbook. Do you have one of these?',
    );
    expect(say(atDocs('income-certificate', 'hi'), 'बिजली का बिल नहीं है').say[0].text).toBe('बिजली का बिल आपके पते के प्रमाण के रूप में माँगा जाता है।');
    expect(say(atDocs('income-certificate', 'gu'), 'લાઇટ બિલ નથી').say[0].text).toBe('લાઇટ બિલ તમારા સરનામાના પુરાવા તરીકે માગવામાં આવે છે.');
  });

  it('with nothing listed, says why, that nothing else is listed, and the checklist; "Noted" once the checklist was said', () => {
    const s = atDocs('non-availability-certificate');
    const o = missing(s, 'nac_affidavit');
    expect(texts(o)).toBe(
      'The affidavit is asked for because, with no record found, the details must be given as a sworn statement. Nothing else is listed in its place, so it goes on your checklist. And do you have the other papers?',
    );
    expect(o.session.docs).toEqual({ nac_affidavit: false });
    // The checklist already said ("goes on your checklist" for the Aadhaar), the second one is only noted.
    const first = step(missing(s, 'aadhaar').session, NO);
    expect(keys(first)[0]).toBe('alt.missing');
    const second = missing(first.session, 'nac_affidavit');
    expect(keys(second).slice(0, 3)).toEqual(['need.nac_affidavit', 'alt.none', 'docs.noted']);
  });

  it('with nothing listed for a paper a question reads from, says why and that the form cannot be filled without it', () => {
    const o = missing(atDocs('birth-cert-name-correction'), 'old_certificate');
    expect(texts(o)).toBe(
      'The old certificate is asked for because it shows the birth record to be corrected. This form needs proof of the birth registration: old certificate. Without it the form cannot be filled. I can call the desk helper for you. If you do have it, say: I have it. In two minutes, this screen goes back to the start by itself.',
    );
    expect(o.session.docs).toEqual({ old_certificate: false });
    expect(o.session.blocked).toBe(true);
  });

  it('the long answer to "what else can I bring?" starts with the reason too', () => {
    for (const [form, d] of PAPERS.filter(([, x]) => x.required)) {
      const o = step(atDocs(form), { intent: 'question', alt: 'any', doc: d.id, faq: 'unknown', text: '' });
      expect(keys(o).slice(0, 2), `${form}:${d.id}`).toEqual([d.needKey, kbKey(d, 'alt')]);
    }
  });

  it('away from the papers step, "I have a voter ID instead" not on the list says why, then what is', () => {
    const s = step(atDocs('income-certificate'), YES).session;
    const o = say(s, 'I have a voter ID instead of the light bill');
    expect(keys(o).slice(0, 3)).toEqual(['alt.not_listed', 'need.address_proof', 'alt.offer']);
    const none = say(step(atDocs('shop-establishment-registration'), YES).session, 'I have a voter ID instead of the PAN card');
    expect(keys(none).slice(0, 4)).toEqual(['alt.not_listed', 'need.shop_pan', 'alt.none', 'doc.where.shop_pan']);
  });
});

describe('the reason is not said twice in a row', () => {
  const offer = () => say(atDocs('income-certificate'), "I don't have the electricity bill");

  it('"what else can I bring?" straight after the offer: the list in full, without the reason again', () => {
    const o = say(offer().session, 'what else can I bring?');
    expect(keys(o)).toEqual(['kb.address_proof.alt', 'alt.ask']);
  });

  it('"why is it needed?" straight after the offer: the fuller reason, then the offer\'s question', () => {
    const o = say(offer().session, 'why is it needed?');
    expect(keys(o)).toEqual(['doc.why.address_proof', 'alt.ask']);
    expect(texts(o)).not.toContain(text('en', 'need.address_proof'));
  });

  it('"no, why do you need it?" in one breath: the reason is said once', () => {
    const s = atDocs('income-certificate');
    const o = step(s, { intent: 'doc', text: '', docs: { address_proof: false }, extra: { intent: 'why' }, confidence: 0.9 });
    expect(keys(o)).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
  });

  it('a side question in between changes nothing, and the reason still is not repeated', () => {
    const o = offer();
    const side = say(o.session, 'is my data safe?');
    expect(side.session).toEqual(o.session);
    expect(keys(say(side.session, 'what else can I bring?'))).toEqual(['kb.address_proof.alt', 'alt.ask']);
  });

  it('"repeat", "slowly" and another language say the whole offer again, reason first', () => {
    const o = offer();
    expect(keys(say(o.session, 'repeat'))).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
    expect(keys(step(o.session, { intent: 'slow', text: '' }))).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
    expect(keys(step(o.session, { intent: 'lang', lang: 'gu', text: '' }))).toEqual(['lang.switched', 'need.address_proof', 'alt.offer', 'alt.ask']);
  });

  it('an unclear answer to the offer asks again without the reason', () => {
    const o = step(offer().session, { intent: 'unknown', text: 'hmm' });
    expect(keys(o)).toEqual(['yesno.unclear', 'alt.offer', 'alt.ask']);
  });

  it('a tile tap after the offer changes the screen: the next offer gives the reason again', () => {
    const o = offer();
    expect(o.session.reasonSaid).toBe('address_proof');
    // One tap (the bill is there after all), then "I don't have it": a new offer, reason first.
    const once = toggleDoc(o.session, 'address_proof');
    expect(once.reasonSaid).toBeUndefined();
    expect(keys(say(once, "I don't have the electricity bill"))).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
    // Two taps (there, then not there): asking what else can be brought gives the reason again too.
    const twice = toggleDoc(once, 'address_proof');
    expect(twice.docs.address_proof).toBe(false);
    expect(keys(say(twice, 'what else can I bring?'))).toEqual(['need.address_proof', 'kb.address_proof.alt', 'alt.ask']);
  });

  it('once the conversation moves on, asking again later gives the reason again', () => {
    const declined = step(offer().session, NO);
    expect(declined.session.reasonSaid).toBeUndefined();
    const fields = step(declined.session, YES).session;
    expect(fields.step).toBe('FIELDS');
    const o = step(fields, { intent: 'question', alt: 'any', doc: 'address_proof', faq: 'unknown', text: '' });
    expect(keys(o)[0]).toBe('need.address_proof');
  });
});

describe('the papers grid shows what will be brought', () => {
  const grid = (s: Session) => renderToStaticMarkup(createElement(PaperTiles, { skill: skillOf(s)!, s, onToggle: () => {}, onInfo: () => {} }));
  const slot = (html: string, id: string) => html.split('class="docslot"').find((x) => x.includes(`data-paper="${id}"`)) ?? '';

  it('a paper covered by a ration card shows the ration card, "instead of address proof" and the tick, in each language', () => {
    for (const [lang, name, note] of [
      ['en', 'Ration card', 'instead of address proof'],
      ['gu', 'રેશન કાર્ડ', 'બદલામાં: રહેઠાણનો પુરાવો'],
      ['hi', 'राशन कार्ड', 'बदले में: पते का प्रमाण'],
    ] as [Lang, string, string][]) {
      const before = slot(grid(atDocs('income-certificate', lang)), 'address_proof');
      expect(before, lang).toContain(getPicture('electricity_bill').src);
      expect(before, lang).not.toContain('doc-instead');
      const s = pickAlt(atDocs('income-certificate', lang), 'address_proof', 'ration_card').session;
      const html = slot(grid(s), 'address_proof');
      expect(html, lang).toContain(getPicture(paperKind('ration_card')!.picture).src);
      expect(html, lang).not.toContain(getPicture('electricity_bill').src);
      expect(html, lang).toContain(`<span>${name}</span>`);
      expect(html, lang).toContain(note);
      expect(html, lang).toContain('badge ok');
      expect(html, lang).toContain('aria-pressed="true"');
      // The "?" still opens the form's own paper.
      expect(html, lang).toContain('data-paper-info="address_proof"');
    }
  });

  it('said by voice ("yes, the ration card") shows the same, and the review checklist agrees', () => {
    const o = say(say(atDocs('income-certificate'), "I don't have the electricity bill").session, 'yes, the ration card');
    expect(o.session.alts).toEqual({ address_proof: 'ration_card' });
    expect(slot(grid(o.session), 'address_proof')).toContain('instead of address proof');
    expect(checklist(o.session).find((c) => c.id === 'address_proof')).toMatchObject({ have: true, alt: 'ration_card' });
  });

  it('a tap on the swapped tile is "not this after all": the paper is missing again, shown as itself, and named at the end', () => {
    const s = pickAlt(atDocs('income-certificate'), 'address_proof', 'ration_card').session;
    const tapped = toggleDoc(s, 'address_proof');
    expect(tapped.docs.address_proof).toBe(false);
    expect(tapped.alts ?? {}).toEqual({});
    const html = slot(grid(tapped), 'address_proof');
    expect(html).toContain(getPicture('electricity_bill').src);
    expect(html).toContain('badge no');
    expect(html).not.toContain('doc-instead');
    // A second tap: the paper itself is there.
    expect(toggleDoc(tapped, 'address_proof').docs.address_proof).toBe(true);
    // The rest said to be there: the closing line names the paper as missing.
    const done = step(tapped, YES);
    expect(texts(done)).toMatch(/address proof/i);
    expect(done.session.step).toBe('FIELDS');
  });

  it('the swapped tile\'s "?" opens the form\'s own paper, saying what is brought and marking it chosen', () => {
    const panel = (s: Session) =>
      renderToStaticMarkup(createElement(PaperPanel, { s, skill: skillOf(s)!, open: openPaper('address_proof', false, true), onPick: () => {}, onClose: () => {} }));
    const s = pickAlt(atDocs('income-certificate'), 'address_proof', 'ration_card').session;
    const html = panel(s);
    expect(html).toContain('>Address proof</h2>');
    expect(html).toContain('You bring: Ration card');
    expect(html).toMatch(/class="pp-alt on"[^>]*aria-pressed="true"/);
    // Not covered: no such line.
    expect(panel(atDocs('income-certificate'))).not.toContain('pp-bringing');
  });

  it('other papers keep their own picture and name', () => {
    const s = pickAlt(atDocs('income-certificate'), 'address_proof', 'ration_card').session;
    const html = slot(grid(s), 'aadhaar');
    expect(html).toContain(getPicture('aadhaar_card').src);
    expect(html).not.toContain('doc-instead');
  });
});
