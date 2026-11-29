import type { Lang } from '../types';
import { t } from '../i18n';
import { faqSays } from '../faq';
import { CATALOGUE, getSkill } from '../skills';
import { kbSources } from '../kb';

const cache = new Map<string, Record<string, string>>();

/**
 * The prepared texts a model may reword when it answers a question (design D7), by key, in one language: the form's field
 * help (why, what, where), the knowledge base on its papers (what, why, where, lost, instead, photocopy, matching names,
 * how recent: lib/kb.ts), its rule questions and their "the counter decides" texts, the prepared answers (faq.*) and the
 * catalogue's descriptions. Nothing else may be cited.
 *
 * Built from the ids alone (skill and language), so the server never takes a text from the browser, and the same skill and
 * language always give the same list (which keeps the model's instruction byte-identical, so it can be cached).
 * "faq.unknown" is left out on purpose: a question no text answers gets that prepared line exactly, never a model's words.
 */
export function sourcesFor(skillId: string | null, lang: Lang): Record<string, string> {
  const key = `${skillId ?? ''}|${lang}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out: Record<string, string> = {};
  const add = (k: string, text = t(lang, k)) => {
    if (text && text !== k) out[k] = text;
  };
  const skill = getSkill(skillId);
  if (skill) {
    for (const f of skill.fields) {
      add(f.whyKey);
      add(f.whatKey);
      if (f.whereKey) add(f.whereKey);
    }
    for (const { key: k, text } of kbSources(skill.id, lang)) add(k, text);
    for (const g of skill.gates) {
      add(g.askKey);
      add(g.failKey);
    }
    add('help.why.gate');
    add('help.what.gate');
    add('help.why.docs');
    // The two prepared answers that list this form's papers and rule questions, with the list filled in.
    for (const id of ['docs', 'eligibility'] as const) for (const say of faqSays(lang, skill, id)) add(say.key, say.text);
  }
  for (const id of ['next', 'privacy', 'official', 'capability'] as const) add(`faq.${id}`);
  for (const e of CATALOGUE) add(e.descriptionKey);
  cache.set(key, out);
  return out;
}
