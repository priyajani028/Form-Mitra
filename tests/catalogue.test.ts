import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { SKILLS, getSkill } from '../lib/skills';
import {
  CATALOGUE,
  CATEGORIES,
  HISTORY_KEY,
  OFFICES,
  catalogueView,
  categoryInHistory,
  groupCatalogue,
  isSearch,
  matchSkill,
  officeKey,
  pickFromChoices,
  routeRequest,
  searchCatalogue,
  withCategory,
} from '../lib/catalogue';
import Catalogue, { CATEGORY_ICONS } from '../components/Catalogue';
import { localInterpret } from '../lib/intents';
import { buildSystemPrompt } from '../lib/adapters/prompt';
import { sanitize } from '../lib/adapters/sanitize';
import { expectsYesNo, newSession, promptFor, skillOf, step } from '../lib/engine';
import { t } from '../lib/i18n';
import type { Lang, Out, Session } from '../lib/types';
import type { CatalogueEntry } from '../lib/catalogue';

const dicts = { gu, hi, en } as unknown as Record<Lang, Record<string, unknown>>;
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const tap = (s: Session, id: string): Out => step(s, { intent: 'service', text: '', value: id });
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');

const BIRTH = ['birth-cert-name-correction', 'birth-certificate-copy', 'birth-cert-add-name'];

/** A listed-only service made up for these tests, so they do not depend on which real services still have no pack. */
const PLANNED: CatalogueEntry = {
  id: 'test-planned-service', status: 'planned', category: 'water', office: 'civic_centre',
  titleKey: 'test.planned.title', descriptionKey: 'test.planned.desc',
  triggers: { gu: ['વૃક્ષ'], hi: ['पेड़'], en: ['tree'] },
};
const PLANNED_SAYS: Record<Lang, string> = { gu: 'વૃક્ષ કાપવાની મંજૂરી જોઈએ છે', hi: 'पेड़ काटने की अनुमति चाहिए', en: 'I need permission to cut a tree' };
/** Runs `fn` with PLANNED in the catalogue, and takes it out again. */
function withPlanned<T>(fn: () => T): T {
  CATALOGUE.push(PLANNED);
  try {
    return fn();
  } finally {
    CATALOGUE.splice(CATALOGUE.indexOf(PLANNED), 1);
  }
}

describe('catalogue (skills/index.json)', () => {
  it('lists every pack, every ready entry has a pack, and planned entries have none', () => {
    for (const s of SKILLS) expect(CATALOGUE.find((e) => e.id === s.id), s.id).toBeTruthy();
    for (const e of CATALOGUE.filter((x) => x.status === 'ready')) {
      const sk = getSkill(e.id);
      expect(sk, e.id).not.toBeNull();
      expect(sk!.status, e.id).toBe('ready');
      expect(e.titleKey, e.id).toBe(sk!.titleKey);
    }
    for (const e of CATALOGUE.filter((x) => x.status === 'planned')) expect(getSkill(e.id), e.id).toBeNull();
  });

  it('has unique ids, known statuses, categories and offices, and words people use in every language', () => {
    expect(new Set(CATALOGUE.map((e) => e.id)).size).toBe(CATALOGUE.length);
    const cats = CATEGORIES.map((c) => c.id);
    for (const e of CATALOGUE) {
      expect(['ready', 'planned'], e.id).toContain(e.status);
      expect(cats, e.id).toContain(e.category);
      expect(OFFICES, e.id).toContain(e.office);
      for (const l of LANGS) expect(e.triggers[l].length, `${e.id}:${l}`).toBeGreaterThan(0);
      for (const extra of [e.exclude, e.needs]) if (extra) for (const l of LANGS) expect(extra[l].length, `${e.id}:${l}`).toBeGreaterThan(0);
    }
    for (const c of cats) expect(CATALOGUE.some((e) => e.category === c), c).toBe(true);
  });

  it('has every text it shows or says in all three languages', () => {
    const keys = [
      ...CATALOGUE.flatMap((e) => [e.titleKey, e.descriptionKey]),
      ...CATEGORIES.flatMap((c) => [c.titleKey, c.descriptionKey]),
      ...OFFICES.map(officeKey),
      'catalogue.title', 'catalogue.search', 'catalogue.none', 'catalogue.ready', 'catalogue.not_ready',
      'catalogue.pick_one', 'catalogue.which', 'catalogue.planned', 'catalogue.office_note', 'catalogue.all_categories', 'catalogue.found',
    ];
    for (const k of keys) for (const l of LANGS) expect(dicts[l][k], `${l}:${k}`).toBeTypeOf('string');
  });

  it('keeps the income certificate, labelled as a state (Jan Seva Kendra) service', () => {
    const income = CATALOGUE.find((e) => e.id === 'income-certificate')!;
    expect(income.status).toBe('ready');
    expect(income.office).toBe('jan_seva_kendra');
    expect(t('en', officeKey(income.office))).toMatch(/Jan Seva Kendra/);
  });
});

describe('routing a request', () => {
  it('reaches every entry, ready or planned, by saying its name in each language', () => {
    for (const e of CATALOGUE) for (const l of LANGS) expect(routeRequest(t(l, e.titleKey)).pick, `${l}: ${t(l, e.titleKey)}`).toBe(e.id);
  });

  it('offers the forms that fit when a request is not specific', () => {
    for (const p of ['birth certificate', 'જન્મનો દાખલો', 'जन्म प्रमाणपत्र']) expect(routeRequest(p), p).toEqual({ pick: null, choices: BIRTH });
    expect(routeRequest('birth certificate name')).toEqual({ pick: null, choices: ['birth-cert-name-correction', 'birth-cert-add-name'] });
  });

  it('picks one form when the words say which', () => {
    const cases: [string, string][] = [
      ['birth certificate name change', 'birth-cert-name-correction'],
      ['मुझे जन्म प्रमाणपत्र में नाम सही करवाना है', 'birth-cert-name-correction'],
      ['I lost my birth certificate', 'birth-certificate-copy'],
      ['नाम जुड़वाना है जन्म प्रमाणपत्र में', 'birth-cert-add-name'],
      ['મારે ઘરવેરામાં નામ ફેર કરાવવું છે', 'property-name-transfer'],
      ['income certificate', 'income-certificate'],
      ['death certificate', 'death-certificate-copy'],
    ];
    for (const [p, id] of cases) expect(routeRequest(p).pick, p).toBe(id);
  });

  it('takes "property tax" or "name transfer" alone to the property form, and asks when water is named too', () => {
    for (const p of ['property tax', 'મિલકત વેરો', 'प्रॉपर्टी टैक्स', 'house tax', 'name transfer', 'નામ ટ્રાન્સફર', 'नाम ट्रांसफर']) {
      expect(routeRequest(p).pick, p).toBe('property-name-transfer');
    }
    expect(routeRequest('water connection name transfer')).toEqual({ pick: null, choices: ['property-name-transfer', 'water-drainage-connection'] });
  });

  it('never takes a school transfer or leaving certificate (TC) to the property form', () => {
    for (const p of ['transfer certificate', 'school transfer certificate', 'I need my TC', 'leaving certificate', 'ट्रांसफर सर्टिफिकेट चाहिए', 'स्कूल का टीसी चाहिए', 'ટ્રાન્સફર સર્ટિફિકેટ જોઈએ', 'શાળા છોડ્યાનો દાખલો જોઈએ છે']) {
      const r = routeRequest(p);
      expect(r.pick, p).not.toBe('property-name-transfer');
      expect(r.choices, p).not.toContain('property-name-transfer');
    }
  });

  it('takes paying the property tax to its own planned entry, not to the transfer form', () => {
    for (const p of ['pay property tax', 'I want to pay my house tax', 'property tax payment', 'ઘરવેરો ભરવો છે', 'प्रॉपर्टी टैक्स भरना है', 'मकान का टैक्स जमा करना है']) {
      expect(routeRequest(p).pick, p).toBe('property-tax-payment');
    }
    // "pay" counts only next to a tax word, and filling the transfer form ("ભરવું", "भरना") is not paying.
    expect(routeRequest('pay water bill').pick).not.toBe('property-tax-payment');
    expect(routeRequest('મિલકત ટ્રાન્સફરનું ફોર્મ ભરવું છે').pick).toBe('property-name-transfer');
    expect(routeRequest('प्रॉपर्टी ट्रांसफर का फॉर्म भरना है').pick).toBe('property-name-transfer');
  });

  it('does not guess from one shared word, or from words that are not a form', () => {
    expect(routeRequest('certificate')).toEqual({ pick: null, choices: [] });
    expect(routeRequest('I want a driving licence')).toEqual({ pick: null, choices: [] });
  });

  it('keeps matchSkill to ready forms only', () => {
    expect(matchSkill('I need a copy of my birth certificate')).toBe('birth-certificate-copy');
    withPlanned(() => expect(matchSkill(PLANNED_SAYS.en)).toBeNull());
    expect(matchSkill('birth certificate')).toBeNull();
  });

  it('understands the answer to "which one?" by a word only one choice has, or by its place', () => {
    expect(pickFromChoices(BIRTH, 'a copy')).toBe('birth-certificate-copy');
    expect(pickFromChoices(BIRTH, 'correction')).toBe('birth-cert-name-correction');
    expect(pickFromChoices(BIRTH, 'નામ ઉમેરવું છે')).toBe('birth-cert-add-name');
    expect(pickFromChoices(BIRTH, 'नकल चाहिए')).toBe('birth-certificate-copy');
    expect(pickFromChoices(BIRTH, 'the second one')).toBe('birth-certificate-copy');
    expect(pickFromChoices(BIRTH, 'ત્રીજું')).toBe('birth-cert-add-name');
    expect(pickFromChoices(BIRTH, '1')).toBe('birth-cert-name-correction');
    expect(pickFromChoices(BIRTH, 'birth')).toBeNull();
  });
});

describe('engine: choosing a form', () => {
  it('asks which one when several fit, and starts the one then named', () => {
    const o = say(newSession('en'), 'birth certificate');
    expect(o.session.step).toBe('WELCOME');
    expect(o.session.skillId).toBeNull();
    expect(o.session.choices).toEqual(BIRTH);
    expect(texts(o)).toMatch(/Which one/);
    expect(texts(o)).toMatch(/Copy of a birth certificate/);
    const copy = say(o.session, 'the copy');
    expect(copy.session.step).toBe('REQUEST');
    expect(copy.session.skillId).toBe('birth-certificate-copy');
    expect(copy.session.choices).toBeUndefined();
    expect(say(o.session, 'the third one').session.skillId).toBe('birth-cert-add-name');
  });

  it('starts the one tapped from the chips', () => {
    const o = tap(say(newSession('hi'), 'जन्म प्रमाणपत्र').session, 'birth-cert-add-name');
    expect(o.session.step).toBe('REQUEST');
    expect(o.session.skillId).toBe('birth-cert-add-name');
    expect(texts(o)).toMatch(/नाम जोड़ना/);
  });

  it('asks again, keeping the choices, when the answer does not fit; "repeat" repeats the question', () => {
    const s = say(newSession('en'), 'birth certificate').session;
    const o = say(s, 'hmm');
    expect(o.session.choices).toEqual(BIRTH);
    expect(texts(o)).toMatch(/Which one/);
    expect(promptFor(s)[0].key).toBe('catalogue.which');
    expect(say(s, 'water connection').session.choices).toBeUndefined();
  });

  it('is honest about a planned service: cannot fill it yet, the counter can help, and nothing else', () => {
    for (const lang of LANGS) {
      const o = withPlanned(() => say(newSession(lang), PLANNED_SAYS[lang]));
      expect(o.session.step, lang).toBe('WELCOME');
      expect(o.session.skillId, lang).toBeNull();
      expect(o.say[0].key, lang).toBe('catalogue.planned');
      expect(o.say.length, lang).toBe(1);
    }
    const en1 = texts(withPlanned(() => say(newSession('en'), PLANNED_SAYS.en)));
    expect(en1).toMatch(/can't fill/);
    expect(en1).toMatch(/counter can help/);
    expect(en1).toMatch(/desk helper/);
    expect(en1).not.toMatch(/fee|days|₹|document|bring/i);
  });

  it('keeps the spoken list of forms short: two examples, the rest on screen', () => {
    for (const lang of LANGS) {
      const o = say(newSession(lang), lang === 'en' ? 'I want a driving licence' : lang === 'gu' ? 'મારે લાઇસન્સ જોઈએ' : 'मुझे लाइसेंस चाहिए');
      expect(o.say.map((x) => x.key), lang).toEqual(['welcome.options']);
      const named = SKILLS.filter((sk) => o.say[0].text.includes(t(lang, sk.titleKey)));
      expect(named.length, lang).toBe(2);
    }
    expect(texts(say(newSession('en'), 'I want a driving licence'))).toMatch(/list below/);
  });

  it('names the office when a service is not handled at the civic centre', () => {
    const marriage = tap(newSession('en'), 'marriage-registration');
    expect(marriage.session.step).toBe('REQUEST');
    expect(marriage.say.map((x) => x.key)).toEqual(['catalogue.office_note', 'request.confirm.marriage']);
    expect(texts(marriage)).toMatch(/Ward office, not at the civic centre/);
    const income = say(newSession('en'), 'I need an income certificate');
    expect(income.session.step).toBe('REQUEST');
    expect(income.say.map((x) => x.key)).toEqual(['catalogue.office_note', 'request.confirm.income']);
    expect(texts(income)).toMatch(/Jan Seva Kendra/);
    expect(say(newSession('en'), 'birth certificate copy').say.map((x) => x.key)).toEqual(['request.confirm.birth_copy']);
  });

  it('takes a different form named at the confirm question', () => {
    const at = say(newSession('en'), 'I want to fix the name on a birth certificate').session;
    expect(at.step).toBe('REQUEST');
    const copy = say(at, 'birth certificate copy');
    expect(copy.session.skillId).toBe('birth-certificate-copy');
    const planned = withPlanned(() => say(at, PLANNED_SAYS.en));
    expect(planned.session.step).toBe('WELCOME');
    expect(planned.session.skillId).toBeNull();
    expect(say(at, 'banana').session.skillId).toBe('birth-cert-name-correction');
  });
});

describe('the language model router stays in sync with the catalogue', () => {
  it('lists ready and planned services, and accepts only catalogue ids', () => {
    const p = buildSystemPrompt({ lang: 'en', step: 'WELCOME', awaiting: 'value', skillId: null, fieldId: null });
    for (const e of CATALOGUE) expect(p, e.id).toContain(e.id);
    expect(sanitize({ intent: 'service', service: 'water-drainage-connection', confidence: 0.9 })?.service).toBe('water-drainage-connection');
    expect(sanitize({ intent: 'service', service: 'property-name-transfer', confidence: 0.9 })?.service).toBe('property-name-transfer');
    expect(sanitize({ intent: 'service', service: 'passport', confidence: 0.9 })?.service).toBe('');
  });
});

describe('typed search on the welcome screen', () => {
  it('lists everything, grouped by category, when nothing is typed', () => {
    expect(searchCatalogue('')).toEqual(CATALOGUE);
    const groups = groupCatalogue(searchCatalogue(''));
    expect(groups.map((g) => g.id)).toEqual(CATEGORIES.map((c) => c.id));
    expect(groups.flatMap((g) => g.entries).length).toBe(CATALOGUE.length);
  });

  it('finds forms by words in any of the three languages', () => {
    const ids = (q: string) => searchCatalogue(q).map((e) => e.id);
    expect(ids('copy')).toEqual(['birth-certificate-copy', 'death-certificate-copy']);
    expect(ids('birth copy')).toEqual(['birth-certificate-copy']);
    expect(ids('પાણી')).toEqual(['water-drainage-connection']);
    expect(ids('गुमास्ता')).toEqual(['shop-establishment-registration']);
    expect(ids('Jan Seva')).toEqual(['income-certificate']);
    expect(ids('income')).toEqual(['income-certificate']);
  });

  it('falls back to the voice routing for a whole sentence, and finds nothing for nonsense', () => {
    expect(searchCatalogue('I lost my birth certificate').map((e) => e.id)).toEqual(['birth-certificate-copy']);
    expect(searchCatalogue('zzqx')).toEqual([]);
  });
});

describe('the welcome screen: categories first, then a category\'s forms', () => {
  const ids = (entries: CatalogueEntry[]) => entries.map((e) => e.id);

  it('gives every category an icon the screen draws, and a line on what it covers', () => {
    for (const c of CATEGORIES) {
      expect(Object.keys(CATEGORY_ICONS), c.id).toContain(c.icon);
      expect(c.descriptionKey, c.id).toBe(`${c.titleKey}.desc`);
    }
  });

  it('shows one card per category when nothing is typed and none is open, every form in one of them', () => {
    const v = catalogueView('', null);
    expect(v.kind).toBe('categories');
    if (v.kind !== 'categories') return;
    expect(v.groups.map((g) => g.id)).toEqual(CATEGORIES.map((c) => c.id));
    expect(v.groups.flatMap((g) => ids(g.entries)).sort()).toEqual(ids(CATALOGUE).sort());
  });

  it('opens a category on its forms, in catalogue order, also when it has only one', () => {
    const v = catalogueView('', 'birth_death');
    expect(v.kind).toBe('category');
    if (v.kind === 'category') expect(ids(v.group.entries)).toEqual(ids(CATALOGUE.filter((e) => e.category === 'birth_death')));
    const one = catalogueView('', 'state');
    expect(one.kind).toBe('category');
    if (one.kind === 'category') expect(ids(one.group.entries)).toEqual(['income-certificate']);
    expect(catalogueView('', 'no-such-category').kind).toBe('categories');
  });

  it('searches every form whatever is open, and clearing the box returns to the open category', () => {
    for (const open of [null, 'property', 'birth_death']) {
      const v = catalogueView('copy', open);
      expect(v.kind, String(open)).toBe('search');
      if (v.kind === 'search') {
        expect(v.groups.flatMap((g) => ids(g.entries))).toEqual(['birth-certificate-copy', 'death-certificate-copy']);
        expect(v.count).toBe(2);
      }
    }
    expect(catalogueView('', 'property').kind).toBe('category');
    // Spaces or punctuation alone are not a search; nonsense is, and finds nothing.
    expect(isSearch('  , ')).toBe(false);
    expect(catalogueView('  ', 'property').kind).toBe('category');
    const none = catalogueView('zzqx', 'property');
    expect(none.kind === 'search' && none.count).toBe(0);
  });

  it('keeps the open category in the history entry, next to the router\'s own state, and reads back only a real one', () => {
    const router = { __NA: true, tree: ['x'] };
    const pushed = withCategory(router, 'water');
    expect(pushed).toEqual({ __NA: true, tree: ['x'], [HISTORY_KEY]: 'water' });
    expect(router).toEqual({ __NA: true, tree: ['x'] });
    expect(categoryInHistory(pushed)).toBe('water');
    expect(withCategory(pushed, null)).toEqual(router);
    for (const st of [null, undefined, 'water', {}, { [HISTORY_KEY]: 'nope' }, { [HISTORY_KEY]: 3 }]) expect(categoryInHistory(st)).toBeNull();
    expect(withCategory(null, 'state')).toEqual({ [HISTORY_KEY]: 'state' });
  });

  it('renders the categories, not the forms, with their names and lines in the chosen language', () => {
    for (const lang of LANGS) {
      const html = renderToStaticMarkup(createElement(Catalogue, { id: 'forms', lang, onChoose: () => {} })).replace(/&#x27;/g, "'");
      expect(html).toContain('id="forms"');
      expect(html.match(/class="cat-card"/g)?.length, lang).toBe(CATEGORIES.length);
      expect(html, lang).not.toContain('class="cat-item"');
      for (const c of CATEGORIES) {
        expect(html, `${lang}:${c.id}`).toContain(t(lang, c.titleKey));
        expect(html, `${lang}:${c.id}`).toContain(t(lang, c.descriptionKey));
      }
    }
  });

  it('keeps the chips of a request that fitted several forms above the categories', () => {
    const html = renderToStaticMarkup(createElement(Catalogue, { lang: 'en', choices: BIRTH, onChoose: () => {} }));
    expect(html.match(/class="cat-chip"/g)?.length).toBe(3);
    expect(html.indexOf('cat-pick')).toBeLessThan(html.indexOf('cat-card'));
  });
});
