import { describe, expect, it } from 'vitest';
import { SKILLS, getSkill } from '../lib/skills';
import { localInterpret } from '../lib/intents';
import { t } from '../lib/i18n';
import { checklist, currentField, expectsYesNo, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import type { Lang, Out, Session, Skill } from '../lib/types';

const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
/** Starts a form the way a tap on the welcome screen does. Choosing a form by voice is tested in catalogue.test.ts. */
const start = (lang: Lang, id: string): Session => step(newSession(lang), { intent: 'service', text: '', value: id }).session;
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
/** The answer that lets a gate pass, read from the pack: some gates need a "no". */
const passing = (lang: Lang, g: Skill['gates'][number]) => (g.pass ? YES[lang] : NO[lang]);
/** Starts a form, confirms it and passes every gate, ending at the papers. */
const toDocs = (lang: Lang, id: string): Session => run(start(lang, id), YES[lang], ...getSkill(id)!.gates.map((g) => passing(lang, g)));

/** The optional shared-contract keys read straight from the JSON: `where` on a field, `picture` on a paper. */
type Where = { doc: string; box: number[] };
const whereOf = (sk: Skill) => (sk.fields as unknown as { id: string; where?: Where }[]).filter((f) => f.where);
const pictureOf = (sk: Skill) => sk.documents as unknown as { id: string; picture?: string }[];

const NEW = ['birth-certificate-copy', 'birth-cert-add-name', 'property-name-transfer'];

describe('the three new packs', () => {
  it('say their rules are illustrative and have gates, papers, fields and a print section', () => {
    for (const id of NEW) {
      const sk = getSkill(id)!;
      expect(sk, id).not.toBeNull();
      expect((sk as unknown as { note: string }).note, id).toMatch(/ILLUSTRATIVE/);
      expect(sk.gates.length, id).toBeGreaterThan(0);
      expect(sk.documents.length, id).toBeGreaterThan(1);
      expect(sk.fields.length, id).toBeGreaterThan(2);
      expect(sk.print.qrFields[0], id).toBe('service');
      expect(sk.print.watermark, id).toBe('SAMPLE');
      for (const f of sk.print.qrFields.slice(1)) expect(sk.fields.map((x) => x.id), `${id}:${f}`).toContain(f);
    }
  });

  it('explain each gate in its own words, ending "the counter decides", in all three languages', () => {
    const end: Record<Lang, RegExp> = { en: /The counter decides\.$/, gu: /કાઉન્ટર નક્કી કરશે\.$/, hi: /काउंटर तय करेगा।$/ };
    for (const id of NEW) {
      for (const g of getSkill(id)!.gates) {
        expect(g.failKey, `${id}:${g.id}`).toBe(`${g.askKey}.fail`);
        for (const l of ['en', 'gu', 'hi'] as Lang[]) expect(t(l, g.failKey), `${l}:${id}:${g.id}`).toMatch(end[l]);
      }
    }
  });

  it('know each paper by words in all three scripts', () => {
    for (const id of NEW) {
      for (const d of getSkill(id)!.documents) {
        expect(d.aliases.some((a) => /[a-z]/.test(a)), `${id}:${d.id} latin`).toBe(true);
        expect(d.aliases.some((a) => /[઀-૿]/.test(a)), `${id}:${d.id} gujarati`).toBe(true);
        expect(d.aliases.some((a) => /[ऀ-ॿ]/.test(a)), `${id}:${d.id} devanagari`).toBe(true);
      }
    }
  });

  it('point every highlight box at one of their own papers, inside the picture', () => {
    for (const sk of SKILLS) {
      for (const f of whereOf(sk)) {
        const w = f.where!;
        expect(sk.documents.map((d) => d.id), `${sk.id}:${f.id}`).toContain(w.doc);
        expect(w.box.length, `${sk.id}:${f.id}`).toBe(4);
        const [x, y, bw, bh] = w.box;
        expect(Math.min(x, y, bw, bh), `${sk.id}:${f.id}`).toBeGreaterThanOrEqual(0);
        expect(x + bw, `${sk.id}:${f.id}`).toBeLessThanOrEqual(100);
        expect(y + bh, `${sk.id}:${f.id}`).toBeLessThanOrEqual(100);
      }
    }
    for (const id of NEW) expect(whereOf(getSkill(id)!).length, id).toBeGreaterThan(1);
  });

  it('reuse the shared papers and give the same physical paper the same picture', () => {
    const want: Record<string, string> = { aadhaar: 'aadhaar_card', child_aadhaar: 'aadhaar_card', old_certificate: 'birth_certificate', old_copy: 'birth_certificate', parent_id: 'pan_card' };
    const ids = new Set<string>();
    for (const id of NEW) {
      for (const d of pictureOf(getSkill(id)!)) {
        ids.add(d.id);
        expect(d.picture, `${id}:${d.id}`).toBeTruthy();
        if (want[d.id]) expect(d.picture, `${id}:${d.id}`).toBe(want[d.id]);
      }
    }
    expect([...ids].sort()).toEqual(['aadhaar', 'old_certificate', 'old_copy', 'parent_id', 'property_tax_bill', 'sale_deed']);
  });
});

describe('long numbers', () => {
  it('lets the 12-digit tenement number through the masker for long digit runs', () => {
    const f = getSkill('property-name-transfer')!.fields.find((x) => x.id === 'tenement_no')!;
    expect(f.type).toBe('digits');
    expect(f.allowLongNumbers).toBe(true);
    for (const sk of SKILLS) for (const x of sk.fields) if (x.id !== 'tenement_no') expect(x.allowLongNumbers, `${sk.id}:${x.id}`).toBeUndefined();
  });
});

describe('copy of a birth certificate, end to end', () => {
  it('goes from the request to print', () => {
    let s = toDocs('en', 'birth-certificate-copy');
    expect(s.step).toBe('DOCS');
    s = run(s, "I don't have an old copy", 'yes');
    expect(s.step).toBe('FIELDS');
    expect(checklist(s).map((c) => [c.id, c.have, c.optional ?? false])).toEqual([['aadhaar', true, false], ['old_copy', false, true]]);
    s = run(s, 'Meera Shah', 'yes', '15 August 2019', 'yes', 'Asha Shah', 'yes', 'Civil Hospital', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.copy_name).toMatchObject({ latin: 'MEERA SHAH', confirmed: true });
    expect(s.answers.copy_place.value).toBe('Civil Hospital');
    expect(say(s, 'yes').navigate).toBe('submit');
    expect(Object.keys(JSON.parse(qrPayload(s))).sort()).toEqual(['copy_dob', 'copy_name', 'copy_parent', 'copy_place', 'sample', 'service']);
  });
});

describe("adding a child's name, end to end", () => {
  it('goes from the request to print, in Hindi', () => {
    let s = run(toDocs('hi', 'birth-cert-add-name'), 'हाँ');
    expect(s.step).toBe('FIELDS');
    s = run(s, 'B 2019 04821', 'हाँ', 'आरव पटेल', 'हाँ', '15/08/2019', 'हाँ');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.child_name).toMatchObject({ latin: 'AARAV PATEL', confirmed: true });
  });

  it('stops at a gate when the certificate already has a name, and hands over to an employee', () => {
    const sk = getSkill('birth-cert-add-name')!;
    const at = sk.gates.findIndex((g) => g.id === 'name_already_entered');
    const s = run(start('en', sk.id), 'yes', ...sk.gates.slice(0, at).map((g) => passing('en', g)));
    expect(s.step).toBe('GATES');
    const o = say(s, sk.gates[at].pass ? 'no' : 'yes');
    expect(o.session.blocked).toBe(true);
  });
});

describe('property tax name transfer, end to end', () => {
  it('goes from the request to print in Gujarati, reading the tenement number digit by digit', () => {
    let s = toDocs('gu', 'property-name-transfer');
    expect(s.step).toBe('DOCS');
    const missing = say(s, 'વેચાણ દસ્તાવેજ નથી');
    expect(missing.session.docs).toEqual({ sale_deed: false });
    expect(missing.say.map((x) => x.key)).toEqual(['need.sale_deed', 'alt.offer', 'alt.ask']);
    // "No" to all of them: the new owner and the deed date are read from it, so the form stops; the index copy after all goes on.
    const stop = say(missing.session, 'ના');
    expect(stop.session.blocked).toBe(true);
    s = run(stop.session, 'ઇન્ડેક્સ નકલ છે', 'હા');
    expect(s.step).toBe('FIELDS');
    expect(s.alts).toEqual({ sale_deed: 'index_copy' });
    expect(currentField(s)?.id).toBe('tenement_no');
    s = run(s, '૦૬૧૪ ૦૭૧૨ ૩૪૫૬');
    expect(s.pending).toBe('061407123456');
    s = run(s, 'હા', 'રમેશ પટેલ', 'હા', 'સુરેશ શાહ', 'હા', '10/10/2024', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(rowDisplay(s, getSkill('property-name-transfer')!.fields[0])).toBe('0614 0712 3456');
    expect(checklist(s).find((c) => c.id === 'sale_deed')).toMatchObject({ have: true, alt: 'index_copy' });
  });

  it('understands the papers and the help questions in English and Hindi', () => {
    const docs = toDocs('en', 'property-name-transfer');
    expect(say(docs, "I don't have the tax bill").session.docs).toEqual({ property_tax_bill: false });
    const hiDocs = toDocs('hi', 'property-name-transfer');
    expect(say(hiDocs, 'बैनामा नहीं है').session.docs).toEqual({ sale_deed: false });
    const field = run(docs, 'yes');
    expect(texts(say(field, 'where do I find this'))).toMatch(/top of the property tax bill/);
    expect(texts(say(field, 'twelve'))).toMatch(/digits one by one/);
  });
});
