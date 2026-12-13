/**
 * The conversation engine: the one place where conversation state changes. A form moves through the steps
 * WELCOME → REQUEST (is this the form?) → GATES (rule questions) → DOCS (papers) → FIELDS (details) → REVIEW → PRINT.
 *
 * Entry points: step() for a sentence (its label arrives as an Interp, from the offline rules or a model), and the taps
 * toggleDoc, pickAlt, pickNamePart, helperDone and reopenReview. Each one clones the session, then mutates the copy.
 * The rest of the exports are selectors the screens read (promptFor, progress, checklist, ...); they change nothing.
 *
 * step() runs one turn, then four passes over its reply, in this order:
 *   turn → withAck (the model's "Got it") → withQuestion (a question asked along with the answer)
 *        → withAlts (which paper's alternatives the screen shows) → withReason (remember a paper's reason was said).
 *
 * Short names: s / s0 Session (s0 is the one passed in, s its clone), i / i0 Interp, sk Skill, f a field, d a paper.
 * reply() builds an Out; line() builds one Say from an i18n key.
 */
import type { Answer, EditReturn, FaqId, Interp, Lang, Mood, NameSpot, Out, Say, Session, Skill, SkillDoc, SkillField, Step } from './types';
import { t } from './i18n';
import { catalogueEntry, getSkill, matchSkill, MAX_FORM_CHOICES, officeKey, paperKind, pickFromChoices, READY_SKILLS, routeRequest } from './skills';
import { formatDate, groupIndian, nameForms, parseByType, type Parsed } from './parsers';
import { spellLetters, toGujarati, toLatin } from './speller';
import { asksInWords, faqSays, faqTopic, isCheckIn, matchFaq, saidAsWritten } from './faq';
import { aboutHearing, checkIn } from './checkin';
import { askKindOf, asksForOther, asksIfLacking, changeCue, docsFromText, insteadOf, saysAll, saysBoth, saysDone, saysHave, saysHaveAll, saysHaveIt, saysInstead, keepsAsIs, matchField, onlySome, saysNot, saysOnlyNo, saysWrong, stripChangeWords, stripPolarity, takesBackAnswer, plainYesNo, saysDontKnow, offTopic, saysOtherPaper } from './intents';
import { ASK_BELOW, FLAG_BELOW, LLM_ACK, TRIES_BEFORE_TYPING } from './thresholds';
import { isAckId } from './llm';
import { correctDate, correctName, meansWholeName, nameWords, spellWord, type NameCorrection, type NameValue, type NameWord } from './corrections';
import { groundedIn } from './grounding';
import { KB_EXTRA, kbKey, kbMatch } from './kb';
import { allKinds, altsOf, choiceAsk, fieldSource, formAlts, inline, kindLabel, kindsHeard, mustHave, ownKind, papersTaking, paperStates, proofOf } from './papers';

export function newSession(lang: Lang): Session {
  return {
    lang,
    step: 'WELCOME',
    skillId: null,
    gateIdx: 0,
    blocked: false,
    docMode: 'all',
    docIdx: 0,
    docs: {},
    fieldIdx: 0,
    awaiting: 'value',
    pending: null,
    pendingLatin: null,
    pendingLocal: null,
    prefill: {},
    answers: {},
    retries: 0,
  };
}

/** The intents that ask something: a question, or "why?", "what is it?", "where do I find it?". */
const ASKING = new Set(['question', 'why', 'what', 'where']);

/**
 * The steps of a form once it is chosen and before it is sent. There a question can be about one of its papers, a paper's
 * alternative tile can be tapped, and asking for another form makes Mitra offer to switch.
 */
const IN_FORM_STEPS = new Set<Step>(['GATES', 'DOCS', 'FIELDS', 'REVIEW']);

/** The progress bar has one stage per rule question and per field, plus one for the papers step and one for the review. */
const PAPERS_STAGE = 1;
const REVIEW_STAGE = 1;

/** How many ready forms the welcome line names as examples; the rest are on the list on screen. */
const SPOKEN_EXAMPLE_FORMS = 2;

/** A free-text answer with this many words left, once the change words are gone, is an answer, not a change. */
const LONG_ANSWER_WORDS = 4;

/** Every QR code says the form is a sample, as the printout's watermark does. */
const QR_SAMPLE_MARK = 'true';

const clone = (s: Session): Session => JSON.parse(JSON.stringify(s)) as Session;

/** Holds a value until the person confirms it: the value as said, and a name's Latin and Gujarati spellings. */
function holdPending(s: Session, v: { value: string; latin?: string | null; local?: string | null }): void {
  s.pending = v.value;
  s.pendingLatin = v.latin ?? null;
  s.pendingLocal = v.local ?? null;
}

/** Drops the value waiting for a yes, with its spellings. */
function clearPending(s: Session): void {
  s.pending = null;
  s.pendingLatin = null;
  s.pendingLocal = null;
}

/** One sentence from i18n/ by key. A line with no values filled in is fixed: its audio can be kept for the next person. */
const line = (lang: Lang, key: string, vars?: Record<string, string | number>, focus?: string): Say => ({
  key,
  text: t(lang, key, vars),
  fixed: !vars,
  focus,
});

export function skillOf(s: Session): Skill | null {
  return getSkill(s.skillId);
}

export function currentField(s: Session): SkillField | null {
  const sk = skillOf(s);
  return sk ? sk.fields[s.fieldIdx] ?? null : null;
}

/** What the screen and the voice show for a stored value. */
export interface ValueView {
  display: string;
  spoken: string;
  parts: string[];
  /** Names: the Gujarati and English spellings, shown on two lines. */
  names?: { local: string; latin: string };
}

type ValueLike = Pick<Answer, 'value'> & { latin?: string | null; local?: string | null };

export function describeValue(s: Session, field: SkillField, v: ValueLike): ValueView {
  const lang = s.lang;
  const value = v.value;
  // A private number never goes into what Mitra says (Say.text may be sent to a voice service): only its last four digits.
  if (field.sensitive) {
    const tail = value.replace(/\D/g, '').slice(-4).split('').join(' ');
    return { display: value, spoken: t(lang, 'privacy.ending', { digits: tail }), parts: [value] };
  }
  switch (field.type) {
    case 'regno': {
      const [letter, year, serial] = value.split('/');
      return { display: value, spoken: `${letter}, ${year}, ${Array.from(serial ?? '').join(' ')}`, parts: [letter, year, serial].filter(Boolean) as string[] };
    }
    case 'date': {
      const d = formatDate(value, lang);
      return { display: d, spoken: d, parts: [] };
    }
    case 'amount': {
      const g = groupIndian(value);
      return { display: `₹ ${g}`, spoken: `${g} ${t(lang, 'unit.rupees')}`, parts: [`₹ ${g}`] };
    }
    case 'text': {
      // A free text typed or heard in lower case ("scholarship", "birth") starts with a capital, as the other values do.
      const shown = /^[a-z]/.test(value) ? value.charAt(0).toUpperCase() + value.slice(1) : value;
      return { display: shown, spoken: shown, parts: [shown] };
    }
    case 'digits': {
      // Read in groups of four, digit by digit, so a long number is easy to check by ear and by eye.
      const groups = value.match(/.{1,4}/g) ?? [value];
      return { display: groups.join(' '), spoken: groups.map((g) => Array.from(g).join(' ')).join(', '), parts: groups };
    }
    case 'person_name':
    default: {
      // A name (and any type a pack might add): both spellings, from the stored ones or made from the value.
      const forms = v.latin && v.local ? { latin: v.latin, local: v.local } : nameForms(value);
      const same = forms.latin.toLowerCase() === forms.local.toLowerCase();
      return { display: same ? forms.local : `${forms.local}\n${forms.latin}`, spoken: value, parts: [], names: forms };
    }
  }
}

/** What Mitra says for a stored value, in the review's rows: empty when the field was skipped or has no value. */
function spokenValue(s: Session, field: SkillField): string {
  const a = s.answers[field.id];
  if (!a || a.skipped || !a.value) return '';
  return describeValue(s, field, a).spoken;
}

/** Compact on-screen text for a stored value (summary list). Names show both spellings. */
export function rowDisplay(s: Session, field: SkillField): string {
  const a = s.answers[field.id];
  if (!a || a.skipped || !a.value) return '';
  return describeValue(s, field, a).display.replace(/\n/g, ' · ');
}

/** A paper the form asks for only if the person has it (`"required": false`): never "missing". */
const optionalDoc = (d: SkillDoc): boolean => d.required === false;

/** The papers the form needs that the person said they do not have. An optional paper is never missing. */
export function missingDocs(s: Session): string[] {
  const sk = skillOf(s);
  return sk ? sk.documents.filter((d) => s.docs[d.id] === false && !optionalDoc(d)).map((d) => d.id) : [];
}

export function missingFields(s: Session): string[] {
  const sk = skillOf(s);
  if (!sk) return [];
  return sk.fields.filter((f) => !s.answers[f.id] || !s.answers[f.id].confirmed).map((f) => f.id);
}

/** Total and current position for the progress bar. */
export function progress(s: Session): { n: number; total: number } {
  const sk = skillOf(s);
  const gates = sk?.gates.length ?? 0;
  const fields = sk?.fields.length ?? 0;
  const total = gates + PAPERS_STAGE + fields + REVIEW_STAGE;
  let n = 0;
  if (s.step === 'WELCOME' || s.step === 'REQUEST') n = 0;
  else if (s.step === 'GATES') n = s.gateIdx;
  else if (s.step === 'DOCS') n = gates;
  else if (s.step === 'FIELDS') n = gates + PAPERS_STAGE + s.fieldIdx;
  else n = total;
  return { n, total };
}

export function expectsYesNo(s: Session): boolean {
  // Stopped at a failed rule check, Mitra has just offered the desk helper: a "yes" takes the offer.
  if (s.blocked) return true;
  // Mitra has offered to switch to another form.
  if (s.switchTo) return true;
  if (s.step === 'REQUEST' || s.step === 'GATES' || s.step === 'DOCS' || s.step === 'REVIEW') return true;
  if (s.step === 'FIELDS' && s.awaiting === 'confirm') return true;
  return false;
}

/** Mitra keeps listening after a failed rule check too, so "go back", "why" or "help" can be said. */
export function expectsInput(s: Session): boolean {
  return s.step !== 'PRINT';
}

/** After a second failed try at a field (unclear, or an unsure value turned down twice), the screen offers typing and the desk helper. */
export function offersTyping(s: Session): boolean {
  const f = currentField(s);
  if (s.step !== 'FIELDS' || !f || s.awaiting !== 'value') return false;
  return s.retries >= TRIES_BEFORE_TYPING || (s.unsure?.field === f.id && s.unsure.misses >= TRIES_BEFORE_TYPING);
}

/** The rule question the person did not pass, while they are stopped at it. */
export function failedGate(s: Session): Skill['gates'][number] | null {
  return s.blocked && s.step === 'GATES' ? skillOf(s)?.gates[s.gateIdx] ?? null : null;
}

/**
 * A failed rule check is never a dead end: the pack's own text explains the rule and ends with "the counter decides",
 * then Mitra offers the desk helper and a way back ("change my answer"). It never gives a verdict. The first time, Mitra
 * also says that the screen goes back to the start by itself: its two-minute countdown starts once these lines are said
 * (components/useGateCountdown.ts). Said again later (repeat, why), that line is left out, as the time left is on screen.
 */
function blockedSays(s: Session, first = false): Say[] {
  const p = paperStop(s);
  if (p) return [line(s.lang, p.needKey), ...stopSays(s, p, first)];
  return [line(s.lang, failedGate(s)?.failKey ?? 'gate.fail'), line(s.lang, 'gate.handoff'), ...(first ? [line(s.lang, 'gate.timer_note')] : [])];
}

/**
 * The paper the form is stopped at, while it is: a paper the form cannot be done without (lib/papers.ts mustHave), said to be
 * missing, with nothing brought in its place (none listed, or every one listed said to be missing too). Its questions are
 * never asked and its picture never shown: the form ends here as at a failed rule check, with the desk helper offered, a way
 * back ("I have it after all") and the countdown to the start.
 */
export function paperStop(s: Session): SkillDoc | null {
  if (!s.blocked || s.step !== 'DOCS') return null;
  const sk = skillOf(s);
  const miss = sk?.documents.filter((d) => s.docs[d.id] === false && mustHave(sk, d)) ?? [];
  return miss.find((d) => !altsOf(d).length) ?? miss[0] ?? null;
}

/**
 * "This form needs proof of the marriage: the wedding card (or a paper listed in its place). Without it the form cannot be
 * filled.", then the desk helper offered with the way back ("if you do have it, say: I have it"), and the first time that
 * the screen goes back to the start by itself.
 */
function stopSays(s: Session, d: SkillDoc, first = false): Say[] {
  return [
    noFormSay(s, d),
    line(s.lang, 'stop.handoff'),
    ...(first ? [line(s.lang, 'gate.timer_note')] : []),
  ];
}

/** "This form needs {proof}: {doc} (or a paper listed in its place). Without it the form cannot be filled." */
const noFormSay = (s: Session, d: SkillDoc): Say =>
  line(s.lang, altsOf(d).length ? 'stop.no_form_alt' : 'stop.no_form', { doc: docIn(s, d.id), proof: proofOf(s.lang, d) });

/** "I speak Gujarati, Hindi or English", one line in each language, each spoken in its own voice. */
function otherLangSays(): Say[] {
  return (['gu', 'hi', 'en'] as Lang[]).map((l) => ({ ...line(l, 'lang.unsupported'), lang: l }));
}

/** After a side remark (the helper, a restart hint): the current question again, or the services at the start. Nothing while stopped at a rule or reviewing. */
function askAgain(s: Session): Say[] {
  if (s.switchTo) return [switchOffer(s)];
  if (s.step === 'WELCOME') return [welcomeOptions(s.lang)];
  return s.blocked || s.step === 'REVIEW' || s.step === 'PRINT' ? [] : promptFor(s);
}

/** Two ready forms as examples; the rest are on the list on screen, so Mitra does not read out every title. */
const servicesList = (lang: Lang) => READY_SKILLS.slice(0, SPOKEN_EXAMPLE_FORMS).map((x) => t(lang, x.titleKey)).join(', ');
const welcomeOptions = (lang: Lang): Say => line(lang, 'welcome.options', { list: servicesList(lang) });
const titleOf = (lang: Lang, id: string): string => t(lang, catalogueEntry(id)?.titleKey ?? getSkill(id)?.titleKey ?? id);
const whichOne = (lang: Lang, ids: string[]): Say => line(lang, 'catalogue.which', { list: ids.map((id) => titleOf(lang, id)).join(', ') });

/** "This one is handled at the ward office, not at the civic centre": for a form another office handles. Nothing otherwise. */
function officeNote(lang: Lang, id: string): Say[] {
  const entry = catalogueEntry(id);
  return entry && entry.office !== 'civic_centre' ? [line(lang, 'catalogue.office_note', { office: t(lang, officeKey(entry.office)) })] : [];
}

function reviewSays(s: Session): Say[] {
  const sk = skillOf(s)!;
  const lang = s.lang;
  const out: Say[] = [line(lang, 'review.intro')];
  for (const f of sk.fields) {
    const v = spokenValue(s, f);
    out.push(line(lang, 'review.row', { label: t(lang, f.labelKey), value: v || t(lang, 'print.empty') }, f.id));
  }
  out.push(line(lang, missingFields(s).length ? 'review.missing' : 'review.done'));
  return out;
}

const docName = (s: Session, id: string): string => {
  const d = skillOf(s)?.documents.find((x) => x.id === id);
  return d ? t(s.lang, d.labelKey) : id;
};
const undecidedDocs = (s: Session): string[] => skillOf(s)?.documents.filter((d) => s.docs[d.id] === undefined).map((d) => d.id) ?? [];
const docOf = (sk: Skill | null, id: string | null | undefined): SkillDoc | null => (id ? sk?.documents.find((d) => d.id === id) ?? null : null);

/* ---------- what can be brought instead of a paper (docs/papers-sources.md, lib/papers.ts) ---------- */

/** A paper's name and a kind's name inside a sentence ("Noted: ration card instead of address proof"). */
const docIn = (s: Session, id: string): string => inline(s.lang, docName(s, id));
const kindIn = (lang: Lang, kind: string): string => inline(lang, kindLabel(lang, kind));

/** The kinds listed in place of a paper, for one sentence: "voter ID, passport or ration card". */
function altList(lang: Lang, d: SkillDoc): string {
  const names = altsOf(d).map((k) => kindIn(lang, k));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t(lang, 'alt.or')} ${names[names.length - 1]}` : names[0] ?? '';
}

/**
 * Why the form asks for this paper, in one sentence that names the requirement it meets ("The electricity bill is asked for
 * as proof of your address."): said first whenever what can be brought in its place is offered, or that nothing is listed.
 * Not when it was just said (Session.reasonSaid: in the last reply, or before a question that changed nothing), so it is
 * never said twice in a row.
 */
const reasonSays = (s: Session, d: SkillDoc): Say[] => (s.reasonSaid === d.id ? [] : [line(s.lang, d.needKey)]);

/**
 * Why the paper is needed, then what can be brought instead and "Do you have one of these?" (the screen shows them as
 * tiles): in one short line that says they show the same, when the paper has just been said to be missing, or with the
 * paper's own text (`long`) when the person asked what else they can bring. Asked about one kind ("will a ration card
 * do?"): that it is listed, then "Do you have the ration card?". Asked again after "yes" to several: "Which one do you have?".
 */
function offerSays(s: Session, d: SkillDoc, long = false): Say[] {
  const hint = s.altAsk?.hint;
  if (s.altAsk?.which) return [line(s.lang, 'alt.which')];
  if (hint && s.altAsk?.also) return [alsoSay(s, d, hint)];
  if (hint && altsOf(d).includes(hint)) {
    const alt = kindIn(s.lang, hint);
    return [line(s.lang, 'alt.listed', { alt, doc: docIn(s, d.id) }), line(s.lang, 'alt.ask_one', { alt })];
  }
  const what = long ? line(s.lang, kbKey(d, 'alt')) : line(s.lang, 'alt.offer', { alts: altList(s.lang, d) });
  return [...reasonSays(s, d), what, line(s.lang, 'alt.ask')];
}

/** The offer's question alone, after a question was answered in between (the tiles are still on screen). */
function offerAgain(s: Session): Say[] {
  const a = s.altAsk;
  if (!a) return [];
  if (a.which) return [line(s.lang, 'alt.which')];
  const d = docOf(skillOf(s), a.doc);
  if (a.hint && a.also && d) return [alsoSay(s, d, a.hint)];
  return a.hint ? [line(s.lang, 'alt.ask_one', { alt: kindIn(s.lang, a.hint) })] : [line(s.lang, 'alt.ask')];
}

/** "The passport can also be brought instead of the age proof. Note it for that one too?": a kind already brought for another paper. */
const alsoSay = (s: Session, d: SkillDoc, kind: string): Say => line(s.lang, 'alt.also', { alt: kindIn(s.lang, kind), doc: docIn(s, d.id) });

/** A kind this paper may be replaced by that the person already brings for another paper (the passport, for the ID). */
const usedKind = (s: Session, d: SkillDoc): string | undefined => altsOf(d).find((k) => Object.entries(s.alts ?? {}).some(([id, v]) => id !== d.id && v === k));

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
 * A paper with nothing listed in its place: why it is needed, that nothing else is listed, in one short line (or the paper's
 * own text when asked), and where it is obtained.
 */
const noneSays = (s: Session, d: SkillDoc, long = false): Say[] => [...reasonSays(s, d), line(s.lang, long ? kbKey(d, 'alt') : 'alt.none'), line(s.lang, kbKey(d, 'where'))];

const markSeen = (s: Session, id: string) => {
  s.altSeen = Array.from(new Set([...(s.altSeen ?? []), id]));
};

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

/** The form's paper a "what if I don't have it?" question is about: named by the model, or in its words. */
function ifLackingDoc(sk: Skill, i: Interp): SkillDoc | null {
  return docOf(sk, i.doc) ?? docOf(sk, Object.keys(i.text ? docsFromText(sk, i.text) : {})[0]) ?? docOf(sk, Object.keys(i.docs ?? {})[0]);
}

/**
 * The answer to "what if I don't have it?": why the paper is needed and what the counter may take in its place (or that
 * nothing is listed), and, for a paper the form cannot be done without, that. An optional paper: it is not required.
 */
function ifLackingSays(s: Session, sk: Skill, d: SkillDoc): Say[] {
  if (optionalDoc(d)) return [line(s.lang, 'docs.optional', { docs: docIn(s, d.id) })];
  const must = mustHave(sk, d) ? [noFormSay(s, d)] : [];
  return [line(s.lang, d.needKey), line(s.lang, kbKey(d, 'alt')), ...must];
}

/** A paper said to be there or not: anything noted in its place is dropped. */
function setDoc(s: Session, id: string, v: boolean): void {
  s.docs[id] = v;
  if (s.alts?.[id]) delete s.alts[id];
}

/** The paper is covered by a kind of paper brought in its place: "Noted: ration card instead of address proof." */
function cover(s: Session, d: SkillDoc, kind: string): Say {
  s.docs[d.id] = true;
  s.alts = { ...(s.alts ?? {}), [d.id]: kind };
  markSeen(s, d.id);
  if (s.altAsk?.doc === d.id) s.altAsk = null;
  return line(s.lang, 'alt.noted', { alt: kindIn(s.lang, kind), doc: docIn(s, d.id) });
}

/** The paper the person is being asked about right now at the papers step: the one whose alternatives are offered, or the one asked by name. */
function contextDoc(s: Session): SkillDoc | null {
  const sk = skillOf(s);
  const stopped = paperStop(s);
  if (stopped) return stopped;
  if (s.altAsk) return docOf(sk, s.altAsk.doc);
  return s.step === 'DOCS' && s.docMode === 'each' ? sk?.documents[s.docIdx] ?? null : null;
}

/** A kind of paper the question is about that is not one of the form's own papers ("what is a city survey copy?"). */
function kindAsked(sk: Skill, i: Interp): string | null {
  if (i.alt && i.alt !== 'any' && paperKind(i.alt)) return i.alt;
  if (!i.text || kbMatch(sk, i.text)?.doc) return null;
  return kindsHeard(i.text, formAlts(sk)).sort((a, b) => b.at - a.at)[0]?.kind.id ?? null;
}

/**
 * "I have a ration card instead", "I have a voter ID instead of the light bill": the kind of paper, the form's paper it is
 * brought in place of (`doc`, null when none of the form's papers is meant), whether that paper takes it (`listed`), and the
 * papers it replaces (`targets`: never to be marked as had). Null when the sentence brings nothing in place of a paper.
 */
interface Instead {
  kind: string;
  doc: SkillDoc | null;
  listed: boolean;
  targets: string[];
}

function altStatement(s: Session, sk: Skill, i: Interp): Instead | null {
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
function notListedSay(s: Session, x: Instead): Say {
  const alt = kindLabel(s.lang, x.kind);
  return x.doc ? line(s.lang, 'alt.not_listed', { alt, doc: docIn(s, x.doc.id) }) : line(s.lang, 'alt.not_taken', { alt });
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

/** "Is there any other option?", "રેશન કાર્ડ ચાલશે?": a question about what can be brought instead, and the paper it is about. */
interface AltAsked {
  doc: SkillDoc | null;
  kind?: string;
  /** The same sentence says the paper is lacking ("I don't have the bill, what else?"). */
  lacking?: boolean;
}

function asksAlt(s: Session, sk: Skill, i: Interp): AltAsked | null {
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
function groundedAlt(s: Session, i: Interp): Interp {
  if (!i.alt || i.alt === 'any') return i;
  if (paperKind(i.alt) && (kindsHeard(i.text ?? '', [i.alt]).length > 0 || s.altAsk?.hint === i.alt)) return i;
  const rest: Interp = { ...i };
  delete rest.alt;
  return ASKING.has(i.intent) && asksForOther(i.text ?? '') ? { ...rest, alt: 'any' } : rest;
}

/** Text keys of what can be brought instead of a paper: kb.<paper>.alt, or a form's own (kb.aadhaar.alt_income). */
const isAltKey = (k: string): boolean => /^kb\.[^.]+\.alt(?:_|$)/.test(k);

/**
 * "I don't have the electricity bill, what else?": a paper said to be missing, with words or a model answer that ask what can
 * be brought instead. Whatever label the sentence got (a question, why, a paper, "don't have"), it is that question about
 * that paper. Null when a kind of paper is named ("I'll bring the ration card instead" says what is brought, and "will a
 * ration card do?" is asked with that kind), or when nothing asks for something else.
 */
function lackingAsksAlt(sk: Skill, i: Interp): SkillDoc | null {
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
function saidLacking(sk: Skill, i: Interp): string[] {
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
function keepSaidDocs(s: Session, sk: Skill, i: Interp, lacking: SkillDoc | null): void {
  if (ASKING.has(i.intent)) {
    for (const id of saidLacking(sk, i)) if (docOf(sk, id)) setDoc(s, id, false);
  } else {
    for (const [id, v] of Object.entries(i.docs ?? {})) if (docOf(sk, id) && !(v && id === lacking?.id)) setDoc(s, id, v);
  }
  if (lacking) setDoc(s, lacking.id, false);
}

/**
 * A question about what can be brought instead. At the papers step: the alternatives, shown and offered ("Do you have one of
 * these?"), or, with none listed, that said plainly with where to get the paper, and the paper goes on the checklist. At a
 * rule question, a detail or the review: the answer, then the waiting question; the screen shows the alternatives to tap.
 * Null when there is nothing to say about one paper here (the usual answer is given).
 */
function altTurn(s: Session, sk: Skill, a: AltAsked): Out | null {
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

export function promptFor(s: Session): Say[] {
  const lang = s.lang;
  const sk = skillOf(s);
  if (s.switchTo) return [switchOffer(s)];
  if (s.blocked) return blockedSays(s);
  switch (s.step) {
    case 'WELCOME':
      return s.choices?.length ? [whichOne(lang, s.choices)] : [line(lang, 'greet')];
    case 'REQUEST':
      return sk ? [line(lang, sk.confirmKey)] : [welcomeOptions(lang)];
    case 'GATES':
      return sk && sk.gates[s.gateIdx] ? [line(lang, sk.gates[s.gateIdx].askKey)] : [];
    case 'DOCS': {
      const offered = s.altAsk ? docOf(sk, s.altAsk.doc) : null;
      if (offered) return offerSays(s, offered);
      if (s.docMode === 'which') return [line(lang, 'docs.which')];
      if (s.docMode === 'rest') return [line(lang, 'docs.rest')];
      if (s.docMode === 'each') {
        const d = sk?.documents[s.docIdx];
        // A paper the form cannot be done without, with nothing listed in its place, says so when it is asked about.
        if (!d) return [];
        const must = !optionalDoc(d) && !!sk && mustHave(sk, d) && !altsOf(d).length;
        const ask = optionalDoc(d) ? 'doc.one.ask_optional' : must ? 'doc.one.ask_must' : 'doc.one.ask';
        return [line(lang, ask, { doc: docName(s, d.id), ...(must ? { proof: proofOf(lang, d) } : {}) })];
      }
      return [line(lang, 'docs.ask')];
    }
    case 'FIELDS': {
      const f = currentField(s);
      if (!f) return [];
      if (s.edit && s.edit.field === null) return [line(lang, 'change.which')];
      if (s.awaiting === 'confirm' && s.pending) return readback(s, f);
      return [askSay(s, f)];
    }
    case 'REVIEW':
      return reviewSays(s);
    case 'PRINT':
      return [line(lang, 'declaration'), line(lang, 'print.ready')];
  }
}

/** Reads the pending value back. A name spells its first word letter by letter, then says the whole name. */
function readback(s: Session, f: SkillField, plain = false): Say[] {
  const fix = activeFix(s, f);
  if (fix) return fixPrompt(s, fix);
  const d = describeValue(s, f, { value: s.pending ?? '', latin: s.pendingLatin, local: s.pendingLocal });
  if (f.type === 'person_name') {
    const spelled = plain ? '' : spellWord(d.names?.latin ?? '');
    return [spelled ? line(s.lang, 'readback.person_name', { spelled, value: d.spoken }) : line(s.lang, 'readback.person_name.plain', { value: d.spoken })];
  }
  return [line(s.lang, `readback.${f.type}`, { value: d.spoken })];
}

const pendingName = (s: Session): NameValue => ({ value: s.pending ?? '', latin: s.pendingLatin ?? toLatin(s.pending ?? ''), local: s.pendingLocal ?? toGujarati(s.pending ?? '') });

/** The name correction in progress, if it still belongs to this field and this pending value. */
function activeFix(s: Session, f: SkillField): 'which' | NameSpot | null {
  const x = s.fixing;
  if (!x || f.type !== 'person_name' || s.step !== 'FIELDS' || s.awaiting !== 'confirm' || x.field !== f.id || x.pending !== s.pending) return null;
  return x.part;
}

/** "Which part is wrong?", or "What should Patel be?" for the part chosen, or "Please say the surname" for a missing one. */
function fixPrompt(s: Session, part: 'which' | NameSpot): Say[] {
  if (part === 'which') return [line(s.lang, 'fix.which')];
  const w = nameWords(pendingName(s))[part.at];
  if (part.insert || !w) return [line(s.lang, 'fix.add', { part: t(s.lang, `part.${part.part ?? 'last'}`) })];
  return [line(s.lang, 'fix.part', { word: w.value })];
}

/** The engine's answer to a turn: the session after it, the lines to say, and Mitra's face. */
function reply(s: Session, say: Say[], mood: Mood = 'speaking', extra: Partial<Out> = {}): Out {
  return { session: s, say, mood, ...extra };
}

/**
 * A field's question. When its value is read from a paper brought in place of the form's own (the passport for the child's
 * Aadhaar), the question names that paper ("Say the child's name as it is on your passport"), and the screen shows that
 * paper with the spot marked (fieldSource in lib/papers.ts).
 */
function askSay(s: Session, f: SkillField): Say {
  // The person's own choice, which the paper brought instead does not show (the period of tax to pay): asked as such.
  const choice = choiceAsk(skillOf(s), s, f);
  if (choice) return line(s.lang, choice);
  const src = fieldSource(skillOf(s), s, f);
  return src?.kind && f.where?.askAltKey ? line(s.lang, f.where.askAltKey, { paper: kindIn(s.lang, src.kind) }) : line(s.lang, f.askKey);
}

/** Starts asking the field at s.fieldIdx. A value heard earlier is read back instead of asked again. */
function enterField(s: Session): Say[] {
  const f = currentField(s);
  if (!f) return [];
  const pre = s.prefill[f.id];
  s.retries = 0;
  if (pre && !s.answers[f.id]?.confirmed) {
    delete s.prefill[f.id];
    s.awaiting = 'confirm';
    holdPending(s, pre);
    return [line(s.lang, 'prefill.heard'), ...readback(s, f)];
  }
  s.awaiting = 'value';
  clearPending(s);
  return [askSay(s, f)];
}

function startFields(s: Session): Say[] {
  s.step = 'FIELDS';
  s.fieldIdx = 0;
  return enterField(s);
}

/** After a value is kept (or left blank): back to where the person was if it was a change, else on to the next question. */
function afterField(s: Session): Say[] {
  clearPending(s);
  s.fixing = null;
  s.retries = 0;
  if (s.edit) return endEdit(s, 'saved');
  return nextField(s);
}

/** The next question that has no confirmed answer yet (one changed earlier is not asked again), or the review after the last. */
function nextField(s: Session): Say[] {
  const sk = skillOf(s)!;
  let next = s.fieldIdx + 1;
  while (next < sk.fields.length && s.answers[sk.fields[next].id]?.confirmed) next += 1;
  if (next >= sk.fields.length) {
    s.step = 'REVIEW';
    return reviewSays(s);
  }
  s.fieldIdx = next;
  return enterField(s);
}

type HelpKind = 'why' | 'what' | 'where';

/**
 * The model's answer to a question, when it wrote one: a rewording of prepared texts that the server checked against the
 * texts it supplied (lib/adapters/guards.ts). Said like any other line, but never as a fixed clip. A question only the
 * counter can answer (fees, time, hours, where to go, status, online, someone else applying, anything else) never gets the
 * model's words: its prepared text is said as written (COUNTER_FAQ in lib/faq.ts).
 */
function modelAnswer(i: Interp): Say[] | null {
  if (!i.answer || saidAsWritten(i.faq)) return null;
  return [{ key: 'answer', text: i.answer, fixed: false }];
}

/**
 * A question about one of the form's papers beyond what, why and where (lost, accepted instead, original or photocopy,
 * names that differ, how recent), answered from the knowledge base (lib/kb.ts) by the paper and topic heard in the words.
 * The paper is the one named, else the one the model named, else the paper the current question is read from; that last
 * one only for the paper itself (lost, a photocopy, something instead), since "what's the old name?" is about the value.
 */
function paperAnswer(s: Session, i: Interp): Say[] | null {
  const sk = skillOf(s);
  if (!sk) return null;
  const asked = i.doc ?? Object.keys(i.docs ?? {})[0];
  let m = kbMatch(sk, i.text, asked);
  if (!m && !asked && s.step === 'FIELDS') {
    const onScreen = kbMatch(sk, i.text, currentField(s)?.where?.doc);
    if (onScreen && ['lost', 'copy', 'alt'].includes(onScreen.topic)) m = onScreen;
  }
  return m && KB_EXTRA.includes(m.topic) ? [line(s.lang, kbKey(m.doc, m.topic))] : null;
}

/**
 * Prepared help for the thing the person is asking about: a field or a paper they name, otherwise whatever is on screen.
 * The texts live in i18n/ and are chosen by id, so nothing here is made up and the form's state never changes.
 */
function helpFor(s: Session, kind: HelpKind, i: Interp): Say[] {
  const lang = s.lang;
  const sk = skillOf(s);
  const fieldId = i.field ?? i.value;
  const named = sk?.fields.find((f) => f.id === fieldId);
  const docId = i.doc ?? Object.keys(i.docs ?? {})[0];
  const paper = sk?.documents.find((d) => d.id === docId);
  // "Where is it?" for a value read from a paper brought instead: on that paper, where its picture marks it. Before the
  // model's words, whose texts name the form's own paper.
  const onAlt = (f: SkillField | null | undefined): Say | null => {
    if (kind === 'where' && f && choiceAsk(sk, s, f)) return line(lang, 'where.no_paper');
    const src = kind === 'where' && f ? fieldSource(sk, s, f) : null;
    return src?.kind ? line(lang, 'where.on_alt', { paper: kindIn(lang, src.kind) }) : null;
  };
  const altWhere = paper || (sk && !named && kindAsked(sk, i)) ? null : onAlt(named ?? (s.step === 'FIELDS' ? currentField(s) : null));
  if (altWhere) return [altWhere];
  const written = modelAnswer(i);
  if (written) return written;
  const forField = (f: SkillField): Say => onAlt(f) ?? line(lang, kind === 'why' ? f.whyKey : kind === 'what' ? f.whatKey : f.whereKey ?? f.whatKey);
  // "What if the Aadhaar is lost?", "is a photocopy fine?": the paper's own answer, before the field's or the paper's usual help.
  const kb = aboutKindOnly(i) ? null : paperAnswer(s, i);
  if (kb) return kb;
  if (named) return [forField(named)];
  // "What is it?" about a paper: what it is and where it is obtained.
  const forPaper = (d: SkillDoc): Say[] => (kind === 'what' ? [line(lang, kbKey(d, 'what')), line(lang, kbKey(d, 'where'))] : [line(lang, kbKey(d, kind))]);
  if (paper) return forPaper(paper);
  // "What is a city survey copy?": a kind of paper that may be brought instead of one of the form's papers.
  const kindId = sk ? kindAsked(sk, i) : null;
  const k = kindId ? paperKind(kindId) : null;
  if (sk && k) {
    if (kind === 'what') return [line(lang, k.whatKey), line(lang, k.whereKey)];
    if (kind === 'where') return [line(lang, k.whereKey)];
    const instead = papersTaking(sk, k.id)[0];
    if (instead) return [line(lang, kbKey(instead, 'alt'))];
  }
  if (s.step === 'FIELDS') {
    const f = currentField(s);
    if (f) return [forField(f)];
  }
  if (s.step === 'GATES') return [line(lang, kind === 'why' ? 'help.why.gate' : 'help.what.gate')];
  if (s.step === 'DOCS') {
    const here = contextDoc(s);
    return here ? forPaper(here) : [line(lang, `help.${kind}.docs`)];
  }
  return [line(lang, 'help.default')];
}

/**
 * The paper a question is about, for the screen to show it: the paper whose alternatives are being offered, else the one
 * named, else the one a kind of paper stands in for, else the one being asked about at the papers step.
 */
function paperAbout(s: Session, i: Interp): Pick<Out, 'paper'> {
  const sk = skillOf(s);
  if (!sk || !IN_FORM_STEPS.has(s.step)) return {};
  if (s.altAsk) return { paper: s.altAsk.doc };
  const named = docOf(sk, i.doc ?? Object.keys(i.docs ?? {})[0]) ?? (i.text ? kbMatch(sk, i.text)?.doc ?? null : null);
  const kind = named ? null : kindAsked(sk, i);
  const d = named ?? (kind ? papersTaking(sk, kind)[0] ?? null : null) ?? (s.step === 'DOCS' ? contextDoc(s) : null);
  return d ? { paper: d.id } : {};
}

/** Remembers values the person gave before their turn (a name and a date in one breath), after checking each with its parser. */
function absorb(s: Session, sk: Skill, i: Interp): void {
  const skip = s.step === 'FIELDS' && s.awaiting === 'value' ? currentField(s)?.id : undefined;
  const found: Record<string, string> = { ...(i.fields ?? {}) };
  // Dates and registration numbers are recognisable inside a longer sentence, with no model needed.
  if (s.step === 'FIELDS' && s.awaiting === 'value') {
    for (const f of sk.fields) if ((f.type === 'date' || f.type === 'regno') && f.id !== skip && found[f.id] === undefined) found[f.id] = i.text;
  }
  for (const f of sk.fields) {
    const raw = found[f.id];
    if (raw === undefined || f.id === skip || s.answers[f.id]?.confirmed) continue;
    const p = parseByType(f.type, raw);
    if (p && (f.type !== 'text' || i.fields?.[f.id] !== undefined)) s.prefill[f.id] = { value: p.value, latin: p.latin, local: p.local };
  }
}

function faqFor(s: Session, i: Interp): Say[] {
  const id: FaqId = i.faq ?? matchFaq(i.text) ?? 'unknown';
  const skill = skillOf(s) ?? getSkill(matchSkill(i.text));
  return faqSays(s.lang, skill, id, i.text ? routeRequest(i.text).pick ?? undefined : undefined);
}

/** A question about a kind of paper alone ("what is an index copy?"), not about one of the form's papers. */
const aboutKindOnly = (i: Interp): boolean => !!i.alt && i.alt !== 'any' && !i.doc && !Object.keys(i.docs ?? {}).length;

/** Prepared texts named by key and said as written: the offline answer to a question about one paper or field (lib/intents.ts). */
function preparedSays(lang: Lang, keys: string[] | undefined): Say[] | null {
  const ok = (keys ?? []).filter((k) => /^(?:help|doc|faq)\./.test(k) && t(lang, k) !== k && !t(lang, k).includes('{'));
  return ok.length ? ok.map((k) => line(lang, k)) : null;
}

/**
 * The answer to a question, wherever it is asked: the model's checked rewording, else the prepared text for it. A question
 * about the form (why / what / where) gets the help for the field, paper or rule it is about; before a form is under way,
 * every question is answered from the prepared answers. Nothing here changes the session.
 */
function answerQuestion(s: Session, q: Interp): Say[] {
  const written = modelAnswer(q) ?? (q.answer ? null : preparedSays(s.lang, q.sources)) ?? (aboutKindOnly(q) ? null : paperAnswer(s, q));
  if (written) return written;
  // "What is this?" at the form question: what that form is, from the catalogue.
  const about = q.intent === 'what' && s.step === 'REQUEST' ? catalogueEntry(s.skillId)?.descriptionKey : undefined;
  if (about) return [line(s.lang, about)];
  if (q.intent === 'question' || !skillOf(s) || s.step === 'WELCOME' || s.step === 'REQUEST' || s.step === 'PRINT') return faqFor(s, q);
  // Stopped at a failed rule check, "why?" is about that rule: its own text, which ends with "the counter decides".
  // Stopped at a paper, "why?" and "where do I get it?" are about that paper.
  if (s.blocked && !q.field && !q.doc && !Object.keys(q.docs ?? {}).length) {
    const p = paperStop(s);
    if (p) return helpFor(s, q.intent as HelpKind, { ...q, doc: p.id });
    return [line(s.lang, failedGate(s)?.failKey ?? 'gate.fail')];
  }
  return helpFor(s, q.intent as HelpKind, q);
}

/** Answers that already end by asking which form, so nothing needs asking after them at the start. */
const ASKS_FORM = new Set(['welcome.options', 'catalogue.which', 'catalogue.pick_one', 'faq.ask_form', 'faq.place.none']);

/**
 * After an answer to a question, the question that was waiting, asked again: the same prompt (while stopped at a failed rule,
 * the rule and the offer of the desk helper), except that at the review only its last line is said, not every row again.
 */
function resume(s: Session, said: Say[]): Say[] {
  if (s.step === 'PRINT') return [];
  if (s.switchTo) return [switchOffer(s)];
  if (s.step === 'WELCOME') {
    if (ASKS_FORM.has(said.at(-1)?.key ?? '')) return [];
    return [s.choices?.length ? whichOne(s.lang, s.choices) : line(s.lang, 'faq.ask_form')];
  }
  if (s.step === 'REVIEW') return reviewSays(s).slice(-1);
  if (s.step === 'DOCS' && s.altAsk) return offerAgain(s);
  const f = currentField(s);
  // A value heard unsurely is still asked as "Did you say …?".
  if (s.step === 'FIELDS' && f && s.awaiting === 'confirm' && s.pending && s.unsure?.field === f.id && s.unsure.pending) return doubtReadback(s, f);
  return promptFor(s);
}

/**
 * The question that was waiting, asked again with nothing said before it: after the person asked Mitra to wait and came back
 * (the mic tapped, app/page.tsx). Changes nothing.
 */
export function askedAgain(s: Session): Say[] {
  return resume(s, []);
}

/**
 * A check-in ("can you hear me?", "thank you", "ek minute"): its line, then the question that was waiting, with nothing
 * changed. "Wait" says only its line ("take your time, tap the mic when you're ready") and Mitra stops listening; the
 * question comes again when the person is back (askedAgain). It names no paper, so no panel opens, and an open one stays
 * open (paperAfterTurn in components/PaperPanel.tsx).
 */
function checkInTurn(s: Session, i: Interp): Out {
  const said = faqFor(s, i);
  if (i.faq === 'wait') return reply(s, said, 'happy', { pause: true });
  return reply(s, [...said, ...resume(s, said)], i.faq === 'cant_hear' ? 'speaking' : 'happy');
}

/** A question answered, then the waiting question again (a line already said is not said twice). */
const answered = (s: Session, q: Interp): Say[] => {
  const said = answerQuestion(s, q);
  return [...said, ...resume(s, said).filter((r) => !said.some((x) => x.key === r.key && x.text === r.text))];
};

/**
 * A question said where a value was asked for ("kyon chahiye?", "આ શું છે?"), as the question it is: never kept as a name
 * or a purpose, even when a model labelled it a value. Null for a value. "Kahan" is also a name, so it alone does not ask.
 */
function questionInValue(f: SkillField, i: Interp): Interp | null {
  if (i.intent === 'set') return null;
  // A check-in is never a value, whatever label it got: "meri awaaz aa rahi hai kya" is not a name (lib/checkin.ts).
  const check = i.text ? checkIn(i.text, { nameField: f.type === 'person_name' }) : null;
  if (check) return { intent: 'question', text: i.text, faq: check };
  const said = i.fields?.[f.id] || i.value || i.text;
  // Nor a sentence about hearing, the voice or the mic that the check-in words missed ("aap sun pa rahe ho bhai?"): said,
  // so heard. Only where words are kept as they are (a name, a text); a number, date or amount must parse.
  if (said && (f.type === 'person_name' || f.type === 'text') && aboutHearing(said)) return { intent: 'question', text: said, faq: 'hear_me' };
  // Nor a sentence about something else ("I like mangoes", "एक चुटकुला सुनाओ", "what is the weather today?"), whatever its
  // label: Mitra helps only with the forms here, and asks again.
  if (i.text && offTopic(i.text, { step: 'FIELDS', expectYesNo: false, inField: true, nameField: f.type === 'person_name' })) return { intent: 'question', text: i.text, faq: 'off_topic' };
  if (!said || !asksInWords(said.replace(/\b(?:kahaan|kahan)\b/giu, ' '))) return null;
  // A registration number, date, amount or digit string that parses is a value, whatever else was said.
  if (f.type !== 'person_name' && f.type !== 'text' && parseByType(f.type, said)) return null;
  const topic = faqTopic(said);
  return topic ? { intent: 'question', text: said, faq: topic } : { intent: askKindOf(said) ?? 'what', text: said };
}

/** A parsed name with both spellings: a missing Latin or Gujarati spelling is filled in from the value. */
function nameParsed(p: Parsed): Parsed {
  return p.latin && p.local ? p : { value: p.value, ...nameForms(p.value) };
}

/**
 * The one place where conversation state changes. The LLM never calls this directly: its labels arrive as an Interp and
 * are handled exactly like the offline rules' labels. Values are still parsed, read back from the templates and confirmed.
 */
export function step(s0: Session, i0: Interp): Out {
  return withReason(s0, withAlts(withQuestion(s0, i0, withAck(s0, i0, turn(s0, i0)))));
}

/**
 * Session.reasonSaid after a reply: the paper whose reason (its needKey) this reply gave, so the next reply about it does not
 * say it again. A reply that changes nothing (a question answered, then the offer's question again) keeps it, so a question
 * still changes nothing; any other reply clears it.
 */
function withReason(s0: Session, out: Out): Out {
  const d = skillOf(out.session)?.documents.find((x) => out.say.some((y) => y.key === x.needKey));
  const { reasonSaid: before, ...was } = s0;
  const { reasonSaid: _now, ...now } = out.session;
  const kept = d ? d.id : JSON.stringify(now) === JSON.stringify(was) ? before : undefined;
  return { ...out, session: kept ? { ...now, reasonSaid: kept } : now };
}

/** Whether a reply says why one of the form's papers is needed (its needKey), as an offer or "nothing else is listed" does. */
const givesReason = (out: Out): boolean => !!skillOf(out.session)?.documents.some((d) => out.say.some((y) => y.key === d.needKey));

/** Lines that offer or say what can be brought instead of a paper (besides its kb.<paper>.alt text). */
const ALT_LINES = new Set(['alt.ask', 'alt.ask_one', 'alt.which', 'alt.listed', 'alt.not_listed', 'alt.offer', 'alt.none', 'alt.none_list', 'alt.also', 'alt.not_taken']);

/**
 * Out.alts: the paper whose alternatives are on offer after this reply (the screen brings them into view). Set where an
 * answer says them away from the papers step (altTurn); at the papers step, whenever the reply is about the paper whose offer
 * is waiting for its answer.
 */
function withAlts(out: Out): Out {
  const waiting = out.session.step === 'DOCS' ? out.session.altAsk?.doc : undefined;
  return !out.alts && waiting && out.paper === waiting ? { ...out, alts: waiting } : out;
}

/**
 * A question asked along with an answer ("yes, but why do you need it?", "Rudra Patel, is my data safe?"). The
 * answer is handled as usual; the question is answered before what comes next (after a short acknowledgement, if any). It
 * is answered about where the person was when they asked: the rule, field or paper they were looking at.
 */
function withQuestion(s0: Session, i: Interp, out: Out): Out {
  const x = i.extra;
  if (!x || !ASKING.has(x.intent) || i.masked || ASKING.has(i.intent) || s0.step === 'PRINT') return out;
  // "I don't have it, is there another option?": the alternatives just said or offered answer it; they are not said twice
  // (once in the model's words, once as written).
  const saysAlts = out.say.some((y) => isAltKey(y.key) || ALT_LINES.has(y.key));
  if (saysAlts && ((x.intent === 'question' && (!x.faq || x.faq === 'unknown' || x.faq === 'docs')) || (x.sources ?? []).some(isAltKey))) return out;
  // "I don't have it, why is it needed?": the reply already says why the paper is needed, before what can be brought instead.
  if (x.intent === 'why' && givesReason(out)) return out;
  const at: Session = { ...clone(s0), lang: out.session.lang, skillId: s0.skillId ?? out.session.skillId };
  const q: Interp = { intent: x.intent, text: '', faq: x.faq, answer: x.answer, sources: x.sources };
  // "Rudra Patel, ek minute": the answer is handled, then "take your time", and Mitra waits for the mic.
  if (x.intent === 'question' && x.faq === 'wait') return { ...out, say: [...out.say, ...faqFor(at, q)], pause: true };
  const said = answerQuestion(at, q).filter((a) => !out.say.some((b) => b.key === a.key));
  const lead = out.say[0]?.key.startsWith('ack.') ? 1 : 0;
  return said.length ? { ...out, say: [...out.say.slice(0, lead), ...said, ...out.say.slice(lead)] } : out;
}

/**
 * The model's acknowledgement goes before the reply, but only when the turn moved forward: a value heard and read back
 * plainly, a value confirmed, a rule answered, papers noted, a form chosen. Never with a doubt, an error, an unclear
 * answer, a question or a hidden number, and never when LLM_ACK is off. The model picks an id; the words are
 * the language file's `ack.<id>`, a fixed line like any other, so its audio can be cached.
 */
function withAck(s0: Session, i: Interp, out: Out): Out {
  if (!LLM_ACK || !isAckId(i.ack) || i.masked || out.mood === 'confused') return out;
  const doubtful = (x: Say) => x.key.startsWith('readback.unsure') || x.key.startsWith('invalid.') || x.key === 'yesno.unclear' || x.key === 'confirm.unsure' || x.key === 'fix.got' || x.key === 'answer';
  if (!out.say.length || out.say.some(doubtful)) return out;
  const n = out.session;
  const moved =
    n.step !== s0.step || n.skillId !== s0.skillId || n.gateIdx !== s0.gateIdx || n.fieldIdx !== s0.fieldIdx ||
    n.awaiting !== s0.awaiting || n.pending !== s0.pending || JSON.stringify(n.docs) !== JSON.stringify(s0.docs);
  if (!moved || n.blocked) return out;
  return { ...out, say: [line(n.lang, `ack.${i.ack}`), ...out.say] };
}

function turn(s0: Session, i0: Interp): Out {
  const s = clone(s0);
  // Asked to hear it again, or in another language: a paper's reason is said again too.
  if (i0.intent === 'repeat' || i0.intent === 'slow' || i0.intent === 'lang') delete s.reasonSaid;
  if (i0.masked && s.step !== 'PRINT') return maskedTurn(s);
  const lang = s.lang;
  const sk = skillOf(s);
  let i = groundedAlt(s, i0);
  // Another form asked for part-way through this one ("actually I want a death certificate copy"): Mitra offers to switch.
  // Its name or id is never kept as an answer, whatever the label.
  const switchAsk = i.intent === 'service' && IN_FORM_STEPS.has(s.step) ? switchTarget(i) : null;
  if (i.intent === 'service' && s.step !== 'WELCOME' && s.step !== 'REQUEST') i = { ...i, intent: 'unknown', value: undefined, choices: undefined };
  // Stopped at the papers step with no paper left to stop at (an old session): the papers step goes on.
  if (s.blocked && s.step === 'DOCS' && !paperStop(s)) s.blocked = false;

  // ---- the same at every step, in this order ----
  if (i.intent === 'lang' && i.lang) {
    s.lang = i.lang;
    return reply(s, [line(s.lang, 'lang.switched'), ...promptFor(s)], 'happy');
  }
  // A language Mitra does not speak: say which ones it does, in all three. Nothing changes, and the language is never switched silently.
  if (i.intent === 'unsupported_lang') return reply(s, otherLangSays(), 'confused');
  // Stopped at a paper: "I have it after all", the paper brought in its place, or "go back" (stopTurn). Not while another
  // form is asked for or offered: that offer's yes or no is its own.
  const stopped = sk ? paperStop(s) : null;
  if (sk && stopped && !switchAsk && !s.switchTo && i.intent !== 'human_help') {
    const out = stopTurn(s, sk, stopped, i);
    if (out) return out;
  }
  // The desk helper is called (the screen shows "Helper needed"; nothing is sent anywhere). The conversation carries on.
  // Stopped at a failed rule check, a "yes" takes the helper offer Mitra has just made ("yes, I said it wrong" does not), and
  // Mitra says the answer can still be changed while the helper comes.
  if (i.intent === 'human_help' || (s.blocked && !s.switchTo && i.intent === 'yes' && !takesBackAnswer(i.text))) {
    s.helper = true;
    const after = s.blocked && s.step === 'GATES' ? [line(lang, 'gate.after_helper')] : stopped ? [line(lang, 'stop.after_helper')] : askAgain(s);
    return reply(s, [line(lang, 'helper.calling'), ...after], 'happy');
  }
  // "Start again" by voice points to the button; it never wipes the session by itself.
  if (i.intent === 'restart') return reply(s, [line(lang, 'restart.hint'), ...askAgain(s)]);
  // "What if I don't have the Aadhaar?": a question about that paper, whatever label it got (a model has given it the paper as
  // missing). Answered, then the waiting question again; the papers stay as they were.
  const ifLacking = sk && !s.blocked && s.step !== 'WELCOME' && s.step !== 'PRINT' && asksIfLacking(i.text ?? '') ? ifLackingDoc(sk, i) : null;
  if (sk && ifLacking) {
    const said = ifLackingSays(s, sk, ifLacking);
    return reply(s, [...said, ...resume(s, said)], 'speaking', { paper: ifLacking.id, ...(altsOf(ifLacking).length ? { alts: ifLacking.id } : {}) });
  }
  // "Is there any other option?", "will a ration card do?": what can be brought instead of one of the form's papers.
  // "I don't have the bill, what else?" is that question about the bill, whatever its label; at the papers step the bill is
  // then noted as missing (and anything else said about papers), and its alternatives are offered once.
  if (sk && !s.blocked && IN_FORM_STEPS.has(s.step)) {
    const lacking = lackingAsksAlt(sk, i);
    const asked: AltAsked | null = lacking ? { doc: lacking, lacking: true } : asksAlt(s, sk, i);
    if (asked && s.step === 'DOCS') {
      if (asked.doc && saidLacking(sk, i).includes(asked.doc.id)) asked.lacking = true;
      keepSaidDocs(s, sk, i, asked.lacking ? asked.doc : null);
    }
    const out = asked && altTurn(s, sk, asked);
    if (out) return out;
  }
  // A question is answered wherever the person is, and the question that was waiting is then asked again. Nothing else changes.
  // Before a form is under way (and after printing), "what is a non-availability certificate?" is a question like any other.
  if (i.intent === 'question' && isCheckIn(i.faq) && s.step !== 'PRINT') return checkInTurn(s, i);
  if (i.intent === 'question' || (ASKING.has(i.intent) && (s.step === 'WELCOME' || s.step === 'REQUEST' || s.step === 'PRINT'))) return reply(s, answered(s, i), 'speaking', paperAbout(s, i));
  if (s.step === 'PRINT') return reply(s, [], 'idle');
  if (switchAsk) return offerSwitch(s, switchAsk);
  if (s.switchTo) return switchStep(s, i);
  if (s.blocked) return blockedStep(s, i);
  if (i.intent === 'repeat') return reply(s, promptFor(s));
  if (i.intent === 'slow') return reply(s, promptFor(s), 'speaking', { slow: true });
  // "I don't know" ("पता नहीं", "ખબર નથી") where a yes or no is asked decides nothing: the question again, with the
  // desk helper offered. Never a no, which could fail a rule, refuse a value or mark the papers missing.
  if (i.intent === 'unknown' && expectsYesNo(s) && saysDontKnow(i.text)) return reply(s, [line(lang, 'yesno.dont_know'), ...resume(s, [])], 'confused');

  // ---- the step's own ----
  switch (s.step) {
    case 'WELCOME':
      if (i.intent === 'service') return routeStep(s, i);
      return reply(s, [s.choices?.length ? whichOne(lang, s.choices) : welcomeOptions(lang)], 'confused');
    case 'REQUEST':
      return requestStep(s, sk, i);
    default:
      return sk ? formTurn(s, sk, i) : reply(s, [line(lang, 'help.default')]);
  }
}

/**
 * A private number was heard and hidden before it reached here (lib/privacy.ts): nothing in that sentence is used. The
 * first time Mitra explains why; after that it says a short line and asks again.
 */
function maskedTurn(s: Session): Out {
  const lang = s.lang;
  const f = s.step === 'FIELDS' && s.awaiting === 'value' && !s.blocked ? currentField(s) : null;
  const again = f ? [line(lang, 'privacy.masked_field', { field: t(lang, f.labelKey) })] : [line(lang, 'privacy.masked_short'), ...promptFor(s)];
  const say = s.privacyWarned ? again : [line(lang, 'privacy.masked'), ...promptFor(s)];
  s.privacyWarned = true;
  return reply(s, say);
}

/**
 * "Is this the form you want?": yes goes to its first rule question (or its papers), no back to the choice of form, and
 * another form named instead is routed like a new request.
 */
function requestStep(s: Session, sk: Skill | null, i: Interp): Out {
  const lang = s.lang;
  if (i.intent === 'yes') {
    s.step = sk && sk.gates.length ? 'GATES' : 'DOCS';
    s.gateIdx = 0;
    return reply(s, promptFor(s));
  }
  if (i.intent === 'no') {
    s.step = 'WELCOME';
    s.skillId = null;
    s.choices = undefined;
    return reply(s, [welcomeOptions(lang)]);
  }
  // Another form named instead of yes or no: route it like a new request.
  if (i.intent === 'service') {
    const r = i.value ? null : routeRequest(i.text);
    if (catalogueEntry(i.value) || r?.pick || r?.choices.length || offeredForms(i).length > 1) return routeStep(s, i);
  }
  return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * A turn once a form is under way (its rule questions, papers, details or review): what works at all of these first, in
 * this order, then the step's own handling.
 */
function formTurn(s: Session, sk: Skill, i0: Interp): Out {
  let i = i0;
  // Values given early are remembered, whatever the current question is.
  if (i.fields || (s.step === 'FIELDS' && s.awaiting === 'value')) absorb(s, sk, i);
  // "Why?", "what is it?", "where do I find it?": about the rule, paper or field on screen, or the one named.
  if (i.intent === 'why' || i.intent === 'what' || i.intent === 'where') return reply(s, answered(s, i), 'speaking', paperAbout(s, i));
  if (s.step !== 'DOCS' && i.intent === 'doc') {
    const out = insteadElsewhere(s, sk, i);
    if (out) return out;
  }
  // Changing a detail: at any time during the fields or at the review.
  if (s.step === 'FIELDS' || s.step === 'REVIEW') {
    const ch = changeStep(s, sk, i);
    if (ch && 'out' in ch) return ch.out;
    if (ch) i = ch.as;
  }
  if (i.intent === 'back') return backStep(s, sk);
  switch (s.step) {
    case 'GATES':
      return gatesStep(s, sk, i);
    case 'DOCS':
      return docsStep(s, sk, i);
    case 'FIELDS':
      return fieldsStep(s, i);
    case 'REVIEW':
      return reviewStep(s, i);
    default:
      return reply(s, promptFor(s));
  }
}

/**
 * "I have a ration card instead" during the rule questions, the details or the review: noted in place of that paper. A kind
 * that paper does not take is said to be not on the list, with what is; nothing changes. Null when the sentence brings
 * nothing in place of a paper.
 */
function insteadElsewhere(s: Session, sk: Skill, i: Interp): Out | null {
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

/**
 * "Go back": from a value read back to its question, from a question to the one before it, from the review to the last
 * detail. With nothing to go back to, Mitra says so and asks again.
 */
function backStep(s: Session, sk: Skill): Out {
  if (s.step === 'FIELDS') {
    if (s.awaiting === 'confirm') {
      s.awaiting = 'value';
      s.pending = null;
      return reply(s, promptFor(s));
    }
    if (s.fieldIdx > 0) {
      s.fieldIdx -= 1;
      s.awaiting = 'value';
      return reply(s, promptFor(s));
    }
  }
  if (s.step === 'GATES' && s.gateIdx > 0) {
    s.gateIdx -= 1;
    return reply(s, promptFor(s));
  }
  if (s.step === 'REVIEW') {
    s.step = 'FIELDS';
    s.fieldIdx = sk.fields.length - 1;
    s.awaiting = 'value';
    return reply(s, promptFor(s));
  }
  return reply(s, [line(s.lang, 'back.none'), ...promptFor(s)]);
}

/**
 * A rule question: the answer that fails the rule stops the form there (blockedStep handles what comes next); the one that
 * passes goes to the next rule, or to the papers after the last. Anything else is asked again.
 */
function gatesStep(s: Session, sk: Skill, i: Interp): Out {
  const gate = sk.gates[s.gateIdx];
  if (i.intent === 'yes' || i.intent === 'no') {
    const ans = i.intent === 'yes';
    if (ans !== gate.pass) {
      s.blocked = true;
      return reply(s, blockedSays(s, true), 'confused');
    }
    if (s.gateIdx + 1 < sk.gates.length) {
      s.gateIdx += 1;
      return reply(s, promptFor(s));
    }
    s.step = 'DOCS';
    s.docMode = 'all';
    s.docIdx = 0;
    return reply(s, promptFor(s));
  }
  return reply(s, [line(s.lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * A detail's question or its read-back. "I don't know" or "skip" leaves it blank (a confirmed value is kept). At a
 * read-back the answer goes to confirmUnsure; at the question the value is parsed and read back, or Mitra says it did not
 * catch it (offering typing after TRIES_BEFORE_TYPING tries). A question said instead of a value is answered.
 */
function fieldsStep(s: Session, i0: Interp): Out {
  const lang = s.lang;
  const f = currentField(s)!;
  let i = i0;

  // At a read-back, "नहीं है" or "નથી" turns the value down; it never skips the field.
  if (s.awaiting === 'confirm' && i.intent === 'dont_have') i = { ...i, intent: 'no' };
  if (i.intent === 'dont_have' || i.intent === 'skip') {
    // A value already confirmed (asked again after "go back") is never wiped by "I don't know": it is kept, and the form goes on.
    if (s.answers[f.id]?.confirmed && s.answers[f.id].value) return reply(s, [line(lang, 'change.kept'), ...afterField(s)]);
    s.answers[f.id] = { value: '', confirmed: false, skipped: true };
    const say = afterField(s);
    return reply(s, [line(lang, 'help.dont_have'), ...say]);
  }

  if (s.awaiting === 'confirm') {
    // A question at a read-back ("આ શેના માટે જોઈએ?") is answered, never taken as a corrected value, whatever its label.
    const asked = i.intent === 'value' || i.intent === 'unknown' ? questionInValue(f, i) : null;
    if (asked) return isCheckIn(asked.faq) ? checkInTurn(s, asked) : reply(s, answered(s, asked));
    return confirmUnsure(s, f, i);
  }
  s.fixing = null; // a name correction never outlives its read-back

  // awaiting a value
  if (i.intent === 'value' || i.intent === 'unknown' || i.intent === 'yes' || i.intent === 'no' || i.intent === 'set') {
    const asked = questionInValue(f, i);
    if (asked) return isCheckIn(asked.faq) ? checkInTurn(s, asked) : reply(s, answered(s, asked));
    const parsed = parseValue(f, i);
    if (parsed) {
      s.awaiting = 'confirm';
      holdPending(s, parsed);
      s.retries = 0;
      return reply(s, readbackHeard(s, f, i));
    }
    s.retries += 1;
    // After "please say it slowly", an unclear value is the second failure too.
    if (s.unsure?.field === f.id && s.unsure.misses >= 1) s.unsure.misses += 1;
    const say: Say[] = [line(lang, `invalid.${f.type}`)];
    if (offersTyping(s)) say.push(retryLine(s, f));
    return reply(s, say, 'confused');
  }
  return reply(s, promptFor(s));
}

/**
 * The review. "Yes", or send / submit / done / print: the form is confirmed and goes to the counter. The step stays PRINT
 * (the end of the form); the token page sends it, and offers the print sheet if sending fails. A form with answers missing
 * (skipped, or never confirmed) is not sent: the server would refuse it. It goes to the print sheet, which marks what is
 * missing for the employee (review.missing has said one will help).
 * Nothing is said between the yes and the next screen, so the token shows one save after the yes: the review's question
 * already carried the declaration ("if everything is correct and true…"), the review card shows it in full, and the token
 * screen (or the print sheet) speaks for itself. A change is handled before this (changeStep).
 */
function reviewStep(s: Session, i: Interp): Out {
  if (i.intent === 'yes' || i.intent === 'print') {
    s.step = 'PRINT';
    return reply(s, [], 'happy', { navigate: missingFields(s).length ? 'print' : 'submit' });
  }
  // Neither a send nor a change ("send me a copy", "let me check first", "done?"): how to send, or what to change.
  if (i.intent === 'unknown') return reply(s, [line(s.lang, 'review.confirm')]);
  return reply(s, [line(s.lang, 'review.change')]);
}

/**
 * While stopped at a failed rule check: "change my answer", "go back" or "I said it wrong" (the "Change my answer" button
 * sends "back") returns to that question, before or after the helper is called; repeat, slow and a plain "why?" explain the
 * rule again; a question about a paper or field is answered first; anything else gets one short line with the options.
 * Language, questions and the helper are handled first (turn). The words decide whatever label the sentence got: a model may call
 * "no, I said it wrong" a "no" or "change my answer" a change.
 */
function blockedStep(s: Session, i: Interp): Out {
  if (i.intent === 'back' || i.intent === 'change' || saysWrong(i.text) || takesBackAnswer(i.text)) {
    s.blocked = false;
    return reply(s, [line(s.lang, 'gate.again'), ...promptFor(s)]);
  }
  if (i.intent === 'slow') return reply(s, blockedSays(s), 'speaking', { slow: true });
  if (i.intent === 'repeat') return reply(s, blockedSays(s));
  if (i.intent === 'why' || i.intent === 'what' || i.intent === 'where') return reply(s, answered(s, i));
  return reply(s, [line(s.lang, paperStop(s) ? 'stop.options' : 'gate.options')], 'confused');
}

/**
 * Stopped at a paper (paperStop): "I have it after all", "I found the old certificate", or the card's button (a "doc" turn
 * naming it, with no words) brings the paper back, and the papers step goes on; so does a paper listed in its place, said or
 * tapped. "Go back" or "I said it wrong" asks about the paper again. Other papers named meanwhile are noted, and the stop
 * stays. Null for anything else: the helper, questions, repeat and the rest are handled as at a failed rule check.
 */
function stopTurn(s: Session, sk: Skill, d: SkillDoc, i: Interp): Out | null {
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

/** Speech recognition below FLAG_BELOW. A value typed or tapped carries no confidence and counts as sure. */
const heardUnsurely = (i: Interp): boolean => i.intent !== 'set' && i.confidence !== undefined && i.confidence < FLAG_BELOW;

/** Low-confidence ladder, step 1: a value heard unsurely is read back as "Did you say …?". Either way it still needs a yes. */
function readbackHeard(s: Session, f: SkillField, i: Interp): Say[] {
  const misses = s.unsure?.field === f.id ? s.unsure.misses : 0;
  if (!heardUnsurely(i)) {
    if (s.unsure?.field === f.id) s.unsure.pending = false;
    return readback(s, f);
  }
  s.unsure = { field: f.id, pending: true, misses };
  return doubtReadback(s, f);
}

/** The second failure: offer the input this field has (the keypad for a registration number, else typing) and the desk helper. */
const retryLine = (s: Session, f: SkillField): Say => line(s.lang, f.type === 'regno' ? 'retry.keypad' : 'retry.type');

/** "Did you say …?" for the value waiting for a yes. A name still spells its first word; a name correction asks its own question. */
function doubtReadback(s: Session, f: SkillField): Say[] {
  const fix = activeFix(s, f);
  if (fix) return fixPrompt(s, fix);
  const d = describeValue(s, f, { value: s.pending ?? '', latin: s.pendingLatin, local: s.pendingLocal });
  const spelled = f.type === 'person_name' ? spellWord(d.names?.latin ?? '') : '';
  return [spelled ? line(s.lang, 'readback.unsure.person_name', { spelled, value: d.spoken }) : line(s.lang, 'readback.unsure', { value: d.spoken })];
}

/** The same turn with its read-back asked as "Did you say …?", for a value heard unsurely. "Got it" is dropped: it was not sure. */
function asDoubt(out: Out, f: SkillField): Out {
  const isReadback = (x: Say) => x.key.startsWith('readback.') && !x.key.startsWith('readback.unsure');
  if (!out.say.some(isReadback)) return out;
  return { ...out, say: [...out.say.filter((x) => !isReadback(x) && x.key !== 'fix.got'), ...doubtReadback(out.session, f)] };
}

/** "No" with nothing new in it ("no", "no, that's wrong"). For a name, anything that says nothing about the name. */
function plainNoTo(s: Session, f: SkillField, i: Interp): boolean {
  if (i.intent !== 'no') return false;
  if (f.type === 'person_name') {
    const r = correctName(pendingName(s), i.text || i.value || '');
    return r.kind === 'unclear' && !!r.nothing;
  }
  if (saysOnlyNo(i.text)) return true; // "no, that's wrong" is never a new purpose or place
  const rest = stripPolarity(i.text);
  if (f.type === 'date' && s.pending && correctDate(s.pending, rest)) return false; // "no, the 16th"
  return !parseValue(f, { ...i, intent: 'value', text: rest, value: undefined });
}

/**
 * Low-confidence ladder, steps 2 and 3: a plain "no" to a value heard unsurely asks the person to say it slowly;
 * the second time, Mitra offers typing and the desk helper. Everything else is the normal read-back answer.
 */
function confirmUnsure(s: Session, f: SkillField, i: Interp): Out {
  const doubt = s.unsure?.field === f.id ? s.unsure : undefined;
  // "No" with no new value in it ("no", "no, that's wrong") is a miss; "no, it is Aarav" is a correction.
  const plainNo = plainNoTo(s, f, i);
  // A yes or no heard too unsurely to act on (below ASK_BELOW) is asked again; the value keeps waiting.
  if ((i.intent === 'yes' || plainNo) && i.confidence !== undefined && i.confidence < ASK_BELOW) {
    return reply(s, [line(s.lang, 'confirm.unsure'), ...(doubt?.pending ? doubtReadback(s, f) : readback(s, f))], 'confused');
  }
  if (doubt?.pending && plainNo) {
    s.awaiting = 'value';
    clearPending(s);
    s.unsure = { field: f.id, pending: false, misses: doubt.misses + 1 };
    if (s.unsure.misses < TRIES_BEFORE_TYPING) return reply(s, [line(s.lang, 'unsure.slow'), askSay(s, f)], 'speaking', { slow: true });
    return reply(s, [retryLine(s, f)], 'confused');
  }
  // A plain "no" to a sure read-back goes on to confirmStep: for a name of two or more words it asks which part is wrong.
  const beforeIdx = s.fieldIdx;
  const before = s.pending;
  const out = confirmStep(s, f, i);
  const n = out.session;
  // The value was kept, and its doubt with it. A yes to "which part is wrong?" keeps nothing, so the doubt stays.
  if (n.step !== 'FIELDS' || n.fieldIdx !== beforeIdx) {
    if (n.unsure?.field === f.id) delete n.unsure;
    return out;
  }
  if (n.awaiting !== 'confirm') return out;
  if (n.pending !== before) {
    // A spoken correction is judged like any other value: heard unsurely, the ladder carries on from here.
    if (heardUnsurely(i)) n.unsure = { field: f.id, pending: true, misses: doubt?.misses ?? 0 };
    else if (doubt) doubt.pending = false;
  }
  // Whatever is read back while the value is in doubt is asked as "Did you say …?".
  return n.unsure?.field === f.id && n.unsure.pending ? asDoubt(out, f) : out;
}

/**
 * A request for a form, from a tap, a chip or a sentence. A ready form goes to its confirm question; a catalogue entry
 * without a pack gets the office that handles it, never rules or papers. Several equal matches are offered as choices.
 */
function routeStep(s: Session, i: Interp): Out {
  const lang = s.lang;
  let id = catalogueEntry(i.value) || getSkill(i.value ?? null) ? (i.value as string) : null;
  // The model found the request fits several forms equally: ask which one, as the word rules would.
  const offered = offeredForms(i);
  if (!id && offered.length > 1) {
    s.skillId = null;
    s.step = 'WELCOME';
    s.choices = offered;
    return reply(s, [whichOne(lang, offered)]);
  }
  if (!id && s.choices?.length) id = pickFromChoices(s.choices, i.text);
  const r = id || !i.text ? null : routeRequest(i.text);
  id = id ?? r?.pick ?? null;
  if (id) {
    s.choices = undefined;
    const sk = getSkill(id);
    const office = officeNote(lang, id);
    if (sk && sk.status === 'ready') {
      s.skillId = sk.id;
      s.step = 'REQUEST';
      return reply(s, [...office, line(lang, sk.confirmKey)]);
    }
    s.skillId = null;
    s.step = 'WELCOME';
    return reply(s, [line(lang, 'catalogue.planned', { service: titleOf(lang, id) }), ...office]);
  }
  s.skillId = null;
  s.step = 'WELCOME';
  if (r && r.choices.length > 1) s.choices = r.choices;
  if (s.choices?.length) return reply(s, [whichOne(lang, s.choices)], r && r.choices.length > 1 ? 'speaking' : 'confused');
  return reply(s, [welcomeOptions(lang)], 'confused');
}

/** The forms the model offered for an unclear request: known catalogue ids only, at most three. */
function offeredForms(i: Interp): string[] {
  return Array.from(new Set((i.choices ?? []).filter((id) => !!catalogueEntry(id) || !!getSkill(id)))).slice(0, MAX_FORM_CHOICES);
}

/** The forms a request made part-way through a form names: the one form (by id or by its words), or the forms it fits equally. */
function switchTarget(i: Interp): string[] {
  if (i.value && (catalogueEntry(i.value) || getSkill(i.value))) return [i.value];
  const offered = offeredForms(i);
  if (offered.length) return offered;
  const r = i.text ? routeRequest(i.text) : null;
  return r?.pick ? [r.pick] : (r?.choices ?? []).slice(0, MAX_FORM_CHOICES);
}

/** The offer to switch, while it waits for its yes or no: to the one form named, or out of this one to choose another. */
const switchOffer = (s: Session): Say =>
  s.switchTo?.length === 1 ? line(s.lang, 'switch.offer', { form: titleOf(s.lang, s.switchTo[0]) }) : line(s.lang, 'switch.offer_other');

/**
 * Another form asked for part-way through this one. The form already being filled says so; a form Mitra cannot fill yet
 * gets its office, as at the start; any other is offered as a switch, with a warning that the answers given so far will not
 * carry over. Nothing else changes until the person says yes.
 */
function offerSwitch(s: Session, ids: string[]): Out {
  const lang = s.lang;
  const others = ids.filter((id) => id !== s.skillId);
  if (ids.length && !others.length && s.skillId) {
    s.switchTo = null;
    const said = [line(lang, 'switch.same', { form: titleOf(lang, s.skillId) })];
    return reply(s, [...said, ...resume(s, said)]);
  }
  if (others.length === 1 && getSkill(others[0])?.status !== 'ready') {
    s.switchTo = null;
    const said = [line(lang, 'catalogue.planned', { service: titleOf(lang, others[0]) }), ...officeNote(lang, others[0])];
    return reply(s, [...said, ...resume(s, said)]);
  }
  s.switchTo = others;
  return reply(s, [switchOffer(s)]);
}

/**
 * The answer to the offer to switch. Yes starts the other form afresh (its first rule question, or its papers), keeping only
 * the language, the helper call and the privacy note; several forms, or none named, go back to the choice of form. No goes back
 * to the question that was waiting, with nothing changed. Anything else asks again.
 */
function switchStep(s: Session, i: Interp): Out {
  const lang = s.lang;
  const ids = s.switchTo ?? [];
  if (i.intent === 'yes') {
    const n = newSession(lang);
    if (s.helper) n.helper = true;
    if (s.privacyWarned) n.privacyWarned = true;
    const sk = ids.length === 1 ? getSkill(ids[0]) : null;
    if (!sk) {
      if (ids.length) n.choices = ids;
      return reply(n, [ids.length ? whichOne(lang, ids) : welcomeOptions(lang)]);
    }
    n.skillId = sk.id;
    n.step = sk.gates.length ? 'GATES' : 'DOCS';
    return reply(n, [line(lang, 'switch.started', { form: titleOf(lang, sk.id) }), ...officeNote(lang, sk.id), ...promptFor(n)], 'happy');
  }
  if (i.intent === 'no' || i.intent === 'back') {
    s.switchTo = null;
    return reply(s, [line(lang, 'switch.stay'), ...resume(s, [])]);
  }
  if (i.intent === 'repeat' || i.intent === 'slow') return reply(s, [switchOffer(s)], 'speaking', i.intent === 'slow' ? { slow: true } : {});
  // "पता नहीं" decides nothing here either: the desk helper is offered, and the offer is made again.
  return reply(s, [line(lang, i.intent === 'unknown' && saysDontKnow(i.text) ? 'yesno.dont_know' : 'yesno.unclear'), switchOffer(s)], 'confused');
}

/** A value for this field from what came in: a field the model tagged, then its value, then the whole sentence. */
function parseValue(f: SkillField, i: Interp): Parsed | null {
  if (i.intent === 'set') {
    const latin = (i.latin ?? '').trim();
    const local = (i.local ?? '').trim();
    if (!latin && !local) return null;
    const value = local || latin;
    return { value, latin: (latin || toLatin(local)).toUpperCase(), local: local || toGujarati(latin) };
  }
  const candidates = [i.fields?.[f.id], i.value, i.text].filter((x): x is string => !!x);
  for (const c of candidates) {
    const p = parseByType(f.type, c);
    if (p) return f.type === 'person_name' ? nameParsed(p) : p;
  }
  return null;
}

function confirmStep(s: Session, f: SkillField, i0: Interp): Out {
  const lang = s.lang;
  // A change aimed at this value is a correction of it, handled like "no, ...".
  const i: Interp = i0.intent === 'change' ? { ...i0, intent: 'no' } : i0;
  if (i.intent === 'spell' && f.type === 'person_name') {
    const latin = s.pendingLatin ?? toLatin(s.pending ?? '');
    const spelled = latin.split(/\s+/).map((w) => spellLetters(w).join(', ')).join(' . ');
    return reply(s, [line(lang, 'name.spell', { spelled }), ...readback(s, f)]);
  }
  // Names: "no, Rudra with two As", "the surname is Shah". The words decide, whatever label the sentence got.
  const named = f.type === 'person_name' && i.intent !== 'set' ? nameStep(s, f, i) : null;
  if (named) return named;
  if (i.intent === 'yes') {
    s.answers[f.id] = { value: s.pending ?? '', confirmed: true, latin: s.pendingLatin ?? undefined, local: s.pendingLocal ?? undefined };
    const say = afterField(s);
    return reply(s, say, (s.step as string) === 'REVIEW' ? 'happy' : 'speaking');
  }
  // "no, it is B 2019 04821", a bare new value, or two typed spellings: all count as a correction, never as a dead end.
  let candidate: Interp = i;
  if (i.intent === 'no') {
    const rest = stripPolarity(i.text);
    // "Change the purpose to school fees" at its read-back: only "school fees" can be the new text.
    candidate = { ...i, intent: 'value', text: f.type === 'text' && i0.intent === 'change' ? stripChangeWords(rest) : rest, value: undefined };
    if (!rest || saysOnlyNo(i.text)) return plainNo(s, f);
  }
  const valueLike = candidate.intent === 'value' || candidate.intent === 'unknown' || candidate.intent === 'set';
  // Yes and no words that decided nothing ("ચાલશે?", "theek hai?", "haan nahi") are never a new value.
  if (candidate.intent === 'unknown' && plainYesNo(candidate.text)) return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
  if (valueLike && (f.type !== 'person_name' || candidate.intent === 'set')) {
    const parsed = parseValue(f, candidate);
    if (parsed) {
      holdPending(s, parsed);
      s.fixing = null;
      return reply(s, readback(s, f));
    }
    // "No, the 16th", "No, September" or "no, sixteenth": only that part of the date changes.
    const date = f.type === 'date' && s.pending ? correctDate(s.pending, candidate.text) : null;
    if (date) {
      s.pending = date;
      return reply(s, readback(s, f));
    }
  }
  // A no with nothing usable after it ("no, wrong number", "change the date") is a plain no: ask for the value again.
  if (i.intent === 'no') return plainNo(s, f);
  return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * A plain no to a read-back ("no", "No, that's wrong", "ના, ખોટું છે", "गलत है"): the value is asked for again. The second
 * time for the same field, Mitra offers the keypad or typing and the desk helper instead (the failure ladder).
 */
function plainNo(s: Session, f: SkillField): Out {
  s.awaiting = 'value';
  clearPending(s);
  s.fixing = null;
  const misses = (s.unsure?.field === f.id ? s.unsure.misses : 0) + 1;
  s.unsure = { field: f.id, pending: false, misses };
  if (misses >= TRIES_BEFORE_TYPING) return reply(s, [retryLine(s, f)], 'confused');
  return reply(s, [askSay(s, f)]);
}

/**
 * A spoken correction of a name at its read-back. It applies to the person's own words whether the sentence was
 * labelled no, value or unknown, and never confirms: the corrected name is read back and still needs a yes.
 * Returns null when this turn is not a correction (a plain yes, a bare no to a one-word name, another intent).
 */
function nameStep(s: Session, f: SkillField, i: Interp): Out | null {
  const lang = s.lang;
  const fix = activeFix(s, f);
  const focus = fix && fix !== 'which' ? fix : undefined;
  const cur = pendingName(s);
  const words = nameWords(cur);
  const text = i.text || i.value || '';
  const rest = stripPolarity(text);
  const ask = (part: 'which' | NameSpot) => {
    s.fixing = { field: f.id, pending: s.pending ?? '', part };
    return fixPrompt(s, part);
  };
  let r: NameCorrection;
  if (i.intent === 'yes') {
    // "Yes, but the surname is Shah" still corrects; a plain yes keeps the value.
    r = rest ? correctName(cur, text, { focus, strict: true, choosing: fix === 'which' }) : { kind: 'unclear' };
    if (r.kind === 'unclear') {
      if (!fix) return null;
      // A yes to "which part is wrong?" is not a yes to the name: read it back again.
      s.fixing = null;
      return reply(s, readback(s, f));
    }
  } else if (i.intent === 'no' || i.intent === 'value' || i.intent === 'unknown') {
    // "The whole name", "both", "આખું", "पूरा": every word is wrong, so the whole name is asked for again.
    if (rest && meansWholeName(rest)) {
      s.retries = 0;
      return plainNo(s, f);
    }
    // "No, that's wrong" and "गलत है" say nothing more than a bare no.
    if (!rest || (i.intent === 'no' && saysOnlyNo(text))) {
      // A bare no: ask which part is wrong, so the rest of the name is not lost. A second bare no asks for the whole name.
      if (fix || words.length < 2) return null;
      s.retries = 0;
      return reply(s, ask('which'));
    }
    const opts = { focus, choosing: fix === 'which' };
    r = correctName(cur, text, opts);
    if (r.kind === 'unclear' && i.value && i.value !== text) r = correctName(cur, i.value, opts);
  } else return null;

  if (r.kind === 'changed') {
    holdPending(s, r.name);
    s.fixing = null;
    s.retries = 0;
    return reply(s, [line(lang, 'fix.got', { spelled: spellChanged(words, r.changed) }), ...readback(s, f, true)]);
  }
  // A reply that says nothing about the name ("next", "go ahead") is not a correction: ask for a yes or no, as at any read-back.
  if (r.kind === 'unclear' && r.nothing && !fix && i.intent !== 'no') return reply(s, [line(lang, 'yesno.unclear'), ...readback(s, f)], 'confused');
  s.retries = r.kind === 'point' ? 0 : s.retries + 1;
  if (r.kind === 'point') return reply(s, ask(r.spot));
  if (words.length < 2) return reply(s, [line(lang, 'invalid.person_name')], 'confused');
  const say = ask(focus ?? 'which');
  if (s.retries >= TRIES_BEFORE_TYPING) say.push(line(lang, 'noheard2'));
  return reply(s, say, 'confused');
}

/**
 * The words of a corrected name that changed, spelled letter by letter for "Got it: …". A change only in the Gujarati or
 * Hindi spelling has no new letters to spell, so that word is said as is.
 */
function spellChanged(oldWords: NameWord[], changed: NameWord[]): string {
  const old = new Set(oldWords.map((w) => w.latin));
  return changed.map((w) => (old.has(w.latin) ? w.value : spellWord(w.latin) || w.value)).join(', ');
}

/** While a name is being corrected: its words as tap targets, and the one being asked about. Null otherwise. */
export function nameFix(s: Session): { words: { local: string; latin: string }[]; chosen: number | null } | null {
  const f = currentField(s);
  const fix = f ? activeFix(s, f) : null;
  if (!fix) return null;
  return { words: nameWords(pendingName(s)).map((w) => ({ local: w.local, latin: w.latin })), chosen: fix === 'which' || fix.insert ? null : fix.at };
}

/** A tap on one word of the name at its read-back: Mitra asks for that word again. */
export function pickNamePart(s0: Session, idx: number): Out {
  const s = clone(s0);
  const f = currentField(s);
  if (!f || f.type !== 'person_name' || s.step !== 'FIELDS' || s.awaiting !== 'confirm' || !s.pending || !nameWords(pendingName(s))[idx]) return reply(s, promptFor(s));
  s.fixing = { field: f.id, pending: s.pending, part: { at: idx } };
  s.retries = 0;
  return reply(s, fixPrompt(s, { at: idx }));
}

/* ------------------------------ changing a detail ------------------------------ */

const isFilled = (s: Session, id: string): boolean => !!s.answers[id]?.confirmed && !!s.answers[id].value;

/** Where the person is now, to come back to once a change is kept or called off. */
function snapshot(s: Session): EditReturn {
  return {
    step: s.step === 'REVIEW' ? 'REVIEW' : 'FIELDS',
    fieldIdx: s.fieldIdx,
    awaiting: s.awaiting,
    pending: s.pending,
    pendingLatin: s.pendingLatin,
    pendingLocal: s.pendingLocal,
    fixing: s.fixing ?? null,
    ...(s.unsure ? { unsure: { ...s.unsure } } : {}),
  };
}

interface Target {
  id?: string;
  /** Fields that fit equally well, to offer as chips. */
  candidates: string[];
  /** The words that named the field, dropped before reading the new value. */
  used: string[];
  /** Named by the sentence itself (its words, a tap, or the model), not guessed from where the person is. */
  sure: boolean;
}

/**
 * Which field a change is about. A field's own words (its label or the pack's words for it: "buyer", "tenement") come first;
 * then a tap or the model's target (`field`, or the field id it put in `fields`); then the kind of field ("the
 * name", "the surname"), which picks the value being read back or changed now, or the only filled field of that kind.
 */
function changeTarget(s: Session, sk: Skill, i: Interp): Target {
  const ids = sk.fields.map((f) => f.id);
  const m = matchField(sk, i.text);
  const base = { candidates: m.candidates, used: m.used };
  if (m.id && !m.byType) return { ...base, id: m.id, sure: true };
  // Only a change carries its own target: on any other label, `field` may be the offline rules' guess left by the merge.
  if (i.intent === 'change' && i.field && ids.includes(i.field)) return { ...base, id: i.field, sure: true };
  const tagged = i.intent === 'change' ? Object.keys(i.fields ?? {}).filter((id) => ids.includes(id)) : [];
  const cur = s.step === 'FIELDS' ? currentField(s) : null;
  if (tagged.length) return { ...base, id: tagged.find((id) => id !== cur?.id) ?? tagged[0], sure: true };
  if (m.id) return { ...base, id: m.id, sure: true };
  if (cur && m.candidates.includes(cur.id) && (s.awaiting === 'confirm' || s.edit?.field === cur.id || isFilled(s, cur.id))) return { ...base, id: cur.id, sure: false };
  const filled = m.candidates.filter((id) => isFilled(s, id));
  return { ...base, ...(filled.length === 1 ? { id: filled[0] } : {}), sure: false };
}

/** The new value the model copied out for a change (`fields[id]`, or `value`), only if it is in what was said. */
function modelChangeValue(sk: Skill, f: SkillField, i: Interp): string {
  const v = i.fields?.[f.id] ?? (i.value && !sk.fields.some((x) => x.id === i.value) ? i.value : '');
  return v && (!i.text || groundedIn(f.type, v, i.text)) ? v : '';
}

/**
 * A change to another detail, or to this one, at any time during the fields or at the review: "change the surname to Shah",
 * "surname galat hai, Shah hai", "અટક બદલો, શાહ કરો", "the registration number is wrong", "change the buyer's name".
 * Returns the reply, or the same turn to be read as an answer to the current question, or null when the turn is not a change.
 * A new value is validated and read back like any other, and needs a yes; afterwards Mitra goes back to where the person was.
 */
function changeStep(s: Session, sk: Skill, i: Interp): { out: Out } | { as: Interp } | null {
  const lang = s.lang;
  const cur = s.step === 'FIELDS' ? currentField(s) : null;
  const edit = s.edit ?? null;
  const choosing = !!edit && edit.field === null;
  // While a change is under way, "leave it", "never mind" or "back" goes back with nothing changed. At the question of the
  // detail being changed (or "Which detail?"), so do "keep it", "it's fine", a yes, a plain no, "I don't know" and "skip":
  // a confirmed value is never wiped by them.
  if (edit) {
    const atQuestion = choosing || (s.awaiting === 'value' && cur?.id === edit.field);
    // A plain "no" there is "no, don't change it", not a value.
    const keep = i.intent === 'yes' || i.intent === 'no' || i.intent === 'dont_have' || i.intent === 'skip' || saysOnlyNo(i.text) || keepsAsIs(i.text, true);
    if (i.intent === 'back' || i.intent === 'skip' || keepsAsIs(i.text) || (atQuestion && keep)) return { out: reply(s, endEdit(s, 'kept')) };
  }
  const target = changeTarget(s, sk, i);
  // A free-text answer ("for my name change at school", "the income on my old certificate was wrong, I need it for a loan")
  // may name another detail: at a text field's question it is the answer, not a change.
  const textAnswer = !choosing && s.awaiting === 'value' && cur?.type === 'text';
  const asked = i.intent === 'change' && !(textAnswer && target.id !== cur?.id && longAnswer(i.text, target.used));
  // A detail named without "change": at the review ("the name", "નામ"), in answer to "Which detail?", or, while another
  // value is asked or read back, with words that ask for a change or say it is wrong ("no, the date is wrong").
  const loose = i.intent === 'no' || i.intent === 'unknown' || i.intent === 'value';
  const named = !!target.id && loose && (s.step === 'REVIEW' || choosing || (!textAnswer && target.sure && target.id !== cur?.id && changeCue(i.text)));
  if (i.intent === 'change' && !asked) return { as: { ...i, intent: 'value', field: undefined, value: undefined, fields: undefined } };
  if (!asked && !named) {
    // At the question of a confirmed name (being changed, or asked again after "go back"), "the surname is Mehta" or
    // "Rudra with two As" still corrects that name rather than becoming a whole new one.
    if (cur?.type === 'person_name' && s.awaiting === 'value' && !choosing && loose && isFilled(s, cur.id)) {
      const old = s.answers[cur.id];
      const r = correctName({ value: old.value, latin: old.latin ?? toLatin(old.value), local: old.local ?? toGujarati(old.value) }, i.text);
      if (r.kind === 'changed' || r.kind === 'point') return { out: reply(s, applyChange(s, sk, cur, i, [])) };
    }
    if (choosing) {
      // Not an answer to "Which detail?": a plain no calls it off; anything else is read as usual.
      if (i.intent === 'no' || saysOnlyNo(i.text)) return { out: reply(s, endEdit(s, 'kept')) };
      s.edit = edit.from ? { field: edit.from, back: edit.back } : null;
    }
    return null;
  }
  if (!target.id) {
    // "Change it" while a value is read back corrects that value.
    if (cur && s.awaiting === 'confirm' && !choosing && (!target.candidates.length || target.candidates.includes(cur.id))) return null;
    if (s.step === 'REVIEW') return { out: reply(s, [line(lang, 'review.change')]) };
    const filled = sk.fields.filter((f) => isFilled(s, f.id)).map((f) => f.id);
    const offer = target.candidates.filter((id) => filled.includes(id));
    if (!filled.length) return { out: reply(s, [line(lang, 'change.none'), ...promptFor({ ...s, edit: null })]) };
    s.edit = { field: null, back: edit?.back ?? snapshot(s), offer: offer.length ? offer : filled, ...(edit?.field ? { from: edit.field } : edit?.from ? { from: edit.from } : {}) };
    return { out: reply(s, [line(lang, 'change.which')]) };
  }
  const idx = sk.fields.findIndex((f) => f.id === target.id);
  const f = sk.fields[idx];
  if (cur && f.id === cur.id) {
    if (choosing) {
      // "Which detail?" answered with the one already on screen: carry on with it.
      s.edit = edit.from ? { field: edit.from, back: edit.back } : null;
      return { out: reply(s, promptFor(s)) };
    }
    // The value read back now: a correction of it (confirmStep reads "change" as "no, ...").
    if (s.awaiting === 'confirm') return null;
    // The question on screen: a confirmed value is changed in place ("change the surname to Shah" after "go back"); otherwise
    // the words are the answer ("the correct name is Aarav Patel", "change it to 16 August 2019").
    if (isFilled(s, f.id) || edit?.field === f.id) return { out: reply(s, applyChange(s, sk, f, i, target.used)) };
    const said = stripChangeWords(i.text, target.used);
    if (!said && !modelChangeValue(sk, f, i)) return { out: reply(s, promptFor(s)) };
    return { as: { ...i, intent: 'value', text: said, field: undefined } };
  }
  return { out: reply(s, startEdit(s, sk, idx, i, target.used)) };
}

/** LONG_ANSWER_WORDS or more words left once the change words and the detail's words are gone: a sentence of its own, not a change. */
function longAnswer(text: string, used: string[]): boolean {
  return stripChangeWords(text, used).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= LONG_ANSWER_WORDS;
}

/** Goes to another field to change it, remembering where the person was. Says which detail it is, then reads back or asks. */
function startEdit(s: Session, sk: Skill, idx: number, i: Interp, used: string[]): Say[] {
  const f = sk.fields[idx];
  s.edit = { field: f.id, back: s.edit?.back ?? snapshot(s) };
  s.step = 'FIELDS';
  s.fieldIdx = idx;
  s.awaiting = 'value';
  clearPending(s);
  s.fixing = null;
  s.retries = 0;
  if (s.unsure && s.unsure.field !== f.id) delete s.unsure;
  delete s.prefill[f.id];
  return [line(s.lang, 'change.start', { field: t(s.lang, f.labelKey).replace(/[.।]+$/u, '') }), ...applyChange(s, sk, f, i, used)];
}

/**
 * The new value for a field being changed, from what was said: a part of a confirmed name ("the surname is Shah",
 * lib/corrections.ts), a part of a confirmed date ("the 16th"), or a whole new value; each is validated and read back.
 * With nothing new said, the field's question is asked, and the confirmed value stays until a new one is confirmed.
 */
function applyChange(s: Session, sk: Skill, f: SkillField, i: Interp, used: string[]): Say[] {
  const lang = s.lang;
  const old = isFilled(s, f.id) ? s.answers[f.id] : null;
  const said = stripChangeWords(i.text, used);
  const fromModel = modelChangeValue(sk, f, i);
  // Only the words that named the field are dropped for a name: "surname", "first name" and "father's name" stay for corrections.
  const nameSaid = i.text
    .split(/\s+/)
    .filter((w) => !used.includes(w.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}']+/gu, '')))
    .join(' ');
  const hold = (v: { value: string; latin?: string | null; local?: string | null }) => {
    s.awaiting = 'confirm';
    holdPending(s, v);
    s.fixing = null;
  };
  const ask = (): Say[] => {
    s.awaiting = 'value';
    clearPending(s);
    s.fixing = null;
    return [askSay(s, f)];
  };
  if (f.type === 'person_name') {
    if (old) {
      const was: NameValue = { value: old.value, latin: old.latin ?? toLatin(old.value), local: old.local ?? toGujarati(old.value) };
      if (meansWholeName(said) || meansWholeName(nameSaid)) return ask();
      let r = correctName(was, nameSaid);
      if (r.kind === 'unclear' && fromModel) r = correctName(was, fromModel);
      if (r.kind === 'changed') {
        hold(r.name);
        const spelled = spellChanged(nameWords(was), r.changed);
        // Heard unsurely, the new name is asked as "Did you say …?", with no "Got it".
        const heard = readbackHeard(s, f, i);
        return s.unsure?.field === f.id && s.unsure.pending ? heard : [line(lang, 'fix.got', { spelled }), ...readback(s, f, true)];
      }
      if (r.kind === 'point' || (r.kind === 'unclear' && !r.nothing)) {
        // "Change the surname": the confirmed name is read back part by part. "What should Patel be?"
        hold(was);
        const part = r.kind === 'point' ? r.spot : 'which';
        s.fixing = { field: f.id, pending: was.value, part };
        return fixPrompt(s, part);
      }
    }
    const p = (fromModel && parseByType('person_name', fromModel)) || (said ? parseByType('person_name', said) : null);
    if (p) {
      hold(nameParsed(p));
      return readbackHeard(s, f, i);
    }
    return ask();
  }
  for (const c of [fromModel, f.type === 'text' ? said : i.text]) {
    const p = c ? parseByType(f.type, c) : null;
    if (p) {
      hold(p);
      return readbackHeard(s, f, i);
    }
  }
  // "Change the date to the 16th": only that part of the confirmed date changes.
  const date = f.type === 'date' && old ? correctDate(old.value, i.text) ?? (fromModel ? correctDate(old.value, fromModel) : null) : null;
  if (date) {
    hold({ value: date });
    return readbackHeard(s, f, i);
  }
  return ask();
}

/**
 * The end of a change: back to exactly where the person was (the question or read-back they were on, or the review), never
 * an early jump to the review. `kept` means it was called off and nothing changed.
 */
function endEdit(s: Session, how: 'saved' | 'kept'): Say[] {
  const back = s.edit?.back;
  s.edit = null;
  s.retries = 0;
  s.fixing = null;
  if (!back || back.step === 'REVIEW') {
    s.step = 'REVIEW';
    s.awaiting = 'value';
    clearPending(s);
    if (how === 'saved') return reviewSays(s);
    return [line(s.lang, 'change.kept'), line(s.lang, missingFields(s).length ? 'review.missing' : 'review.done')];
  }
  s.step = 'FIELDS';
  s.fieldIdx = back.fieldIdx;
  s.awaiting = back.awaiting;
  s.pending = back.pending;
  s.pendingLatin = back.pendingLatin;
  s.pendingLocal = back.pendingLocal;
  s.fixing = back.fixing ?? null;
  if (back.unsure) s.unsure = back.unsure;
  else if (s.unsure && s.unsure.field !== currentField(s)?.id) delete s.unsure;
  const lead = line(s.lang, how === 'kept' ? 'change.kept' : 'change.back');
  const f = currentField(s);
  // The question they were on has been answered meanwhile: go on from it.
  if (f && s.awaiting === 'value' && s.answers[f.id]?.confirmed) return [lead, ...nextField(s)];
  if (s.awaiting === 'confirm' && !s.pending) s.awaiting = 'value';
  return [lead, ...promptFor(s)];
}

/** While "Which detail do you want to change?" waits: the filled fields to offer as chips, with their values. Empty otherwise. */
export function changeChoices(s: Session): { id: string; label: string; value: string }[] {
  const sk = skillOf(s);
  if (!sk || s.step !== 'FIELDS' || !s.edit || s.edit.field !== null) return [];
  const ids = s.edit.offer?.length ? s.edit.offer : sk.fields.filter((f) => isFilled(s, f.id)).map((f) => f.id);
  return sk.fields.filter((f) => ids.includes(f.id)).map((f) => ({ id: f.id, label: t(s.lang, f.labelKey), value: rowDisplay(s, f) }));
}

function docsStep(s: Session, sk: Skill, i: Interp): Out {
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

/**
 * A tap on an alternative's tile ("I have this one instead"): the paper is covered by that kind of paper, as if it were said.
 * At the papers step the step goes on; elsewhere the waiting question is asked again. Anywhere else nothing changes.
 */
export function pickAlt(s0: Session, docId: string, kind: string): Out {
  return withReason(s0, pickAltTurn(s0, docId, kind));
}

function pickAltTurn(s0: Session, docId: string, kind: string): Out {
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

/**
 * Where each of the form's papers stands: there, covered by something brought instead (`alt`, a kind id from
 * skills/papers.json), missing, or not answered yet. In the form's order. For anything that records the outcome.
 */
export function paperStatus(s: Session): { id: string; status: 'have' | 'alt' | 'missing' | 'unknown'; alt?: string }[] {
  return paperStates(skillOf(s), s);
}

/** The desk helper has come: the "Helper needed" state ends. Quiet, like a tile tap. */
export function helperDone(s0: Session): Session {
  if (!s0.helper) return s0;
  const s = clone(s0);
  s.helper = false;
  return s;
}

/**
 * The papers to bring, for the print page and the review card. `optional` marks a paper needed only if the person has it;
 * `alt` the kind of paper they bring in its place ("Ration card (instead of Address proof)").
 */
export function checklist(s: Session): { id: string; labelKey: string; have: boolean; optional?: boolean; alt?: string }[] {
  const sk = skillOf(s);
  if (!sk) return [];
  return paperStates(sk, s).map((p, n) => {
    const d = sk.documents[n];
    return { id: d.id, labelKey: d.labelKey, have: p.status === 'have' || p.status === 'alt', ...(optionalDoc(d) ? { optional: true } : {}), ...(p.alt ? { alt: p.alt } : {}) };
  });
}

export function qrPayload(s: Session, sk: Skill | null = skillOf(s)): string {
  if (!sk) return '';
  const data: Record<string, string> = {};
  for (const key of sk.print.qrFields) {
    if (key === 'service') data.service = sk.id;
    // A private number never goes in the QR, even when a pack lists it there.
    else if (sk.fields.find((f) => f.id === key)?.sensitive) continue;
    else {
      const a = s.answers[key];
      if (a && a.value) data[key] = a.latin ?? a.value;
    }
  }
  data.sample = QR_SAMPLE_MARK;
  return JSON.stringify(data);
}

/**
 * "Go back to edit" on the token page (or the print page): the same answers return to the review, which asks what to change.
 * Sent again from there, the form keeps its token (the token page sends the same submission id).
 * Only a session at the print step moves; any other comes back as it was, with nothing to say.
 * Any edit in progress from before the print (an `edit` return point, should the session carry one) is dropped, so a
 * stale return cannot carry over into the reopened review.
 */
export function reopenReview(s0: Session): Out {
  const s = clone(s0);
  if (s.step !== 'PRINT' || !skillOf(s)) return reply(s, [], 'idle');
  s.step = 'REVIEW';
  delete s.edit;
  return reply(s, [line(s.lang, 'review.change')]);
}
