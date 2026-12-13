/**
 * The papers step (DOCS): "Do you have these papers?", then the ones missing, what can be brought in their place (offered
 * once, as tiles), and a stop when a paper the form cannot be done without is missing with nothing in its place. Ends by
 * starting the details (fields.ts). Entry: docsStep, and the taps toggleDoc and pickAltTurn (via pickAlt).
 */
import type { Interp, Out, Say, Session, Skill, SkillDoc } from '../types';
import { asksInWords } from '../asking';
import { asksForOther, docsFromText, onlySome, saysAll, saysBoth, saysDone, saysHave, saysHaveAll, saysHaveIt, saysNot, saysOtherPaper, saysWrong, takesBackAnswer } from '../intents';
import { kbKey } from '../kb';
import { allKinds, altsOf, kindLabel, kindsHeard, mustHave, ownKind, papersTaking } from '../papers';
import { paperKind } from '../skills';
import { ASKING, clone, docIn, docName, docOf, IN_FORM_STEPS, kindIn, line, markSeen, optionalDoc, reply, setDoc, skillOf, undecidedDocs } from './core';
import { paperStop } from './view';
import { alsoSay, noneSays, offerAgain, offerSays, promptFor, reasonSays, resume, stopSays } from './prompts';
import { type AltAsked, altStatement, cover, type Instead, notListedSay, usedKind } from './alternatives';
import { startFields } from './fields';

/**
 * An answer at the papers step: to an offer of alternatives, a paper brought instead, papers named or tapped, "I have them
 * all", "only two", or a plain yes or no to the papers question.
 */
export function docsStep(s: Session, sk: Skill, i: Interp): Out {
  const lang = s.lang;
  /** The papers said to be missing, by name: the needed ones, or the optional ones ("that's fine, it is not required"). */
  const lacking = (optional: boolean, only?: string[]): string =>
    sk.documents.filter((d) => s.docs[d.id] === false && optionalDoc(d) === optional && (!only || only.includes(d.id))).map((d) => docIn(s, d.id)).join(', ');
  const askEach = (): Out => {
    const u = undecidedDocs(s);
    if (!u.length) return docsNext(s, sk, []);
    s.docMode = 'each';
    s.docIdx = sk.documents.findIndex((d) => d.id === u[0]);
    return reply(s, promptFor(s));
  };
  const setUndecided = (v: boolean) => {
    for (const id of undecidedDocs(s)) s.docs[id] = v;
  };

  // "Do you have one of these?": the answer to an offer of alternatives.
  if (s.altAsk) {
    const out = offerAnswer(s, sk, i);
    if (out) return out;
  }
  // "I have a ration card instead": noted in place of the paper it stands in for; anything else said about papers is kept too.
  const instead = altStatement(s, sk, i);
  if (instead) return insteadTurn(s, sk, i, instead);
  // "I have the wedding photo", "मेरे पास शादी की फोटो है": something had that is not on the list. Never a yes to every paper:
  // said so, and the papers asked again, with nothing changed.
  const named = Object.keys(i.docs ?? {}).length > 0;
  if (!named && (i.intent === 'unknown' || i.intent === 'yes' || i.intent === 'partial' || i.intent === 'doc') && saysOtherPaper(i.text, sk)) {
    return reply(s, [line(lang, 'docs.not_listed'), ...promptFor(s)], 'confused');
  }
  if (i.intent === 'doc' && i.docs) {
    let said = i.docs;
    // Asked "which papers don't you have?", a paper named with no "not" ("આધાર", "the Aadhaar") is one they lack.
    if (s.docMode === 'which' && !Object.values(said).includes(false) && !saysNot(i.text)) said = Object.fromEntries(Object.keys(said).map((id) => [id, false]));
    const before = { ...s.docs };
    for (const [id, v] of Object.entries(said)) if (docOf(sk, id)) setDoc(s, id, v);
    // An optional paper said to be missing just now: "that's fine, it is not required".
    const spare = lacking(true, Object.keys(said));
    const lead = spare ? [line(lang, 'docs.optional', { docs: spare })] : [];
    const now = sk.documents.filter((d) => said[d.id] === false && before[d.id] !== false && !optionalDoc(d));
    // A paper the form cannot be done without, with nothing listed in its place: the form stops there, at once.
    const stop = now.find((d) => mustHave(sk, d) && !altsOf(d).length);
    if (stop) return stopAt(s, stop, lead);
    // One paper just said to be missing: what can be brought in its place. Several: noted; the person can ask about
    // any. One of them a paper the form cannot be done without: its alternatives are offered first (the others noted).
    if (now.length === 1) return offerMissing(s, sk, now[0], lead);
    const noted = (ds: SkillDoc[]): Say[] => {
      for (const d of ds) markSeen(s, d.id);
      return ds.length ? [line(lang, 'docs.noted', { missing: ds.map((d) => docIn(s, d.id)).join(', ') })] : [];
    };
    const must = now.find((d) => mustHave(sk, d));
    if (must) return offerMissing(s, sk, must, [...noted(now.filter((d) => !mustHave(sk, d))), ...lead]);
    if (now.length > 1 && undecidedDocs(s).length) return docsNext(s, sk, [...noted(now), ...lead]);
    return docsNext(s, sk, lead);
  }
  // "Yes, I have all of them", "હા, બધા છે", "सब हैं": every paper still open is there, whatever label the sentence got (a
  // model has called it "partial", which asked "which do you not have?" again and again).
  if ((i.intent === 'partial' || i.intent === 'yes' || i.intent === 'unknown') && saysHaveAll(i.text, sk.documents.length)) {
    setUndecided(true);
    return docsNext(s, sk, []);
  }
  // "Only two" is never "I have them all", whatever label the sentence got: ask which ones are missing.
  if (i.intent === 'partial' || onlySome(i.text, sk.documents.length)) {
    s.docMode = 'which';
    return reply(s, promptFor(s));
  }
  // Asked "which of these papers do you not have?", before any paper is named or tapped: "all", "બધા", "सब", "all of them"
  // mean every needed paper is missing, never "you have everything" ("I have all of them" still means none is). A bare
  // "yes" or a closer ("that's all", "bas", "બસ આટલું") names none: the question is asked again. Once a paper has been
  // named or tapped, all of these keep their old meaning: done, only those are missing and the rest are there.
  const done = saysDone(i.text);
  if (s.docMode === 'which' && (i.intent === 'yes' || (i.intent === 'unknown' && done))) {
    const fresh = !Object.keys(s.docs).length;
    if (fresh && !done && saysAll(i.text) && !saysHave(i.text)) {
      const docs = Object.fromEntries(undecidedDocs(s).filter((id) => !optionalDoc(docOf(sk, id)!)).map((id) => [id, false]));
      if (Object.keys(docs).length) return docsStep(s, sk, { ...i, intent: 'doc', docs });
    }
    if (fresh && (done || !saysAll(i.text))) return reply(s, promptFor(s));
    if (done) {
      setUndecided(true);
      return docsNext(s, sk, []);
    }
  }
  const yes = i.intent === 'yes';
  const no = i.intent === 'no' || i.intent === 'dont_have';
  if (!yes && !no) return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');

  if (s.docMode === 'each') {
    const d = sk.documents[s.docIdx];
    if (d) setDoc(s, d.id, yes);
    // "No" to a needed paper: what can be brought in its place. "No" to an optional one: the next paper.
    if (d && !yes && !optionalDoc(d)) return offerMissing(s, sk, d, []);
    return docsNext(s, sk, []);
  }
  if (yes) {
    setUndecided(true);
    return docsNext(s, sk, []);
  }
  // "No" to all, to "which are missing" or to "the rest": go through what is still open, one by one.
  if (s.docMode === 'all' && Object.keys(s.docs).length === 0) {
    s.docMode = 'which';
    return reply(s, promptFor(s));
  }
  return askEach();
}

/**
 * The answer to "Do you have one of these?" (or "Do you have the ration card?", "Which one do you have?"): one of them by
 * name, or a "yes" when there is only one it can be, covers the paper; "yes" to several asks which; "no" puts the paper on
 * the checklist, with one line on where to get it, and the papers step goes on. The paper itself said to be there after
 * all is noted as there. Null for anything else, which is handled as usual.
 */
function offerAnswer(s: Session, sk: Skill, i: Interp): Out | null {
  const lang = s.lang;
  const ask = s.altAsk!;
  const d = docOf(sk, ask.doc);
  if (!d) {
    s.altAsk = null;
    return null;
  }
  const alts = altsOf(d);
  const no = i.intent === 'no' || i.intent === 'dont_have' || i.docs?.[d.id] === false;
  const heard = no || saysNot(i.text) ? [] : kindsHeard(i.text, alts).sort((a, b) => a.at - b.at);
  const chosen = i.alt && alts.includes(i.alt) ? i.alt : heard[0]?.kind.id;
  if (chosen) {
    for (const [id, v] of Object.entries(i.docs ?? {})) if (id !== d.id && docOf(sk, id)) setDoc(s, id, v);
    return coverWith(s, sk, d, chosen, i.text);
  }
  // The paper itself after all ("I found the light bill"): only when the words name it, not a model's "every paper is there".
  if (i.docs?.[d.id] === true && docsFromText(sk, i.text)[d.id] === true) {
    for (const [id, v] of Object.entries(i.docs)) if (docOf(sk, id)) setDoc(s, id, v);
    s.altAsk = null;
    return docsNext(s, sk, []);
  }
  // A kind that is not on the list ("I have a PAN card"): said so, and the offer asked again.
  const other = i.alt && i.alt !== 'any' && paperKind(i.alt) ? i.alt : no ? undefined : kindsHeard(i.text, allKinds()).find((h) => ownKind(d) !== h.kind.id)?.kind.id;
  if (other && !alts.includes(other) && !ASKING.has(i.intent)) {
    return reply(s, [line(lang, 'alt.not_listed', { alt: kindLabel(lang, other), doc: docIn(s, d.id) }), ...offerAgain(s)], 'speaking', { paper: d.id });
  }
  // "Yes, I have all the papers" while this offer waits: the other papers are noted as there, and the offer stays open.
  if ((i.intent === 'yes' || i.intent === 'doc') && !no && saysAll(i.text)) {
    const rest = undecidedDocs(s).filter((id) => id !== d.id);
    for (const id of rest) setDoc(s, id, true);
    return reply(s, rest.length ? [line(lang, 'alt.rest_noted'), ...offerAgain(s)] : offerSays(s, d), 'speaking', { paper: d.id });
  }
  if (i.intent === 'yes') {
    const one = ask.hint && alts.includes(ask.hint) ? ask.hint : alts.length === 1 ? alts[0] : null;
    if (one) return coverWith(s, sk, d, one, i.text);
    s.altAsk = { doc: d.id, which: true };
    return reply(s, [line(lang, 'alt.which')], 'speaking', { paper: d.id });
  }
  if (no) {
    // "No" to the one kind asked about: the others, if there are any.
    if (ask.hint && !ask.which && alts.some((a) => a !== ask.hint)) {
      s.altAsk = { doc: d.id };
      return reply(s, offerSays(s, d), 'speaking', { paper: d.id });
    }
    s.altAsk = null;
    for (const [id, v] of Object.entries(i.docs ?? {})) if (id !== d.id && docOf(sk, id)) setDoc(s, id, v);
    // Offered after a question only ("any other option for the bill?"): "no" says nothing about the paper itself.
    if (s.docs[d.id] !== false && i.docs?.[d.id] !== false && i.intent !== 'dont_have') return docsNext(s, sk, []);
    setDoc(s, d.id, false);
    // None of what is listed either, for a paper a question reads from: the form cannot be done without it.
    if (mustHave(sk, d)) return stopAt(s, d, []);
    return docsNext(s, sk, [missingSay(s, d), line(lang, kbKey(d, 'where'))]);
  }
  // Other papers named in the meantime ("and I have the PAN"): kept, and the offer asked again.
  if (i.intent === 'doc' && i.docs) {
    const instead = altStatement(s, sk, i);
    for (const [id, v] of Object.entries(i.docs)) if (id !== d.id && docOf(sk, id)) setDoc(s, id, v);
    const said = instead?.doc && instead.listed && instead.doc.id !== d.id ? [cover(s, instead.doc, instead.kind)] : [];
    return reply(s, [...said, ...offerAgain(s)], 'speaking', { paper: d.id });
  }
  return reply(s, [line(lang, 'yesno.unclear'), ...offerSays(s, d)], 'confused', { paper: d.id });
}

/**
 * The papers step goes on: an offer still waiting for its answer is asked again; else the papers not yet answered are asked,
 * or the papers step ends (finishDocs).
 */
function docsNext(s: Session, sk: Skill, lead: Say[]): Out {
  // An offer still waiting for its answer (a tile tapped for another paper meanwhile): asked again.
  const waiting = s.altAsk ? docOf(sk, s.altAsk.doc) : null;
  if (waiting && s.docs[waiting.id] !== true) return reply(s, [...lead, ...(lead.length ? offerAgain(s) : offerSays(s, waiting))], 'speaking', { paper: waiting.id });
  s.altAsk = null;
  const left = undecidedDocs(s);
  if (left.length) {
    if (s.docMode === 'each') s.docIdx = sk.documents.findIndex((d) => d.id === left[0]);
    // "And the other papers?" only once some paper has been answered; before that the papers question as it was.
    else if (Object.keys(s.docs).length) s.docMode = 'rest';
    return reply(s, [...lead, ...promptFor(s)]);
  }
  return finishDocs(s, sk, lead);
}

/**
 * The papers step ends: the missing papers not named yet at this step ("Missing: …. I'll note it on your checklist."), the
 * checklist said once, or the optional ones ("that's fine, it is not required"), or "You have everything", and the details
 * start.
 */
function finishDocs(s: Session, sk: Skill, said: Say[]): Out {
  const lang = s.lang;
  // A paper the form cannot be done without, still missing (a tile tapped, several said at once): what can be brought in its
  // place, if that was not offered yet; else the form stops there. Its questions are never asked.
  const must = sk.documents.filter((d) => s.docs[d.id] === false && mustHave(sk, d));
  const toOffer = must.find((d) => altsOf(d).length && !s.altSeen?.includes(d.id));
  if (toOffer) return offerMissing(s, sk, toOffer, said);
  const stop = must.find((d) => !altsOf(d).length) ?? must[0];
  if (stop) return stopAt(s, stop, said);
  const missing = sk.documents.filter((d) => s.docs[d.id] === false && !optionalDoc(d));
  const spare = sk.documents.filter((d) => s.docs[d.id] === false && optionalDoc(d));
  const unsaid = missing.filter((d) => !s.altSeen?.includes(d.id));
  const names = (ds: SkillDoc[]) => ds.map((d) => docName(s, d.id)).join(', ');
  let close: Say[];
  if (!missing.length) close = [spare.length ? line(lang, 'docs.optional_ok', { docs: spare.map((d) => docIn(s, d.id)).join(', ') }) : line(lang, 'docs.all')];
  else if (!unsaid.length) close = [line(lang, s.listSaid ? 'docs.go_on' : 'docs.on_list')];
  else if (s.listSaid) close = [line(lang, 'docs.noted', { missing: unsaid.map((d) => docIn(s, d.id)).join(', ') }), line(lang, 'docs.go_on')];
  else close = [line(lang, 'docs.missing', { missing: names(unsaid) })];
  if (missing.length) s.listSaid = true;
  for (const d of missing) markSeen(s, d.id);
  const before = close[0].key === 'docs.optional_ok' ? said.filter((x) => x.key !== 'docs.optional') : said;
  return reply(s, [...before, ...close, ...startFields(s)], missing.length ? 'speaking' : 'happy');
}

/**
 * One paper has just been said to be missing: why it is needed, what can be brought in its place, in one short line, and
 * "Do you have one of these?"; with nothing listed, why it is needed and that nothing else is listed, it goes on the
 * checklist, and the papers step goes on. An optional paper is only "that's fine, it is not required".
 */
function offerMissing(s: Session, sk: Skill, d: SkillDoc, lead: Say[]): Out {
  markSeen(s, d.id);
  if (optionalDoc(d)) return docsNext(s, sk, [...lead, line(s.lang, 'docs.optional', { docs: docIn(s, d.id) })]);
  if (altsOf(d).length) {
    // A kind they already bring for another paper: asked once whether it serves this one too, not offered again.
    const used = usedKind(s, d);
    s.altAsk = used ? { doc: d.id, hint: used, also: true } : { doc: d.id };
    return reply(s, [...lead, ...offerSays(s, d)], 'speaking', { paper: d.id });
  }
  // Nothing listed in its place for a paper a question reads from: the form cannot be done without it.
  if (mustHave(sk, d)) return stopAt(s, d, lead);
  s.altAsk = null;
  // Nothing listed in its place: why it is needed, then "nothing else is listed, so it goes on your checklist" the first time
  // at this papers step ("Noted: you don't have …" after that). "Where do I get it?" and "what else?" say the rest when asked.
  const none = s.listSaid ? [line(s.lang, 'alt.none'), line(s.lang, 'docs.noted', { missing: docIn(s, d.id) })] : [line(s.lang, 'alt.none_list')];
  s.listSaid = true;
  return docsNext(s, sk, [...lead, ...reasonSays(s, d), ...none]);
}

/**
 * One paper the person does not have, after its offer: "Okay, the Aadhaar goes on your checklist" the first time at this
 * papers step, and only "Noted: you don't have …" after that.
 */
function missingSay(s: Session, d: SkillDoc): Say {
  markSeen(s, d.id);
  if (s.listSaid) return line(s.lang, 'docs.noted', { missing: docIn(s, d.id) });
  s.listSaid = true;
  return line(s.lang, 'alt.missing', { doc: docIn(s, d.id) });
}

/**
 * A kind of paper said for one paper ("yes, the passport"): it covers that paper; with "both" ("the passport, for both")
 * also every other paper that takes it and is not there; else, when another paper said to be missing takes it too, the
 * person is asked once whether it serves that one as well. Then the papers step goes on.
 */
function coverWith(s: Session, sk: Skill, d: SkillDoc, kind: string, text: string, lead: Say[] = []): Out {
  const said = [...lead, cover(s, d, kind)];
  const others = papersTaking(sk, kind).filter((x) => x.id !== d.id && s.docs[x.id] !== true && !optionalDoc(x));
  if (others.length && saysBoth(text)) return docsNext(s, sk, [...said, ...others.map((x) => cover(s, x, kind))]);
  // Not while another paper's offer is waiting: that one is answered first.
  const next = others.find((x) => s.docs[x.id] === false);
  if (next && (!s.altAsk || s.altAsk.doc === next.id)) {
    s.altAsk = { doc: next.id, hint: kind, also: true };
    return reply(s, [...said, alsoSay(s, next, kind)], 'speaking', { paper: next.id });
  }
  return docsNext(s, sk, said);
}

/**
 * A kind of paper said as brought in place of one, at the papers step: a listed one covers the paper; one that is not listed
 * is said to be not on the list, the paper it replaces is noted as missing (never as had), and what is listed is offered, or,
 * with nothing listed, that is said with where to get the paper. Other papers said in the same sentence are kept.
 */
function insteadTurn(s: Session, sk: Skill, i: Interp, x: Instead): Out {
  for (const [id, v] of Object.entries(i.docs ?? {})) if (docOf(sk, id) && !x.targets.includes(id)) setDoc(s, id, v);
  if (x.doc && x.listed) return coverWith(s, sk, x.doc, x.kind, i.text);
  const lead = [notListedSay(s, x)];
  if (!x.doc) return reply(s, [...lead, ...promptFor(s)]);
  for (const id of x.targets) setDoc(s, id, false);
  return offerMissing(s, sk, x.doc, lead);
}

/**
 * A question about what can be brought instead. At the papers step: the alternatives, shown and offered ("Do you have one of
 * these?"), or, with none listed, that said plainly with where to get the paper, and the paper goes on the checklist. At a
 * rule question, a detail or the review: the answer, then the waiting question; the screen shows the alternatives to tap.
 * Null when there is nothing to say about one paper here (the usual answer is given).
 */
export function altTurn(s: Session, sk: Skill, a: AltAsked): Out | null {
  const lang = s.lang;
  const d = a.doc;
  if (!d) {
    // A kind none of this form's papers takes ("पासबुक चलेगी?" for the marriage form): said so, and nothing changes.
    if (a.kind) {
      const said = [line(lang, 'alt.not_taken', { alt: kindLabel(lang, a.kind) })];
      return reply(s, [...said, ...resume(s, said)]);
    }
    if (s.step !== 'DOCS') return null;
    s.altAsk = null;
    s.docMode = 'which';
    return reply(s, [line(lang, 'docs.which')]);
  }
  const alts = altsOf(d);
  const resumed = (said: Say[], shows = false): Out =>
    reply(s, [...said, ...resume(s, said).filter((r) => !said.some((x) => x.key === r.key))], 'speaking', { paper: s.altAsk?.doc ?? d.id, ...(shows ? { alts: d.id } : {}) });
  // The paper's own kind is the paper: what it is.
  if (a.kind && a.kind === ownKind(d) && !alts.includes(a.kind)) return resumed([line(lang, kbKey(d, 'what'))]);
  const listed = a.kind && alts.includes(a.kind) ? a.kind : undefined;
  const notListed = a.kind && !listed ? [line(lang, 'alt.not_listed', { alt: kindLabel(lang, a.kind), doc: docIn(s, d.id) })] : [];
  if (s.step === 'DOCS' && !optionalDoc(d)) {
    if (a.lacking) markSeen(s, d.id);
    // Asked, so always said in full: what the paper's own text says can be brought instead.
    if (alts.length) {
      s.altAsk = { doc: d.id, ...(listed ? { hint: listed } : {}) };
      return reply(s, [...notListed, ...offerSays(s, d, true)], 'speaking', { paper: d.id });
    }
    s.altAsk = null;
    // Asked only ("is there an alternative to the Aadhaar?"): the answer, and nothing changes.
    if (!a.lacking) return resumed([...notListed, ...noneSays(s, d, true)]);
    if (mustHave(sk, d)) return stopAt(s, d, [...notListed, ...noneSays(s, d, true)]);
    setDoc(s, d.id, false);
    return docsNext(s, sk, [...notListed, ...noneSays(s, d, true), missingSay(s, d)]);
  }
  if (listed) return resumed([line(lang, 'alt.listed', { alt: kindIn(lang, listed), doc: docIn(s, d.id) })], true);
  // Elsewhere, or an optional paper: why it is needed, then the paper's own text (what may be brought, or that nothing is).
  return resumed([...notListed, ...(alts.length || optionalDoc(d) ? [...reasonSays(s, d), line(lang, kbKey(d, 'alt'))] : noneSays(s, d, true))], alts.length > 0);
}

/**
 * A paper the form cannot be done without is missing, and nothing can be brought in its place: why it is needed (unless just
 * said), that the form cannot be filled without it, and the desk helper. The form stops (paperStop).
 */
function stopAt(s: Session, d: SkillDoc, lead: Say[]): Out {
  setDoc(s, d.id, false);
  markSeen(s, d.id);
  s.altAsk = null;
  s.blocked = true;
  const reason = lead.some((x) => x.key === d.needKey) ? [] : reasonSays(s, d);
  return reply(s, [...lead, ...reason, ...stopSays(s, d, true)], 'confused');
}

/**
 * Stopped at a paper (paperStop): "I have it after all", "I found the old certificate", or the card's button (a "doc" turn
 * naming it, with no words) brings the paper back, and the papers step goes on; so does a paper listed in its place, said or
 * tapped. "Go back" or "I said it wrong" asks about the paper again. Other papers named meanwhile are noted, and the stop
 * stays. Null for anything else: the helper, questions, repeat and the rest are handled as at a failed rule check.
 */
export function stopTurn(s: Session, sk: Skill, d: SkillDoc, i: Interp): Out | null {
  const lang = s.lang;
  const text = i.text ?? '';
  const words = text ? docsFromText(sk, text) : {};
  const others = Object.entries({ ...(i.docs ?? {}), ...words }).filter(([id]) => id !== d.id && docOf(sk, id));
  const noOther = !Object.keys(words).some((id) => id !== d.id);
  // Never a question ("ફી કેટલી છે?" has the same "છે" as "મારી પાસે છે").
  const asks = ASKING.has(i.intent) || (!!text && asksInWords(text));
  const have = !asks && !saysNot(text) && (words[d.id] === true || (i.docs?.[d.id] === true && (!text || saysHaveIt(text))) || (noOther && i.intent !== 'no' && saysHaveIt(text)));
  const heard = saysNot(text) || ASKING.has(i.intent) ? [] : kindsHeard(text, altsOf(d)).sort((a, b) => a.at - b.at);
  const kind = i.alt && altsOf(d).includes(i.alt) && !ASKING.has(i.intent) ? i.alt : heard[0]?.kind.id;
  const resumeDocs = () => {
    s.blocked = false;
    for (const [id, v] of others) setDoc(s, id, v);
  };
  if (kind) {
    resumeDocs();
    return coverWith(s, sk, d, kind, text);
  }
  if (have) {
    resumeDocs();
    setDoc(s, d.id, true);
    s.altSeen = s.altSeen?.filter((x) => x !== d.id);
    return docsNext(s, sk, [line(lang, 'stop.found', { doc: docIn(s, d.id) })]);
  }
  if (i.intent === 'back' || i.intent === 'change' || saysWrong(text) || takesBackAnswer(text)) {
    s.blocked = false;
    delete s.docs[d.id];
    s.altSeen = s.altSeen?.filter((x) => x !== d.id);
    s.docMode = 'each';
    s.docIdx = sk.documents.findIndex((x) => x.id === d.id);
    return reply(s, [line(lang, 'gate.again'), ...promptFor(s)]);
  }
  // "Is there anything else I can bring?": the paper's own text on what is listed in its place, and the options.
  if ((i.alt === 'any' || asksForOther(text)) && !others.length) return reply(s, [line(lang, kbKey(d, 'alt')), line(lang, 'stop.options')]);
  // A paper brought in place of another one, or other papers named: noted, and the stop stays.
  const x = altStatement(s, sk, i);
  if (x?.doc && x.listed && x.doc.id !== d.id) return reply(s, [cover(s, x.doc, x.kind), line(lang, 'stop.options')]);
  if (x && !x.listed) return reply(s, [notListedSay(s, x), line(lang, 'stop.options')], 'confused');
  if (others.length && (i.intent === 'doc' || i.intent === 'dont_have')) {
    for (const [id, v] of others) setDoc(s, id, v);
    return reply(s, [line(lang, 'stop.options')]);
  }
  return null;
}

/**
 * A tap on a paper tile: unknown -> missing -> have -> missing. Quiet: it changes the screen and says nothing. A tile that
 * shows what is brought in the paper's place ("Ration card, instead of address proof") is ticked, so a tap is "not this
 * after all": the paper goes to missing and what was noted in its place is dropped (the tile shows the paper itself again,
 * with its cross, and the closing line names it as missing); a second tap marks the paper itself as there.
 */
export function toggleDoc(s0: Session, id: string): Session {
  const sk = skillOf(s0);
  // Stopped at a paper (paperStop): the tiles are hidden; "I have it after all" is said or tapped on the stop's card.
  if (s0.step !== 'DOCS' || s0.blocked || !sk || !sk.documents.some((d) => d.id === id)) return s0;
  const s = clone(s0);
  // The screen changed since the last reply: the next offer gives the paper's reason again.
  delete s.reasonSaid;
  // Noted with something in its place, the paper was never said to be missing: the closing line names it.
  if (s.alts?.[id]) s.altSeen = s.altSeen?.filter((x) => x !== id);
  setDoc(s, id, s.docs[id] === false);
  // The paper itself is there: an offer of alternatives for it is over, and it is offered again if it goes missing later.
  if (s.docs[id]) {
    s.altSeen = s.altSeen?.filter((x) => x !== id);
    if (s.altAsk?.doc === id) s.altAsk = null;
  }
  return s;
}

/** The turn of a tap on an alternative's tile (pickAlt in step.ts): the paper is covered by that kind of paper. */
export function pickAltTurn(s0: Session, docId: string, kind: string): Out {
  const s = clone(s0);
  const sk = skillOf(s);
  const d = docOf(sk, docId);
  if (!sk || !d || !altsOf(d).includes(kind) || !IN_FORM_STEPS.has(s.step)) return reply(s, [], 'idle');
  if (s.step === 'DOCS') {
    // Stopped at this paper: what is brought in its place ends the stop, and the papers step goes on.
    const stopped = paperStop(s);
    if (stopped && stopped.id !== d.id) return reply(s, [cover(s, d, kind), line(s.lang, 'stop.options')], 'speaking');
    s.blocked = false;
    return coverWith(s, sk, d, kind, '');
  }
  const said = [cover(s, d, kind)];
  if (s.blocked) return reply(s, said, 'speaking', { paper: d.id });
  return reply(s, [...said, ...resume(s, said)], 'speaking', { paper: d.id });
}
