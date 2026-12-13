import type { Lang, PaperKind, Session, Skill, SkillDoc, SkillField, WhereBox } from './types';
import { t } from './i18n';
import { PAPER_KINDS, paperKind } from './skills';
import { namesHeard } from './heard';

/**
 * What can be brought in place of a form's paper (docs/papers-sources.md): each paper lists the kinds of paper the counter
 * may take instead (`alternatives` in skills/*.json, ids in skills/papers.json), only where a source lists one. Plain data
 * and plain functions: the engine (lib/engine) decides what happens, the screen shows it, and nothing here changes a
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

/** The form's questions whose value is read from this paper (their `where`), in the form's order. */
export function fieldsReading(skill: Skill, docId: string): SkillField[] {
  return skill.fields.filter((f) => f.where?.doc === docId);
}

/**
 * A paper the form cannot be done without: its questions read from it (a field's `where`), and it is not optional. In its
 * place only a paper listed as an alternative will do, and every alternative shows those values (tests/content/where.test.ts).
 * Without it or one of them, the form stops at the papers step (lib/engine). An optional paper is never a must: its
 * values are said without it.
 */
export function mustHave(skill: Skill, d: SkillDoc): boolean {
  return d.required !== false && fieldsReading(skill, d.id).length > 0;
}

/** Where a question's value is read now: the form's own paper, or the paper the person brings in its place. */
export interface FieldSource {
  /** The form's paper the question reads from (its `where.doc`). */
  doc: string;
  /** The kind brought in its place, when one is noted; absent for the paper itself. */
  kind?: string;
  /** The picture to show (public/docs/<picture>.svg) and the spot on it, in percent. */
  picture: string;
  box: WhereBox;
}

/**
 * The paper a question is read from for this person: the alternative they noted in place of the paper (its own box in
 * `where.alts`), or the paper itself. Null when the question reads from no paper, or the person said they lack the paper
 * and bring nothing in its place (an optional paper: its value is said without it, and no picture is shown).
 */
export function fieldSource(skill: Skill | null | undefined, s: Pick<Session, 'docs' | 'alts'>, f: SkillField): FieldSource | null {
  const w = f.where;
  const d = w ? skill?.documents.find((x) => x.id === w.doc) : undefined;
  if (!w || !d) return null;
  const alt = s.alts?.[d.id];
  if (s.docs[d.id] === true && alt && altsOf(d).includes(alt)) {
    // A choice (`choice`): asked with no picture, as the kind does not show it (choiceAsk).
    const box = w.alts?.[alt]?.box;
    const k = paperKind(alt);
    return box && k ? { doc: d.id, kind: alt, picture: k.picture, box } : null;
  }
  if (s.docs[d.id] === false) return null;
  return { doc: d.id, picture: ownKind(d), box: w.box };
}

/**
 * The question asked, with no picture, for a value that is the person's own choice when they bring this kind of paper in
 * place of the form's own (`choice` in `where.alts`: the period of tax to pay, with a receipt instead of the bill). Null
 * otherwise.
 */
export function choiceAsk(skill: Skill | null | undefined, s: Pick<Session, 'docs' | 'alts'>, f: SkillField): string | null {
  const w = f.where;
  const alt = w ? s.alts?.[w.doc] : undefined;
  const d = w ? skill?.documents.find((x) => x.id === w.doc) : undefined;
  if (!w || !d || !alt || s.docs[d.id] !== true || !altsOf(d).includes(alt)) return null;
  return w.alts?.[alt]?.choice ?? null;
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

/** What a paper the form cannot be done without proves, inside a sentence ("proof of the marriage"); its name when none is set. */
export const proofOf = (lang: Lang, d: SkillDoc): string => (d.proveKey ? t(lang, d.proveKey) : inline(lang, t(lang, d.labelKey)));

/** The tag on a paper the form cannot be done without, in the papers list and on its panel: "Needed as proof of the marriage". */
export const mustTag = (lang: Lang, d: SkillDoc): string => t(lang, altsOf(d).length ? 'ui.doc_must_alt' : 'ui.doc_must', { proof: proofOf(lang, d) });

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
