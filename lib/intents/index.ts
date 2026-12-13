/*
 * The offline rules that turn a sentence into an intent and its details. Every turn is labelled here first
 * (prepareTurn in lib/turn/route.ts): the label decides whether a model is needed, and stands when there is no model or it
 * fails. lib/turn/ and lib/engine/ also call the helpers below (plainYesNo, pureCommand, sendCheck, docsFromText…).
 *
 * localInterpret is the entry point. In order: a check-in, a "wait" at the start, "what if I don't have X?", an answer
 * and a question in one sentence, then interpretOne (see there). The first rule that gives a reading wins.
 *
 * The word lists live beside their rules: ./yesno.ts, ./commands.ts, ./review.ts, ./fields.ts, ./papers-said.ts,
 * ./questions.ts, ./forms.ts. The end of a list's name says how it is matched (./text.ts): _TOKENS whole words,
 * _PHRASES anywhere, _TERMS Latin whole words and Gujarati or Devanagari anywhere, _PATTERN(S) regular expressions.
 * The two exceptions (the repeat, slow and back commands, and CANCEL_TERMS) say so at their lists.
 */

import type { Interp, Skill, Step } from '../types';
import { routeRequest } from '../catalogue';
import { askingParts, asksInWords, looksLikeQuestion, sentenceParts } from '../asking';
import { COUNTER_FAQ, faqTopic, isCheckIn, matchFaq } from '../faq';
import { KB_EXTRA, kbMatch } from '../kb';
import { QUESTION_INTENTS } from '../modelReply';
import { allKinds, kindsHeard } from '../papers';
import { mentionsNamePart } from '../corrections';
import { aboutHearing, checkIn, checkInOf, noWord, notUnderstood, untagged, waitOpener } from '../checkin';
import { lower, tokenize, has, wordHit, without } from './text';
import { askKind, askKindOf, asksQuestion, WHY_PHRASES, WHAT_PHRASES, asksAboutElse, elseAsked } from './questions';
import { YES_TOKENS, DOC_YES_TOKENS, NEGATION_TOKENS, NO_TOKENS, TURNED_BY_NO_TOKENS, TURNER_TOKENS, IS_NOT_PHRASES, BARE_YES_NO_TOKENS, plainYesNo, saysWrong, SOFT_YES_TOKENS, softYesAsked, willDoAsks, saysDontKnow } from './yesno';
import { asksChange, changeCue, matchField } from './fields';
import { commandIn, onlyCommandWords, SKIP_PHRASES, SPELL_PHRASES, RESTART_PHRASES, commandWords, langAsked, HELP_TERMS, wantsHelper, takesBackAnswer, otherScript } from './commands';
import { sendCheck, type SendCheck } from './review';
import { docsFromText, NEED_PHRASES, saysHave, saysAll, onlySome, PAPER_COUNT_PATTERN, PARTIAL_PATTERN, SAVE_FOR_PATTERN, papersYesOnly, THEM_TOKENS, saysOtherPaper, lackingAsked, asksForOther, altSaid } from './papers-said';
import { formAsked, offTopic } from './forms';

export { askKindOf } from './questions';
export { asksWithoutYes, hearsYesNo, plainYesNo, saysDontKnow, saysNot, saysOnlyNo, saysWrong, softYesAsked, stripPolarity } from './yesno';
export { changeCue, keepsAsIs, matchField, stripChangeWords, type FieldMatch } from './fields';
export { otherScript, pureCommand, takesBackAnswer } from './commands';
export { sendCheck, type SendCheck } from './review';
export {
  asksForOther, asksIfLacking, docsFromText, insteadOf, notAllPapers, onlySome, saysAll, saysBoth, saysDone, saysHave, saysHaveAll, saysHaveIt, saysInstead,
  saysOtherPaper,
} from './papers-said';
export { asksForForm, formsNamed, offTopic } from './forms';

/** Where the conversation is, as the rules need it. */
export interface IntentCtx {
  step: Step;
  /** true when the next input should be a yes or no */
  expectYesNo: boolean;
  /** true when a field value is being asked for or corrected */
  inField: boolean;
  /** The service being filled in, so "I don't have the Aadhaar" can be matched to a paper. */
  skill?: Skill | null;
  /** A name is being asked for or read back: a command word there counts only when nothing else in the sentence could be part of the name. */
  nameField?: boolean;
}

/** Fast, offline interpretation. Works with no keys at all. */
export function localInterpret(text: string, ctx: IntentCtx): Interp {
  const raw = text.trim();
  // A check-in and nothing else ("can you hear me?", "haan, sun rahe ho?", "ek minute"), at any step: answered, never kept
  // as an answer. Checked on the whole sentence first, so a yes said with it is not split off and taken (lib/checkin.ts).
  const check = checkInSaid(raw, ctx);
  if (check) return check;
  // "Wait, change the name", "ek minute, aadhaar nahi hai", "Mitra, naam Rudra Patel hai": how a sentence begins. The
  // rest is read as it is, with no "take your time" and no pause.
  const rest = ctx.step === 'PRINT' ? null : waitOpener(raw, { nameField: ctx.nameField });
  if (rest) return localInterpret(rest, ctx);
  // "What if I don't have the Aadhaar?": a question about that paper at any step of a form, never a no, a paper said missing
  // or a value (lib/engine/alternatives.ts answers it and changes nothing).
  const ifLacking = ctx.step === 'WELCOME' || ctx.step === 'PRINT' ? null : lackingAsked(raw, ctx.skill);
  if (ifLacking) return { text: raw, intent: 'question', faq: 'docs', doc: ifLacking };
  const said = answerAndQuestion(raw, ctx) ?? interpretOne(raw, ctx);
  return hearingTakenAsAnswer(said, raw) || tagTakenAsNo(said, raw, ctx) ? { text: raw, intent: 'unknown' } : said;
}

/**
 * A "no" that is only the "right?" tag at the end: "theek hai na?", "sahi hai na?", "hai na?", "theek hai ki nahi?". The
 * "na" asks; it does not say no, so a rule is not failed nor a value refused on it. Not a yes either: the model, or
 * offline "I didn't catch that". A sentence that says no without its tag ("nahi na", "galat hai na?") keeps its no.
 */
function tagTakenAsNo(i: Interp, raw: string, ctx: IntentCtx): boolean {
  if (i.intent !== 'no' || i.extra) return false;
  const toks = tokenize(raw);
  const rest = untagged(toks, raw);
  return rest.length < toks.length && interpretOne(rest.join(' '), ctx).intent !== 'no';
}

/** Readings that answer a yes or no, the papers, a skip or the send: what a word like "hai" or "che" can wrongly give. */
const PLAIN_ANSWERS = new Set(['yes', 'no', 'doc', 'partial', 'dont_have', 'skip', 'print']);

/**
 * A sentence about hearing, the voice or the mic that is not a whole check-in ("mic mein kuch problem hai?", "network ki
 * wajah se awaaz kat rahi hai") read as a yes, a no or "I have the papers" by its "hai", "che" or "na". It is none of
 * them: it goes to the model, or offline to "I didn't catch that", with nothing changed. A bare yes or no said with one
 * ("haan, meri awaaz phone se aa rahi hai?") is not taken either, as with a check-in; an answer with words of its own
 * said with one ("sab hai, awaaz aa rahi hai?") is kept. Names and free texts: questionInValue in lib/engine/questions.ts.
 */
function hearingTakenAsAnswer(i: Interp, raw: string): boolean {
  if (!PLAIN_ANSWERS.has(i.intent) || !aboutHearing(raw)) return false;
  if (!i.extra || aboutHearing(i.text)) return true;
  return (i.intent === 'yes' || i.intent === 'no') && tokenize(i.text).every((tk) => YES_TOKENS.has(tk) || NO_TOKENS.has(tk) || BARE_YES_NO_TOKENS.has(tk));
}

/**
 * "No wait", "wait no", "nahi ruko", "no, wait" where a value is read back or at the review: the no ("which part is
 * wrong?", "what should change?"), which only asks, with no pause. Elsewhere a no may fail a rule or mark a paper missing:
 * there it is the wait.
 */
const noWaitIsNo = (ctx: IntentCtx): boolean => ctx.step === 'REVIEW' || (ctx.step === 'FIELDS' && !ctx.inField && ctx.expectYesNo);

/**
 * The sentence as a check-in (a question with its prepared answer), or null. "I didn't understand" is the repeat command:
 * the question again, never a "no". Not after printing, where nothing is asked.
 */
function checkInSaid(raw: string, ctx: IntentCtx): Interp | null {
  if (ctx.step === 'PRINT') return null;
  if (notUnderstood(raw)) return { text: raw, intent: 'repeat' };
  const id = checkIn(raw, { nameField: ctx.nameField });
  const no = id === 'wait' && noWaitIsNo(ctx) ? noWord(raw) : null;
  if (no) return { text: no, intent: 'no' };
  return id ? { text: raw, intent: 'question', faq: id } : null;
}

/* ---- an answer and a question in one sentence ---- */

/** Readings that ask (QUESTION_INTENTS): the question part of a sentence must be one of these. */
const ASKING = new Set<string>(QUESTION_INTENTS);
/** Words that are no answer on their own, where a value is asked for: "okay, what is this?" is only a question. */
const NO_VALUE_TOKENS = new Set([
  'ok', 'okay', 'hmm', 'hm', 'sir', 'madam', 'maam', 'please', 'sorry', 'wait', 'hello', 'hi', 'achha', 'accha', 'acha', 'theek', 'thik', 'bhai', 'ben', 'ji', 'so', 'and', 'also', 'but', 'then',
  'अच्छा', 'ठीक', 'जी', 'सर', 'मैडम', 'भाई', 'सुनिए', 'सुनो', 'साहब', 'સાહેબ', 'ભાઈ', 'બેન', 'જી', 'સાંભળો', 'ઠીક', 'અચ્છા',
]);
/** A word that says whether the person has a paper. A paper named with none ("આધાર પણ જોઈએ?") is not an answer. */
function hasHaveWord(toks: string[]): boolean {
  return toks.some((tk) => DOC_YES_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || YES_TOKENS.has(tk) || NO_TOKENS.has(tk));
}

/** A part that says nothing where the person is: no reading at all, or a yes or no where a value is asked for. */
const saysNothingHere = (a: Interp, ctx: IntentCtx): boolean => a.intent === 'unknown' || (ctx.inField && (a.intent === 'yes' || a.intent === 'no'));

/** Whether this part is an answer to what is being asked now. */
function answersNow(a: Interp, text: string, ctx: IntentCtx): boolean {
  const toks = tokenize(text);
  switch (ctx.step) {
    case 'WELCOME':
      return a.intent === 'service' && !!a.value;
    case 'REQUEST':
      return a.intent === 'yes' || a.intent === 'no' || (a.intent === 'service' && !!a.value);
    case 'GATES':
      return a.intent === 'yes' || a.intent === 'no';
    case 'DOCS':
      return ['yes', 'no', 'partial', 'dont_have'].includes(a.intent) || (a.intent === 'doc' && hasHaveWord(toks));
    case 'FIELDS':
      if (!ctx.inField) return ['yes', 'no', 'value', 'change', 'spell', 'dont_have'].includes(a.intent);
      if (a.intent === 'dont_have' || a.intent === 'skip') return true;
      return a.intent === 'value' && !plainYesNo(text) && !toks.every((tk) => NO_VALUE_TOKENS.has(tk));
    case 'REVIEW':
      return ['yes', 'no', 'print', 'change'].includes(a.intent);
    default:
      return false;
  }
}

/**
 * The question part as the engine takes it: a prepared answer's id, or for one paper or field the text that
 * answers it. A question that names nothing is about the one paper the answer part named: "no Aadhaar, where do I get it?".
 */
function extraOf(q: Interp, a: Interp, skill: Skill | null | undefined): NonNullable<Interp['extra']> {
  const intent = q.intent as NonNullable<Interp['extra']>['intent'];
  if (intent === 'question') return { intent, faq: q.faq ?? 'unknown' };
  const f = skill?.fields.find((x) => x.id === q.field);
  const named = Object.keys(a.docs ?? {});
  const doc = q.doc ?? (!f && named.length === 1 ? named[0] : undefined);
  const key = doc ? `doc.${intent}.${doc}` : f ? (intent === 'why' ? f.whyKey : intent === 'what' ? f.whatKey : f.whereKey ?? f.whatKey) : undefined;
  return key ? { intent, sources: [key] } : { intent };
}

/**
 * "Yes, but why do you need it?", "B 2019 04821, where is this on the paper?", "Rudra Patel, is my data safe?", "હા, પણ આ
 * કેમ જોઈએ?": an answer to the current question and a question of the person's own. The answer part is labelled as usual
 * (its text is all the engine sees) and the question goes in `extra`, so both are handled. A sentence that is only a
 * question, or whose other part is no answer to what is asked now, is left to the usual rules.
 */
function answerAndQuestion(raw: string, ctx: IntentCtx): Interp | null {
  if (ctx.step === 'PRINT') return null;
  // A part that is a check-in asks too: "Rudra Patel, can you hear me?", "B 2019 04821, ek minute". Not thanks or a greeting,
  // which go with the answer and need no reply of their own ("Rudra Patel, thank you").
  const checks = (part: string) => {
    const c = checkInOf(part, { nameField: ctx.nameField });
    return !!c && !c.courtesy;
  };
  // A soft yes that asks about something ("હા, પણ ઝેરોક્ષ ચાલશે?") asks too.
  let parts = askingParts(raw).map((p) => (p.asks || !(checks(p.part) || willDoAsks(p.part)) ? p : { ...p, asks: true }));
  // Said with no pause or comma: "haan kitne din lagenge", "ના આ કેમ જોઈએ".
  if (parts.length === 1) {
    const [first, ...rest] = raw.split(/\s+/);
    const tk = first.toLowerCase().replace(/[^\p{L}\p{M}']/gu, '');
    if ((YES_TOKENS.has(tk) || NO_TOKENS.has(tk)) && rest.length && asksInWords(rest.join(' '))) parts = [{ part: first, asks: false }, { part: rest.join(' '), asks: true }];
  }
  const asked = parts.filter((p) => p.asks).map((p) => p.part);
  const said = parts.filter((p) => !p.asks).map((p) => p.part);
  if (!asked.length || !said.length) return null;
  const question = asked.join(' ');
  const q = interpretOne(question, { ...ctx, expectYesNo: false, inField: false });
  if (!ASKING.has(q.intent)) return null;
  // "I don't have the Aadhaar, is there any other option?": one question about what can be brought instead of that paper.
  if (q.alt && ctx.step !== 'WELCOME' && ctx.step !== 'REQUEST') {
    const named = Object.keys(interpretOne(said.join(', '), ctx).docs ?? {})[0];
    return { ...q, text: raw, ...(q.doc || !named ? {} : { doc: named }) };
  }
  // "I don't have the electricity bill, what else?": "what else" alone asks nothing about a paper, but after a paper said to be
  // missing it asks what can be brought instead of that one (the engine offers it, seeing the words). Not "what is it?" about
  // the paper. Said as a statement, so what else it says about papers ("I have the Aadhaar but not the bill") is kept.
  if (ctx.skill && ctx.step !== 'WELCOME' && ctx.step !== 'REQUEST' && asksForOther(question)) {
    const docs = interpretOne(said.join(', '), ctx).docs ?? {};
    const lacking = Object.keys(docs).find((id) => docs[id] === false);
    if (lacking) return { text: raw, intent: 'doc', docs };
  }
  const answer = said.join(', ');
  // A part that tells the knowledge base what is wrong with a paper ("the name on the Aadhaar is different, what do I do?")
  // belongs to the question: the sentence is one question.
  const kb = ctx.skill ? kbMatch(ctx.skill, answer) : null;
  if (kb?.sure && KB_EXTRA.includes(kb.topic)) return null;
  const a = interpretOne(answer, ctx);
  // "This is Pooja, can you hear me?" at a rule question: the check-in is answered, and the rest, which says nothing here,
  // is not kept (nor is a bare yes or no where a value is asked, which answers nothing there). Anything
  // the rest does say ("ek minute, naam galat hai", "wait, I don't have the aadhaar"): the whole sentence is read as usual.
  if (!answersNow(a, answer, ctx)) return isCheckIn(q.faq) && saysNothingHere(a, ctx) ? { ...q, text: raw } : null;
  if (q.faq === 'wait' && a.intent === 'no' && noWaitIsNo(ctx)) return a;
  return { ...a, extra: extraOf(q, a, ctx.skill) };
}

/* ---- one sentence ---- */

/** What one sentence holds, worked out once and read by each step of interpretOne. */
interface Heard {
  raw: string;
  /** Lower case, NFC. */
  low: string;
  toks: string[];
  /** A yes word, or a soft yes in a short reply ("theek hai"), with no yes turned into a no. */
  tokYes: boolean;
  /** A no word, or a yes word turned by a no ("ठीक नहीं", "not correct"). */
  tokNo: boolean;
  /** A soft yes that asks instead of answering ("ઝેરોક્ષ ચાલશે?", "theek hai?"). */
  softAsk: { asked: boolean; bare: boolean };
  /** "Kahaan Patel" at a name question: a name, not "where". */
  nameOnly: boolean;
  /** At the review, what the sentence says about sending the form; null at the other steps. */
  review: SendCheck | null;
  /** A value, or a yes or no at a detail, is expected: only an explicit request calls the desk helper. */
  answering: boolean;
}

/** The Heard of a sentence. */
function hear(raw: string, low: string, toks: string[], ctx: IntentCtx): Heard {
  const negated = toks.some((tk) => TURNER_TOKENS.has(tk)) || has(low, IS_NOT_PHRASES);
  // "ठीक नहीं" is a no. A plain yes word with a no-word ("haan, nahi") stays undecided.
  const plainYes = toks.some((tk) => YES_TOKENS.has(tk) && !TURNED_BY_NO_TOKENS.has(tk));
  const turned = negated && !plainYes && toks.some((tk) => TURNED_BY_NO_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk));
  const tokNo = toks.some((tk) => NO_TOKENS.has(tk)) || has(low, IS_NOT_PHRASES) || turned;
  // Not at a rule check: a factual question ("is the child under 15?") takes only a plain yes or no. Never when it asks:
  // "ઝેરોક્ષ ચાલશે?", "photocopy chalega", "theek hai?" ask whether something will do.
  const softAsk = softYesAsked(raw);
  const softYes = ctx.step !== 'GATES' && !softAsk.asked && toks.length <= 4 && toks.some((tk) => SOFT_YES_TOKENS.has(tk)) && !toks.some((tk) => NO_TOKENS.has(tk) || NEGATION_TOKENS.has(tk));
  const tokYes = !turned && (toks.some((tk) => YES_TOKENS.has(tk)) || softYes);
  // "Kahaan" is also a name: "Kahaan Patel" at a name question is a name, not "where".
  const nameOnly = ctx.inField && /^kahaa?n$/.test(toks[0] ?? '') && toks.length <= 3 && !asksInWords(toks.slice(1).join(' ')) && !askKindOf(toks.slice(1).join(' '));
  const review = ctx.step === 'REVIEW' ? sendCheck(raw) : null;
  const answering = ctx.inField || (ctx.step === 'FIELDS' && ctx.expectYesNo);
  return { raw, low, toks, tokYes, tokNo, softAsk, nameOnly, review, answering };
}

/**
 * One sentence (or one part of it), offline. The steps run in this order, and the first that gives a reading wins:
 * what holds at any step, then before a form is chosen, the review and the handoffs, a question about a paper or a
 * field, an answer at the papers step, and the general rules.
 */
function interpretOne(raw: string, ctx: IntentCtx): Interp {
  const low = lower(raw);
  const toks = tokenize(raw);
  if (!toks.length) return { text: raw, intent: 'unknown' };
  const any = atAnyStep(raw, low, toks, ctx);
  if (any) return any;
  const heard = hear(raw, low, toks, ctx);
  if (ctx.step === 'WELCOME' || ctx.step === 'REQUEST') return startStep(heard, ctx);
  return reviewAndHandoffs(heard, ctx) ?? paperOrFieldQuestion(heard, ctx) ?? papersAnswer(heard, ctx) ?? generalAnswer(heard, ctx);
}

/** What holds at every step: a language Mitra does not speak, a check-in, "I don't know", a language, another form, something off the forms. */
function atAnyStep(raw: string, low: string, toks: string[], ctx: IntentCtx): Interp | null {
  const base = { text: raw };
  // A language Mitra does not speak: never guess, never switch silently.
  if (otherScript(raw)) return { ...base, intent: 'unsupported_lang' };
  // The question part of a sentence that also answers ("Rudra Patel, can you hear me?"): a check-in like any other.
  const said = checkInSaid(raw, ctx);
  if (said) return said;

  // "I don't know", "पता नहीं", "ખબર નથી": where a yes or no is asked it decides nothing, and the engine asks again with the desk
  // helper offered; where a value is asked it is left for the employee.
  if (ctx.inField ? saysDontKnow(raw, false) : ctx.expectYesNo && saysDontKnow(raw)) return { ...base, intent: ctx.inField ? 'dont_have' : 'unknown' };

  // Language switch: a language's name in any script, alone or asked for.
  const asked = langAsked(low, toks);
  if (asked) return { ...base, intent: 'lang', lang: asked };

  // "Actually I want a death certificate copy" part-way through a form: a request for that form, never an answer.
  const other = formAsked(raw, ctx);
  if (other) return { ...base, intent: 'service', value: other.pick ?? '', ...(other.choices.length ? { choices: other.choices } : {}) };

  // "What is the weather today?", "tell me a joke", "I like mangoes": about something else, never an answer.
  if (offTopic(raw, ctx)) return { ...base, intent: 'question', faq: 'off_topic' };
  return null;
}

/** Before a form is chosen (WELCOME, REQUEST): a repeat, a yes or no to the form offered, the helper, a question, or the form asked for. */
function startStep(heard: Heard, ctx: IntentCtx): Interp {
  const { raw, low, toks } = heard;
  const base = { text: raw };
  // "Say that again" or "slowly" before a form is chosen: the same question again (the engine handles both there).
  const cmd = onlyCommandWords(toks) ? commandIn(toks) : null;
  if (cmd === 'repeat' || cmd === 'slow') return { ...base, intent: cmd };
  // "Is it free?", "can I do this online?": a question, never taken as the yes or no it may hold ("no" in "no fee?").
  const asks = asksInWords(raw) && !plainYesNo(raw);
  if (ctx.step === 'REQUEST' && !asks) {
    if (heard.tokNo && !heard.tokYes) return { ...base, intent: 'no' };
    if (heard.tokYes) return { ...base, intent: 'yes' };
  }
  // A sentence that names a form (one, or several equally) is a request for it, even with "help" in it.
  const route = routeRequest(raw);
  if (!route.pick && route.choices.length === 0) {
    if (wantsHelper(low, toks, 'start')) return { ...base, intent: 'human_help' };
    // A bare "help" or "madad" at the start means "what can you do?": the options (and the form routing), not a call.
    if (wordHit(low, toks, HELP_TERMS) && askKind(low, toks) === null) {
      return ctx.step === 'REQUEST' ? { ...base, intent: 'question', faq: 'services' } : { ...base, intent: 'service', value: '' };
    }
  }
  if (looksLikeQuestion(raw)) {
    const topic = faqTopic(raw);
    // "What is this?" when a form is offered: about that form.
    if (!topic && ctx.step === 'REQUEST' && askKind(low, toks) === 'what') return { ...base, intent: 'what' };
    return { ...base, intent: 'question', faq: topic ?? 'unknown' };
  }
  // At the form question, words about a prepared answer with no yes or no in them ("ઓનલાઇન થાય") are that question.
  const about = ctx.step === 'REQUEST' && !heard.tokYes && !heard.tokNo && !route.pick ? faqTopic(raw) : null;
  if (about) return { ...base, intent: 'question', faq: about };
  // One clear form gives its id; several equal matches leave it empty and the engine asks which one.
  return { ...base, intent: 'service', value: route.pick ?? '' };
}

/** The send at the review, the desk helper, "I said it wrong" at a rule question, and "start again". */
function reviewAndHandoffs(heard: Heard, ctx: IntentCtx): Interp | null {
  const { raw, low, toks, review } = heard;
  const base = { text: raw };
  // At the review, "send it to the counter", "submit", "done", "print", "મોકલી દો", "जमा कर दो", "no changes, send it": the
  // form goes (sendCheck says when it does not). Checked before the helper and the prepared answers, so "counter" or
  // "employee" in it is not taken as a question or a call. "Read it again before you send it" reads the form out again;
  // "ok, let me check first" is not a yes.
  if (review?.send) return { ...base, intent: 'print' };
  if (review?.read && !changeCue(raw) && !saysWrong(raw)) return { ...base, intent: 'repeat' };
  // The desk helper, at any moment. "I said it wrong" at a rule question goes back to it.
  if (wantsHelper(low, toks, heard.answering ? 'answer' : 'other', !!ctx.skill && Object.keys(docsFromText(ctx.skill, raw)).length > 0)) return { ...base, intent: 'human_help' };
  // "What if I make a mistake?" asks; "I made a mistake", "change my answer" (or "mistake, go back") goes back.
  if (ctx.step === 'GATES' && takesBackAnswer(raw)) return { ...base, intent: 'back' };
  if (has(low, RESTART_PHRASES)) return { ...base, intent: 'restart' };
  return null;
}

/** Words about the office itself ("where is the office?", "counter timings"): a question for the counter, not about a paper. */
const PLACE_PATTERN = /\b(?:office|offices|address|counter|centre|center|branch|timing|timings)\b|ઓફિસ|સરનામ|કાઉન્ટર|ऑफिस|दफ्तर|पता |काउंटर|ऑफ़िस/u;

/** Something brought instead of a paper, or a question about a paper or a field, at any step of a form. */
function paperOrFieldQuestion(heard: Heard, ctx: IntentCtx): Interp | null {
  const { raw, low, toks, nameOnly } = heard;
  const base = { text: raw };
  const skill = ctx.skill;
  if (!skill) return null;
  // Something brought instead of one of the form's papers: asked about, or said as had (see altSaid).
  if ((ctx.step === 'GATES' || ctx.step === 'DOCS' || ctx.step === 'FIELDS' || ctx.step === 'REVIEW') && !nameOnly) {
    const alt = altSaid(skill, raw, ctx);
    if (alt) return alt;
  }

  // A question about a paper or a field, at any moment: answered from prepared texts, never taken as an answer.
  if (ctx.step === 'PRINT') return null;
  const docHits = Object.keys(docsFromText(skill, raw));
  // "Is a photocopy of the Aadhaar fine?", "the name on it is different", "what if the bill is lost?": a question about one
  // paper that the knowledge base answers (lib/kb.ts). Photocopy and name words ask by themselves, unless a value or a
  // correction is being given ("no, the spelling is as on the Aadhaar"); the others need a question.
  // A kind of paper named that is not one of the form's own ("what is an index copy?"): its words name no paper and no topic.
  const kindHit = kindsHeard(raw, allKinds()).find((h) => !skill.documents.some((d) => (d.picture ?? d.id) === h.kind.id));
  const kb = kbMatch(skill, kindHit ? without(raw, kindHit.kind.aliases.map((a) => a.toLowerCase())) : raw);
  const extra = kb && (KB_EXTRA.includes(kb.topic) || kb.accept) && ((kb.sure && !heard.answering) || asksQuestion(raw)) ? kb : null;
  const kind = nameOnly ? null : askKind(low, toks) ?? (extra ? 'what' : null);
  const aboutPlace = PLACE_PATTERN.test(low);
  // "When will I get it?" ("kab milega", "ક્યારે મળશે") is about time, not where to get a paper: only the counter knows.
  const topic = faqTopic(raw);
  const counterOnly = !extra && !!topic && topic !== 'place' && COUNTER_FAQ.includes(topic);
  if (!kind || counterOnly || (aboutPlace && !docHits.length && !extra)) return null;
  // The paper's own name must not count as a field word: "income proof" is a paper, not the income field.
  let rest = low;
  for (const d of skill.documents.filter((x) => docHits.includes(x.id))) for (const a of [...d.aliases].sort((x, y) => y.length - x.length)) rest = rest.split(a.toLowerCase()).join(' ');
  const field = extra ? undefined : matchField(skill, rest).id;
  // "What is a ration card?": about that kind of paper, even if one of the form's papers lists the same words.
  const aboutKind = !field && !extra && kindHit;
  const doc = extra?.doc.id ?? (aboutKind ? undefined : docHits[0]);
  // Not about one paper or field, but about a prepared answer ("what if I make a mistake?", "what are the rules?"): that answer.
  if (!field && !doc && !aboutKind && topic && topic !== 'docs' && topic !== 'services') return { ...base, intent: 'question', faq: topic };
  // "What is the capital of France?": nothing of the form in it, so not the help for the question on screen.
  if (!field && !doc && !aboutKind && !topic && kind !== 'why' && asksAboutElse(raw, ctx)) return elseAsked(raw);
  return { ...base, intent: kind, ...(field ? { field } : {}), ...(doc ? { doc } : {}), ...(aboutKind && !doc ? { alt: kindHit.kind.id } : {}) };
}

/** At the papers step: which papers are had or missing, a question about one, "only some", or "yes, I have them all". */
function papersAnswer(heard: Heard, ctx: IntentCtx): Interp | null {
  if (ctx.step !== 'DOCS' || !ctx.skill) return null;
  const { raw, low, toks, softAsk } = heard;
  const base = { text: raw };
  const docs = docsFromText(ctx.skill, raw);
  const negated = toks.some((tk) => NEGATION_TOKENS.has(tk));
  // A question that names a paper ("which documents do I need?", "આધાર પણ જોઈએ?") says nothing about having it.
  const question = toks.length > 1 && !negated && !toks.some((tk) => DOC_YES_TOKENS.has(tk)) && (asksQuestion(raw) || asksInWords(raw) || has(low, NEED_PHRASES));
  if (Object.keys(docs).length && question) return { ...base, intent: 'question', faq: faqTopic(raw) ?? 'docs' };
  if (Object.keys(docs).length) return { ...base, intent: 'doc', docs };
  if ((PAPER_COUNT_PATTERN.test(low) && PARTIAL_PATTERN.test(low)) || onlySome(raw, ctx.skill.documents.length)) return { ...base, intent: 'partial' };
  // "છે" and "है" say "I have them", but not in "ફી કેટલી છે?", "ડેટા સુરક્ષિત છે?" or "फीस कितनी है?".
  const topic = faqTopic(raw);
  // Only with nothing else said ("मेरे पास तीनों हैं"), or with "all" ("badha document lai ne aavyo chu"): "मुझे आम पसंद है",
  // "અહીં પાર્કિંગ છે?" or "I have the wedding photo" hold a "है", "છે" or "have" too, but are not "I have them".
  if (!negated && !asksInWords(raw) && !softAsk.asked && (!topic || topic === 'docs') && toks.some((tk) => DOC_YES_TOKENS.has(tk) || tk === 'हैं' || tk === 'hain')) {
    const them = toks.some((tk) => THEM_TOKENS.has(tk)) && saysHave(raw);
    if (papersYesOnly(raw) || them || (saysAll(raw) && !onlySome(raw, ctx.skill.documents.length) && !SAVE_FOR_PATTERN.test(raw.normalize('NFC')))) return { ...base, intent: 'yes' };
  }
  return null;
}

/** Prepared answers whose words no name or purpose would hold, so that with a "?" they ask even at a value question. */
const FIELD_SAFE_TOPICS = new Set(['privacy', 'official', 'capability', 'fees', 'time', 'hours', 'status', 'online', 'proxy', 'how', 'eligibility']);

/** "I don't have it", "નથી", "नहीं है", "no idea": where a value is asked, it is not known or not had. */
const DONT_HAVE_PHRASES = ["don't have", 'dont have', 'do not have', 'not have', 'no idea', "don't know", 'khabar nahi', 'नहीं है', 'नही है', 'નથી', 'નહીં હોય'];

/**
 * Everything else, at a rule, a detail, a read-back or the review: a command, a question (never taken as the yes or no it
 * holds), a yes or no, a spelling, a change, a skip or "I don't have it", else the value or nothing understood.
 */
function generalAnswer(heard: Heard, ctx: IntentCtx): Interp {
  const { raw, low, toks, tokYes, tokNo, softAsk, nameOnly, review } = heard;
  const base = { text: raw };
  const cmd = commandIn(toks, ctx.nameField);
  if (cmd === 'repeat' || cmd === 'slow') return { ...base, intent: cmd };

  // "ઝેરોક્ષ ચાલશે?", "photocopy chalega", "xerox chalse?": whether something will do, a question, never the yes it sounds
  // like (at the review that would send the form). With nothing else in it ("ચાલશે?", "theek hai?") it answers nothing:
  // no yes or no was heard, and where a value is asked it is about the question on screen.
  if (softAsk.asked && !tokNo) {
    if (softAsk.bare) return { ...base, intent: ctx.inField ? 'what' : 'unknown' };
    return { ...base, intent: 'question', faq: matchFaq(raw) ?? 'unknown' };
  }
  // Where a value is asked, a part that asks so ("હા, પણ ઝેરોક્ષ ચાલશે?") makes the sentence a question, never the value.
  if (ctx.inField && sentenceParts(raw).some(willDoAsks)) return { ...base, intent: 'question', faq: matchFaq(raw) ?? 'unknown' };

  // Where a yes or no is expected, a question that holds one ("can I apply if the name is wrong?", "what if I say no?") is
  // a question, not an answer. Requests put as questions ("can I change the name?", "can you go back?") stay requests.
  if (ctx.expectYesNo && asksInWords(raw) && !plainYesNo(raw, ctx.step === 'DOCS') && !commandWords(low, toks)) {
    return { ...base, intent: 'question', faq: matchFaq(raw) ?? 'unknown' };
  }
  // Yes-or-no questions often have no question word ("ઓનલાઇન થાય?", "मेरी जगह कोई और आ सकता है?"): with no yes or no in
  // them, words about a prepared answer ask for it. Not at a read-back, where a corrected value may hold such words, and
  // not "galat" or "wrong", which answer (or take back) a rule question.
  if (ctx.expectYesNo && ctx.step !== 'FIELDS' && !tokYes && !tokNo && !commandWords(low, toks)) {
    const topic = faqTopic(raw);
    if (topic && topic !== 'mistake') return { ...base, intent: 'question', faq: topic };
  }

  if (ctx.expectYesNo) {
    if (tokNo && !tokYes) return { ...base, intent: 'no' };
    // "Yes, I have the wedding photo" at the papers: not a yes to every paper (see saysOtherPaper).
    const other = ctx.step === 'DOCS' && saysOtherPaper(raw, ctx.skill);
    if (tokYes && !tokNo && !review?.holdsYes && !review?.held && !other) return { ...base, intent: 'yes' };
  }

  if (has(low, SPELL_PHRASES) && toks.length <= 4) return { ...base, intent: 'spell' };

  // "Change the surname to Shah", "the registration number is wrong", "पिता का नाम बदलना है", "उपनाम शाह करो": a change.
  // Saying a value is wrong, or "make it ...", counts only with words that name a detail. "The correct name is X" is a value.
  // While a value is asked for, "make it ..." / "... करो" needs the detail named by its own words or a part of a name, not
  // only by its kind: "स्कूल में दाखिले के लिए, आय प्रमाण जल्दी करो" at the purpose question is an answer.
  const named = matchField(ctx.skill, raw);
  const setCounts = !ctx.inField || (!!named.id && !named.byType) || mentionsNamePart(raw);
  if (asksChange(low, toks) || (named.candidates.length > 0 && changeCue(raw, setCounts))) {
    return named.id ? { ...base, intent: 'change', field: named.id } : { ...base, intent: 'change' };
  }

  // "What is the fee?", "why does it take so long?": what the counter answers (the fee, the time, the hours, …), not help
  // with the field or the rule on screen.
  const counter = faqTopic(raw);
  if (counter && counter !== 'place' && counter !== 'unknown' && COUNTER_FAQ.includes(counter) && (asksInWords(raw) || looksLikeQuestion(raw))) {
    return { ...base, intent: 'question', faq: counter };
  }
  if (has(low, WHY_PHRASES)) return { ...base, intent: 'why' };
  if (has(low, WHAT_PHRASES)) return asksAboutElse(raw, ctx) ? elseAsked(raw) : { ...base, intent: 'what' };
  // Where an answer is expected the words decide, not a "?" (speech recognisers add one to a rising tone: "Aarav Patel?").
  // A "?" counts there only with words about a prepared answer that no name or purpose would hold ("મારો ડેટા સુરક્ષિત છે?").
  const topicAsked = ctx.step === 'FIELDS' && /[?？]/.test(raw) && FIELD_SAFE_TOPICS.has(faqTopic(raw) ?? '');
  if (!nameOnly && (ctx.inField || ctx.expectYesNo ? asksInWords(raw) || topicAsked : looksLikeQuestion(raw))) {
    const topic = faqTopic(raw);
    if (topic) return { ...base, intent: 'question', faq: topic };
    // "isme kya likhu?", "kya?": about the question on screen, so its help answers it. Never kept as the value.
    if (ctx.inField && toks.length <= 4) return asksAboutElse(raw, ctx) ? elseAsked(raw) : { ...base, intent: 'what' };
    return { ...base, intent: 'question', faq: 'unknown' };
  }
  if (ctx.inField && has(low, SKIP_PHRASES)) return { ...base, intent: 'skip' };
  if (has(low, DONT_HAVE_PHRASES)) return { ...base, intent: 'dont_have' };
  if (cmd === 'back') return { ...base, intent: 'back' };
  return { ...base, intent: ctx.inField ? 'value' : 'unknown' };
}
