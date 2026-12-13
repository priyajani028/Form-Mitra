import { describe, expect, it } from 'vitest';
import { DEMO_STORIES, demoFromSearch, demoHref } from '@/lib/demo';
import { getSkill } from '@/lib/skills';
import { newSession, step } from '@/lib/engine';
import { interpretTurn, prepareTurn } from '@/lib/turn';
import { maskPrivateNumbers } from '@/lib/privacy';
import { LANGS, t } from '@/lib/i18n';
import type { Lang, Out } from '@/lib/types';

/**
 * Demo mode (lib/demo.ts): every story, in every language, line by line, through the path the demo bar's Next takes on
 * /start (typed text, the offline rules, no model), must reach the token with every field confirmed. A change to a form
 * that breaks a story fails here, not live in front of an audience.
 */

const LANG_CODES = LANGS.map((l) => l.code);

async function play(id: string, lang: Lang): Promise<Out[]> {
  const story = DEMO_STORIES.find((d) => d.id === id)!;
  let s = newSession(lang);
  const outs: Out[] = [];
  for (const line of story.lines[lang]) {
    const p = prepareTurn(s, line, { source: 'typed' });
    expect(p.masked, line).toBe(false);
    const { interp } = await interpretTurn(s, p, { enabled: false, timeoutMs: 0, fetch: () => Promise.reject(new Error('no model in demo')) });
    const o = step(s, interp);
    outs.push(o);
    s = o.session;
  }
  return outs;
}

describe('demo stories', () => {
  it('there are at least three, with distinct ids and forms, each with its picker texts', () => {
    expect(DEMO_STORIES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(DEMO_STORIES.map((d) => d.id)).size).toBe(DEMO_STORIES.length);
    expect(new Set(DEMO_STORIES.map((d) => d.form)).size).toBe(DEMO_STORIES.length);
    for (const d of DEMO_STORIES) {
      expect(getSkill(d.form), d.id).toBeTruthy();
      expect(Object.keys(d.lines).sort(), d.id).toEqual([...LANG_CODES].sort());
      expect(t('en', d.blurbKey), d.id).not.toBe(d.blurbKey);
      expect(t('en', `${d.blurbKey}_title`), d.id).not.toBe(`${d.blurbKey}_title`);
    }
  });

  for (const d of DEMO_STORIES) {
    for (const lang of LANG_CODES) {
      it(`"${d.id}" in ${lang} goes from the request to the token, every field confirmed`, async () => {
        const outs = await play(d.id, lang);
        const last = outs[outs.length - 1];
        // Only the last line sends the form: the story never ends early, and never stops at a rule or a paper.
        expect(outs.slice(0, -1).every((o) => !o.navigate)).toBe(true);
        expect(last.navigate).toBe('submit');
        expect(outs.every((o) => !o.session.blocked)).toBe(true);
        expect(last.session.skillId).toBe(d.form);
        expect(last.session.lang).toBe(lang);
        for (const f of getSkill(d.form)!.fields) expect(last.session.answers[f.id]?.confirmed, `${d.id}/${lang}: ${f.id}`).toBe(true);
      });

      it(`"${d.id}" in ${lang} holds no Aadhaar or mobile number`, () => {
        for (const line of d.lines[lang]) expect(maskPrivateNumbers(line, { allowLong: true }).masked, line).toBe(false);
      });
    }
  }

  it('in every language, the birth story spells the name back and the income story takes a ration card for the light bill', async () => {
    for (const lang of LANG_CODES) {
      const birth = await play('birth', lang);
      expect(birth.some((o) => o.say.some((x) => x.text.includes('R-U-D-R-A'))), lang).toBe(true);
      const income = await play('income', lang);
      expect(income[income.length - 1].session.alts?.address_proof, lang).toBe('ration_card');
    }
  });
});

describe('demo addresses', () => {
  it('open /start in the chosen language, and only a known id is a story', () => {
    for (const d of DEMO_STORIES) {
      for (const lang of LANG_CODES) {
        expect(demoHref(d, lang)).toBe(`/start?lang=${lang}&demo=${d.id}`);
        const run = demoFromSearch(new URL(demoHref(d, lang), 'http://x').search);
        expect(run).toEqual({ story: d, lang, lines: d.lines[lang] });
      }
    }
    expect(demoFromSearch('?demo=birth')?.lang).toBe('gu');
    expect(demoFromSearch('?demo=nope')).toBeNull();
    expect(demoFromSearch('?lang=gu')).toBeNull();
    expect(demoFromSearch('')).toBeNull();
  });
});
