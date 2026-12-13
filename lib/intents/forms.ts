import type { Step } from '../types';
import { routeRequest } from '../catalogue';
import { asksInWords, looksLikeQuestion } from '../asking';
import { asksFor, LIKING_SAID, OFF_TOPIC_NAMES, offTopicHits } from '../offtopic';
import { allKinds, kindsHeard } from '../papers';
import { lower, tokenize, saysAny, withoutWords } from './text';
import { asksChange, changeCue } from './fields';
import { docsFromText, saysHave } from './papers-said';
import type { IntentCtx } from './index';

/*
 * Another form asked for part-way through one ("actually I want a death certificate copy"), and a sentence about
 * something other than the forms ("what is the weather today?"). Both are checked at every step, before any answer.
 * Forms are named by their own words (routeRequest in lib/catalogue.ts); off-topic words come from lib/offtopic.ts.
 */

/** The steps of a form being filled, where another form can be asked for. */
const FORM_STEPS = new Set<Step>(['GATES', 'DOCS', 'FIELDS', 'REVIEW']);

/**
 * Words that ask for a form: "I want", "I need", "instead", "चाहिए", "જોઈએ". "Actually" ("असल में", "ખરેખર") alone does not:
 * "actually I have the proof of the birth" is about a paper. Latin words match whole words, Gujarati and Devanagari anywhere.
 */
const SWITCH_TERMS = [
  'want', 'wanted', 'wanna', 'need', 'needed', 'apply', 'applying', 'instead', 'rather', 'switch', 'fill', 'came for', 'here for', 'looking for',
  'chahiye', 'chaiye', 'chahie', 'chahta', 'chahti', 'chahte', 'balki', 'bajay', 'bharna', 'banwana', 'banvana', 'nikalwana', 'nikalvana',
  'joie', 'joiye', 'joiee', 'bharvu', 'bharvanu', 'kadhavvu', 'kadhavvo', 'kadhavvanu', 'levu', 'levo',
  'चाहिए', 'चाहिये', 'चाहता', 'चाहती', 'चाहते', 'बल्कि', 'बजाय', 'भरना', 'बनवाना', 'निकलवाना', 'आवेदन', 'अप्लाई',
  'જોઈએ', 'જોઇએ', 'ભરવું', 'ભરવાનું', 'ભરવો', 'કઢાવવું', 'કઢાવવો', 'કઢાવવાનો', 'કઢાવવાનું', 'લેવું', 'લેવો', 'અરજી',
];
/** "For …", with the purpose after it. */
const FOR_AFTER_PATTERN = /(?:^|[^a-z])for\s+(.+)$/u;
/** "… के लिए", "… ke liye", "… માટે", "… mate", with the purpose before it. */
const FOR_BEFORE_PATTERN = /^(.*?)(?:(?:^|[^a-z])(?:ke\s*liye|ke\s*lie|maa?te)(?=$|[^a-z])|के\s*लि(?:ए|ये)|માટે)/u;

/** The forms a sentence names: the one it fits best, or those it fits equally. */
export function formsNamed(text: string): string[] {
  const r = routeRequest(text);
  return r.pick ? [r.pick] : r.choices;
}

/**
 * The forms named only as what something is for: "मुझे पेंशन के लिए चाहिए", "I need it for the pension" (a few words after
 * "for", before "के लिए" or "માટે"). "I want a death certificate copy for my mother" names none that way.
 */
function formsAsPurpose(text: string): string[] {
  const low = lower(text);
  const after = FOR_AFTER_PATTERN.exec(low)?.[1];
  const before = FOR_BEFORE_PATTERN.exec(low)?.[1];
  const near = [after && tokenize(after).slice(0, 4).join(' '), before && tokenize(before).slice(-3).join(' ')].filter((x): x is string => !!x);
  return near.flatMap(formsNamed);
}

/**
 * Whether a sentence asks for a form ("I want", "चाहिए", "જોઈએ", "actually"): not a question, and not a form named only as
 * what something is for ("मुझे पेंशन के लिए चाहिए"). Only such a sentence can ask for another form part-way through one.
 */
export function asksForForm(text: string): boolean {
  const low = lower(text);
  if (!saysAny(low, tokenize(text), SWITCH_TERMS) || asksInWords(text)) return false;
  const ids = formsNamed(text);
  const purpose = formsAsPurpose(text);
  return ids.length ? ids.some((id) => !purpose.includes(id)) : !FOR_AFTER_PATTERN.test(low) && !FOR_BEFORE_PATTERN.test(low);
}

/**
 * Another form asked for while one is being filled: "actually I want a death certificate copy", "असल में मुझे मृत्यु
 * प्रमाणपत्र की कॉपी चाहिए", "ખરેખર મારે મરણ દાખલાની નકલ જોઈએ છે". It must ask for it ("want", "चाहिए", "જોઈએ") and name the
 * form by its own words, not by the words of a kind of paper, nor at the papers step by the words of one of this form's
 * papers ("I want to bring the birth certificate" there is about a paper), nor only as what something is for. The one
 * form, or the forms it fits equally; null for anything else. The engine offers the switch.
 */
export function formAsked(text: string, ctx: IntentCtx): { pick: string | null; choices: string[] } | null {
  const sk = ctx.skill;
  if (!sk || !FORM_STEPS.has(ctx.step) || !asksForForm(text)) return null;
  const purpose = formsAsPurpose(text);
  const ids = formsNamed(text).filter((id) => !purpose.includes(id));
  if (!ids.length) return null;
  const papers = ctx.step === 'DOCS' ? sk.documents.flatMap((d) => d.aliases) : [];
  const rest = formsNamed(withoutWords(text, [...papers, ...kindsHeard(text, allKinds()).map((h) => h.alias)]));
  const kept = ids.filter((id) => rest.includes(id));
  // Words that fit this form as well as others ("the income on my old certificate was wrong") are about this one.
  if (!kept.length || (kept.length > 1 && kept.includes(sk.id))) return null;
  return kept.length === 1 ? { pick: kept[0], choices: [] } : { pick: null, choices: kept };
}

/* ---- something other than the forms ---- */

/** Steps where nothing said can be a value or a change: words about something else are off the forms by themselves. */
const NO_VALUE_STEPS = new Set<Step>(['WELCOME', 'REQUEST', 'GATES', 'DOCS']);

/**
 * A sentence about something other than the forms here: "what is the weather today?", "tell me a joke", "I like mangoes",
 * "एक चुटकुला सुनाओ", "આજે હવામાન કેવું છે?", "ક્રિકેટનો સ્કોર શું છે?" (lib/offtopic.ts offTopicHits). Mitra says she helps only
 * with this civic centre's forms and asks the waiting question again; it is never an answer. Not when it names a form, one of
 * the form's papers or a kind of paper. Where a value may be said (a detail, a read-back, the review) it must also ask, ask
 * for something ("tell", "book", "सुनाओ") or say a liking: "near Hotel Taj" may be an address, "for cricket coaching" a
 * purpose. A word that is also a name ("Mausam") counts only that way anywhere. At the papers step, "I have the hotel bill"
 * says a paper is had: not off the forms, but not on the list (see saysOtherPaper).
 */
export function offTopic(raw: string, ctx: IntentCtx): boolean {
  const hits = offTopicHits(raw);
  if (!hits.length) return false;
  if (formsNamed(raw).length) return false;
  if (kindsHeard(raw, allKinds()).length || (ctx.skill && Object.keys(docsFromText(ctx.skill, raw)).length)) return false;
  const valueHere = !NO_VALUE_STEPS.has(ctx.step);
  // "Can you change the business to cricket goods?": a change, whatever it names.
  if (valueHere && (asksChange(lower(raw), tokenize(raw)) || changeCue(raw))) return false;
  const asks = hits.includes(LIKING_SAID) || asksFor(raw) || (valueHere ? asksInWords(raw) : looksLikeQuestion(raw));
  if (asks) return true;
  const strong = hits.some((h) => h !== LIKING_SAID && !OFF_TOPIC_NAMES.has(h));
  return strong && !valueHere && !(ctx.step === 'DOCS' && saysHave(raw));
}
