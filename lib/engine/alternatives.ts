/**
 * What can be brought in place of a paper (docs/papers-sources.md, lib/papers.ts), as said in a sentence: "I have a ration
 * card instead", "is there any other option?", "I don't have the bill, what else?". Reads what was meant, notes a paper as
 * covered, and answers outside the papers step. The papers step itself is in docs-step.ts.
 */
import type { Interp, Out, Say, Session, Skill, SkillDoc } from '../types';
import { asksForOther, docsFromText, insteadOf, saysInstead } from '../intents';
import { kbKey, kbMatch } from '../kb';
import { altsOf, kindLabel, kindsHeard, mustHave, ownKind, papersTaking } from '../papers';
import { paperKind } from '../skills';
import { ASKING, currentField, docIn, docOf, kindIn, line, markSeen, optionalDoc, reply, setDoc } from './core';
import { contextDoc } from './view';
import { altList, noFormSay, noneSays, reasonSays, resume } from './prompts';

/**
 * "I have a ration card instead", "I have a voter ID instead of the light bill": the kind of paper, the form's paper it is
 * brought in place of (`doc`, null when none of the form's papers is meant), whether that paper takes it (`listed`), and the
 * papers it replaces (`targets`: never to be marked as had). Null when the sentence brings nothing in place of a paper.
 */
export interface Instead {
  kind: string;
  doc: SkillDoc | null;
  listed: boolean;
  targets: string[];
}

export function altStatement(s: Session, sk: Skill, i: Interp): Instead | null {
  const kind = i.alt;
  if (!kind || kind === 'any' || !paperKind(kind) || ASKING.has(i.intent) || i.intent === 'no' || i.intent === 'dont_have') return null;
  const takers = papersTaking(sk, kind);
  // "Instead of the light bill": the paper named with "instead" is the one it replaces (the paper itself, by its own kind, is not).
  const named = insteadOf(sk, i.text, kind).map((id) => docOf(sk, id)).filter((d): d is SkillDoc => !!d && ownKind(d) !== kind);
  if (named.length) {
    const doc = named.find((d) => takers.includes(d)) ?? named[0];
    return { kind, doc, listed: takers.includes(doc), targets: named.map((d) => d.id) };
  }
  // A kind that is also one of the form's own papers ("Aadhaar card") stands in only for a paper that is missing or offered.
  const isOwn = sk.documents.some((d) => ownKind(d) === kind);
  const said = i.docs ?? {};
  const doc =
    takers.find((d) => said[d.id] === false) ?? takers.find((d) => d.id === s.altAsk?.doc) ?? takers.find((d) => s.docs[d.id] === false) ??
    (isOwn ? undefined : takers.find((d) => s.docs[d.id] === undefined) ?? takers[0]);
  if (doc) return { kind, doc, listed: true, targets: [doc.id] };
  if (isOwn) return null;
  // A kind none of the form's papers takes: about the paper offered, or the one said to be lacking, if there is one.
  const lacking = Object.keys(said).map((id) => (said[id] === false ? docOf(sk, id) : null)).find((d): d is SkillDoc => !!d) ?? null;
  if (!saysInstead(i.text) && !s.altAsk && !lacking) return null;
  const target = docOf(sk, s.altAsk?.doc) ?? lacking;
  return { kind, doc: target, listed: false, targets: target ? [target.id] : [] };
}

/** "{alt} is not on the list for {doc}", or, with no paper meant, that none of this form's papers takes it. */
export function notListedSay(s: Session, x: Instead): Say {
  const alt = kindLabel(s.lang, x.kind);
  return x.doc ? line(s.lang, 'alt.not_listed', { alt, doc: docIn(s, x.doc.id) }) : line(s.lang, 'alt.not_taken', { alt });
}

/** "Is there any other option?", "રેશન કાર્ડ ચાલશે?": a question about what can be brought instead, and the paper it is about. */
export interface AltAsked {
  doc: SkillDoc | null;
  kind?: string;
  /** The same sentence says the paper is lacking ("I don't have the bill, what else?"). */
  lacking?: boolean;
}

export function asksAlt(s: Session, sk: Skill, i: Interp): AltAsked | null {
  if (!ASKING.has(i.intent) || (i.faq && i.faq !== 'unknown' && !i.alt)) return null;
  const kind = i.alt && i.alt !== 'any' && paperKind(i.alt) ? i.alt : undefined;
  const named = docOf(sk, i.doc) ?? docOf(sk, saidLacking(sk, i)[0]) ?? docOf(sk, Object.keys(i.docs ?? {})[0]);
  const m = i.text ? kbMatch(sk, i.text, named?.id ?? contextDoc(s)?.id) : null;
  // A kind named with "what is it?" or "where do I get it?" is a question about that kind (helpFor); with "will it do?" it asks
  // whether it can be brought instead.
  if (m?.topic !== 'alt' && i.alt !== 'any' && !(kind && i.intent === 'question')) return null;
  let doc = named ?? (m?.topic === 'alt' ? m.doc : null);
  if (!doc && kind) {
    const takers = papersTaking(sk, kind);
    doc = takers.find((d) => d.id === s.altAsk?.doc) ?? takers.find((d) => s.docs[d.id] === false) ?? takers.find((d) => s.docs[d.id] === undefined) ?? takers[0] ?? null;
    // "Will the electricity bill do?" for a form whose address proof is the electricity bill: that paper itself.
    doc ??= sk.documents.find((d) => ownKind(d) === kind) ?? null;
  }
  doc ??= contextDoc(s);
  if (!doc) {
    const miss = sk.documents.filter((d) => s.docs[d.id] === false && !optionalDoc(d));
    if (miss.length === 1) doc = miss[0];
  }
  if (!doc && s.step === 'FIELDS') doc = docOf(sk, currentField(s)?.where?.doc);
  // "Is there an alternative to the Aadhaar?": the paper's own kind, named with words that ask for something else, is not
  // "will the Aadhaar do?" but what can be brought in its place.
  if (kind && doc && kind === ownKind(doc) && asksForOther(i.text ?? '')) return { doc };
  return { doc, kind };
}

/**
 * A kind of paper from the model is kept only when its words are in the sentence, or when it is the one Mitra just asked
 * about ("Do you have the ration card?" "haan ji"). Otherwise a question asking for something else stays one ("any"), and
 * anything else has no kind: a plain "yes" never brings a passbook nobody mentioned.
 */
export function groundedAlt(s: Session, i: Interp): Interp {
  if (!i.alt || i.alt === 'any') return i;
  if (paperKind(i.alt) && (kindsHeard(i.text ?? '', [i.alt]).length > 0 || s.altAsk?.hint === i.alt)) return i;
  const rest: Interp = { ...i };
  delete rest.alt;
  return ASKING.has(i.intent) && asksForOther(i.text ?? '') ? { ...rest, alt: 'any' } : rest;
}

/** Text keys of what can be brought instead of a paper: kb.<paper>.alt, or a form's own (kb.aadhaar.alt_income). */
export const isAltKey = (k: string): boolean => /^kb\.[^.]+\.alt(?:_|$)/.test(k);

/**
 * "I don't have the electricity bill, what else?": a paper said to be missing, with words or a model answer that ask what can
 * be brought instead. Whatever label the sentence got (a question, why, a paper, "don't have"), it is that question about
 * that paper. Null when a kind of paper is named ("I'll bring the ration card instead" says what is brought, and "will a
 * ration card do?" is asked with that kind), or when nothing asks for something else.
 */
export function lackingAsksAlt(sk: Skill, i: Interp): SkillDoc | null {
  if (i.alt && i.alt !== 'any') return null;
  const off = saidLacking(sk, i).map((id) => docOf(sk, id)).filter((d): d is SkillDoc => !!d);
  const d = off.find((x) => !optionalDoc(x)) ?? off[0];
  if (!d) return null;
  const cue = i.alt === 'any' || asksForOther(i.text) || [...(i.sources ?? []), ...(i.extra?.sources ?? [])].some(isAltKey);
  return cue && !kindsHeard(i.text, altsOf(d)).length ? d : null;
}

/**
 * The papers a sentence says are lacking. For a question, only what its own words say ("I don't have the bill, what else?"):
 * a model's paper ids on a question name what it is about, not what the person has or lacks. A statement as labelled.
 */
export function saidLacking(sk: Skill, i: Interp): string[] {
  const words = i.text ? docsFromText(sk, i.text) : {};
  const inWords = Object.keys(words).filter((id) => words[id] === false);
  if (ASKING.has(i.intent)) return inWords;
  return Array.from(new Set([...Object.keys(i.docs ?? {}).filter((id) => i.docs?.[id] === false && docOf(sk, id)), ...inWords]));
}

/**
 * At the papers step, what the same sentence said about papers is kept before the alternatives are offered: the paper they
 * lack is noted as missing (its offer decides what happens to it), and, for a statement, the others as said ("I have the
 * Aadhaar but not the bill"). A question changes nothing but what its words say is lacking: never a paper as had.
 */
export function keepSaidDocs(s: Session, sk: Skill, i: Interp, lacking: SkillDoc | null): void {
  if (ASKING.has(i.intent)) {
    for (const id of saidLacking(sk, i)) if (docOf(sk, id)) setDoc(s, id, false);
  } else {
    for (const [id, v] of Object.entries(i.docs ?? {})) if (docOf(sk, id) && !(v && id === lacking?.id)) setDoc(s, id, v);
  }
  if (lacking) setDoc(s, lacking.id, false);
}

/** The form's paper a "what if I don't have it?" question is about: named by the model, or in its words. */
export function ifLackingDoc(sk: Skill, i: Interp): SkillDoc | null {
  return docOf(sk, i.doc) ?? docOf(sk, Object.keys(i.text ? docsFromText(sk, i.text) : {})[0]) ?? docOf(sk, Object.keys(i.docs ?? {})[0]);
}

/**
 * The answer to "what if I don't have it?": why the paper is needed and what the counter may take in its place (or that
 * nothing is listed), and, for a paper the form cannot be done without, that. An optional paper: it is not required.
 */
export function ifLackingSays(s: Session, sk: Skill, d: SkillDoc): Say[] {
  if (optionalDoc(d)) return [line(s.lang, 'docs.optional', { docs: docIn(s, d.id) })];
  const must = mustHave(sk, d) ? [noFormSay(s, d)] : [];
  return [line(s.lang, d.needKey), line(s.lang, kbKey(d, 'alt')), ...must];
}

/** A kind this paper may be replaced by that the person already brings for another paper (the passport, for the ID). */
export const usedKind = (s: Session, d: SkillDoc): string | undefined => altsOf(d).find((k) => Object.entries(s.alts ?? {}).some(([id, v]) => id !== d.id && v === k));

/** The paper is covered by a kind of paper brought in its place: "Noted: ration card instead of address proof." */
export function cover(s: Session, d: SkillDoc, kind: string): Say {
  s.docs[d.id] = true;
  s.alts = { ...(s.alts ?? {}), [d.id]: kind };
  markSeen(s, d.id);
  if (s.altAsk?.doc === d.id) s.altAsk = null;
  return line(s.lang, 'alt.noted', { alt: kindIn(s.lang, kind), doc: docIn(s, d.id) });
}

/**
 * "I have a ration card instead" during the rule questions, the details or the review: noted in place of that paper. A kind
 * that paper does not take is said to be not on the list, with what is; nothing changes. Null when the sentence brings
 * nothing in place of a paper.
 */
export function insteadElsewhere(s: Session, sk: Skill, i: Interp): Out | null {
  const lang = s.lang;
  const x = altStatement(s, sk, i);
  if (x?.doc && x.listed) {
    const said = [cover(s, x.doc, x.kind)];
    return reply(s, [...said, ...resume(s, said)], 'speaking', { paper: x.doc.id });
  }
  if (x) {
    const d = x.doc;
    const said = [notListedSay(s, x), ...(d ? (altsOf(d).length ? [...reasonSays(s, d), line(lang, 'alt.offer', { alts: altList(lang, d) })] : noneSays(s, d)) : [])];
    return reply(s, [...said, ...resume(s, said)], 'speaking', d ? { paper: d.id, ...(altsOf(d).length ? { alts: d.id } : {}) } : {});
  }
  return null;
}
