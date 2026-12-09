import type { Lang, PaperKind, Session, Skill, SkillDoc } from './types';
import { t } from './i18n';
import { PAPER_KINDS, paperKind } from './skills';
import { namesHeard } from './kb';

/**
 * What can be brought in place of a form's paper (docs/papers-sources.md): each paper lists the kinds of paper the counter
 * may take instead (`alternatives` in skills/*.json, ids in skills/papers.json), only where a source lists one. Plain data
 * and plain functions: the engine (lib/engine.ts) decides what happens, the screen shows it, and nothing here changes a
 * session.
 */

/** The kinds of paper this paper may be replaced by, in the form's order. Empty when nothing else is listed. */
export const altsOf = (d: SkillDoc | null | undefined): string[] => d?.alternatives ?? [];

/** The kind of paper a form's paper is itself: the picture it shows ("aadhaar_card", "electricity_bill"). */
export const ownKind = (d: SkillDoc): string => d.picture ?? d.id;

/** Every kind a form's papers list as an alternative, once each, in the form's order. */
export function formAlts(skill: Skill): string[] {
  return Array.from(new Set(skill.documents.flatMap(altsOf)));
}

/** The form's papers that may be replaced by this kind of paper ("passport" can stand in for an ID and for an age proof). */
export function papersTaking(skill: Skill, kind: string): SkillDoc[] {
  return skill.documents.filter((d) => altsOf(d).includes(kind));
}

/** A kind's name in the session language, or its id when it is unknown. */
export function kindLabel(lang: Lang, id: string): string {
  const k = paperKind(id);
  return k ? t(lang, k.labelKey) : id;
}

/**
 * A paper's name inside a sentence: English names start lower-case there ("Noted: ration card instead of address proof"),
 * except a name that starts with Aadhaar or a short form (PAN, ID). Gujarati and Hindi have no capitals: unchanged.
 */
export function inline(lang: Lang, name: string): string {
  if (lang !== 'en' || /^(?:Aadhaar|[A-Z]{2,})\b/.test(name)) return name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** "Ration card (instead of address proof)": a paper covered by something else, on the review card and the printed checklist. */
export function insteadLabel(lang: Lang, docLabelKey: string, alt?: string | null): string {
  const doc = t(lang, docLabelKey);
  return alt && paperKind(alt) ? t(lang, 'paper.instead', { alt: kindLabel(lang, alt), doc: inline(lang, doc) }) : doc;
}

/** The kinds of paper among `ids` that a sentence names by their words, each with where it is heard. */
export function kindsHeard(text: string, ids: string[]): { kind: PaperKind; alias: string; at: number }[] {
  const kinds = ids.map((id) => paperKind(id)).filter((k): k is PaperKind => !!k);
  return namesHeard(kinds, text).map(({ item, alias, at }) => ({ kind: item, alias, at }));
}

/** Every kind in the catalogue, for a question about any of them. */
export const allKinds = (): string[] => PAPER_KINDS.map((k) => k.id);

export type PaperState = 'have' | 'alt' | 'missing' | 'unknown';

/**
 * Where each of the form's papers stands: the person has it, has something else in its place (`alt`, a kind id), does not
 * have it, or has not said. In the form's order. Read by the screen, the checklist and anything that records the outcome.
 */
export function paperStates(skill: Skill | null, s: Pick<Session, 'docs' | 'alts'>): { id: string; status: PaperState; alt?: string }[] {
  if (!skill) return [];
  return skill.documents.map((d) => {
    const have = s.docs[d.id];
    const alt = s.alts?.[d.id];
    if (have === true && alt && altsOf(d).includes(alt)) return { id: d.id, status: 'alt' as const, alt };
    if (have === true) return { id: d.id, status: 'have' as const };
    if (have === false) return { id: d.id, status: 'missing' as const };
    return { id: d.id, status: 'unknown' as const };
  });
}
