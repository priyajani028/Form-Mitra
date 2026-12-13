/**
 * The prepared texts a model may reword when it answers a question (sourcesFor), by key. An answer is kept only if every
 * key it cites is one of these (lib/adapters/guards.ts).
 */
import type { Lang } from '../types';
import { t } from '../i18n';
import { citableFaq } from '../faq';
import { CATALOGUE } from '../catalogue';
import { getSkill, paperKind } from '../skills';
import { kbSources } from '../kb';

const cache = new Map<string, Record<string, string>>();

/**
 * The prepared texts a model may reword when it answers a question, by key, in one language: the form's field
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
    // What each kind of paper listed in place of the form's papers is, and where it is obtained.
    for (const id of new Set(skill.documents.flatMap((d) => d.alternatives ?? []))) {
      const k = paperKind(id);
      if (!k) continue;
      add(k.whatKey);
      add(k.whereKey);
    }
    add('help.why.gate');
    add('help.what.gate');
    add('help.why.docs');
  }
  // The prepared answers about the form and the app, filled in (the papers and rule questions need a form). The answers only
  // the counter can give (fees, time, hours, status...) are never offered: they are said as written (lib/faq.ts).
  for (const say of citableFaq(lang, skill)) add(say.key, say.text);
  for (const e of CATALOGUE) add(e.descriptionKey);
  cache.set(key, out);
  return out;
}
