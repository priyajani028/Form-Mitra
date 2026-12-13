import type { Interp, Lang, Skill } from '../types';
import { paperKind } from '../skills';
import { asksInWords, looksLikeQuestion } from '../asking';
import { offTopicHits } from '../offtopic';
import { t } from '../i18n';
import { lower, tokenize, has } from './text';
import type { IntentCtx } from './index';

/*
 * Questions: which kind of help a sentence asks for (where, why, what), whether it asks at all (by its words or a tag
 * like "or not"), and whether a "what is …?" is about the form on screen or about something else.
 *
 * ASK_TOKENS are Latin whole words, ASK_PHRASES Gujarati and Devanagari found anywhere, ASK_PATTERNS English and Latin
 * phrases as patterns. Used by the readings in ./index.ts and by lib/engine/questions.ts (askKindOf).
 */

/** The help a question asks for: where to get something, why it is needed, or what it is. */
type AskKind = 'where' | 'why' | 'what';
/**
 * "What is this / why do you need it / where do I find it", in three languages and in Hinglish typed with Latin letters.
 * Latin words match a whole word; Gujarati and Devanagari words (ASK_PHRASES) match anywhere in the sentence.
 */
const ASK_TOKENS: Record<AskKind, string[]> = {
  where: ['where', 'kahan', 'kahaan', 'kaha', 'kyan', 'kyanthi', 'kyathi', 'milega', 'milegi', 'milta', 'milti', 'malshe', 'dikhega', 'dikhegi', 'dikhta', 'dekhu'],
  why: ['why', 'kyun', 'kyu', 'kyon', 'kem', 'kisliye'],
  what: ['what', 'meaning', 'matlab', 'explain'],
};
/** The same in Gujarati and Devanagari, and "shu mate": found anywhere in the sentence. */
const ASK_PHRASES: Record<AskKind, string[]> = {
  where: ['कहाँ', 'कहां', 'मिलेगा', 'मिलेगी', 'मिलता', 'मिलती', 'दिखेगा', 'दिखता', 'देखूं', 'देखूँ', 'કયાં', 'ક્યાં', 'ક્યાંથી', 'મળશે', 'મળે', 'દેખાશે', 'જોવા'],
  why: ['shu mate', 'क्यों', 'क्यूँ', 'क्यूं', 'किसलिए', 'किस लिए', 'क्यों चाहिए', 'કેમ', 'શા માટે', 'શું કામ', 'શાના માટે'],
  what: ['क्या है', 'क्या होता', 'क्या होती', 'यह क्या', 'ये क्या', 'मतलब', 'किसे कहते', 'શું છે', 'શું હોય', 'શું હોય છે', 'આ શું', 'એટલે શું', 'મતલબ'],
};
/** English and Latin-letter phrases that ask, as patterns. */
const ASK_PATTERNS: Record<AskKind, RegExp> = {
  where: /\b(?:from where|how (?:do|can|to) i (?:get|find|see|check))\b/,
  why: /\bwhy\b/,
  what: /\b(?:kya (?:hai|hota|hoti|matlab|hota hai)|ye kya|yeh kya|shu (?:che|hoy|hoy che)|e shu|aa shu|su che|kise kehte|what is|what does)\b/,
};

/** The words of ASK_TOKENS and ASK_PHRASES ("kahan", "milega", "ક્યાંથી"), one by one. */
const ASK_WORD_TOKENS = new Set([...Object.values(ASK_TOKENS).flat(), ...Object.values(ASK_PHRASES).flat()].flatMap(tokenize));

/** English "what" and "where" ask only where a part of the sentence starts: "what is this?", not "that's what I said". */
const AT_START_TOKENS = new Set(['what', 'where']);

/** Which kind of help the sentence asks for, or null when it is not asking for help. Where beats why beats what. */
export function askKind(low: string, toks: string[]): AskKind | null {
  const tokenHit = (x: string) => toks.includes(x) && (!AT_START_TOKENS.has(x) || asksInWords(low));
  for (const kind of ['where', 'why', 'what'] as const) {
    if (ASK_TOKENS[kind].some(tokenHit) || has(low, ASK_PHRASES[kind]) || ASK_PATTERNS[kind].test(low)) return kind;
  }
  return null;
}

/** askKind for a whole sentence. */
export const askKindOf = (text: string): AskKind | null => askKind(lower(text), tokenize(text));

/** Question tags that end a spoken question with no "?": "ચાલશે કે નહીં", "चलेगा या नहीं", "or not". */
const QUESTION_TAG_PHRASES = ['or not', 'ke nahi', 'ki nahi', 'ya nahi', 'या नहीं', 'कि नहीं', 'કે નહીં', 'કે નહિ', 'કે ના'];

/** A question, by its words or its tag. */
export function asksQuestion(text: string): boolean {
  const low = lower(text);
  return looksLikeQuestion(text) || QUESTION_TAG_PHRASES.some((q) => low.includes(q));
}

/** "Why" and "what is" in the three languages, found anywhere in the sentence. */
export const WHY_PHRASES = ['why', 'क्यों', 'क्यूँ', 'क्यूं', 'કેમ', 'શા માટે', 'શું કામ'];
export const WHAT_PHRASES = ['what is', 'what does', 'what', 'क्या है', 'यह क्या', 'क्या होता', 'શું છે', 'આ શું', 'એટલે શું'];

/**
 * Words a "what is …?" may hold about the question on screen itself, in the three languages and typed in Latin letters:
 * "what is this?", "what does it mean?", "what should I write here?", "isme kya likhu?", "આમાં શું લખવાનું?".
 */
const ABOUT_THIS_TOKENS = new Set([
  'what', "what's", 'whats', 'where', "where's", 'how', 'which', 'who', 'is', 'are', 'was', 'were', 'be', 'do', 'does', 'did', 'done', 'can', 'could', 'should',
  'shall', 'will', 'would', 'must', 'have', 'has', 'this', 'that', 'it', 'its', "it's", 'these', 'those', 'here', 'there', 'the', 'a', 'an', 'my', 'your', 'his',
  'her', 'their', 'our', 'of', 'for', 'in', 'on', 'to', 'at', 'by', 'from', 'with', 'about', 'me', 'you', 'i', 'we', 'they', 'he', 'she', 'them', 'mean', 'means',
  'meaning', 'write', 'written', 'fill', 'filled', 'enter', 'type', 'say', 'said', 'put', 'give', 'tell', 'answer', 'question', 'box', 'field', 'column', 'space',
  'blank', 'line', 'form', 'page', 'screen', 'option', 'options', 'required', 'needed', 'need', 'asked', 'ask', 'asking', 'supposed', 'correct', 'right',
  'exactly', 'actually', 'now', 'then', 'so', 'ok', 'okay', 'please', 'sir', 'madam', 'ji', 'and', 'or', 'but', 'again', 'just', 'one', 'thing', 'word',
  'find', 'found', 'get', 'got', 'see', 'look', 'check', 'bring', 'take', 'know', 'help', 'happen', 'happens', 'next', 'go', 'come', 'use', 'used', 'why', 'when',
  'dhundhu', 'dhundu', 'pata', 'lana', 'lau', 'laun', 'jovu', 'jou', 'shodhu', 'lavvu', 'lavu', 'madad',
  'kya', 'kyaa', 'hai', 'hain', 'ho', 'hota', 'hoti', 'hote', 'ye', 'yeh', 'yah', 'woh', 'wo', 'vo', 'isme', 'ismein', 'iska', 'iski', 'iske', 'yahan',
  'yaha', 'matlab', 'arth', 'ka', 'ki', 'ke', 'ko', 'mein', 'main', 'mai', 'likhna', 'likhu', 'likhoon', 'likhe', 'bharna', 'bharu', 'bolna', 'bolu', 'jawab',
  'sawal', 'khana', 'jagah', 'zaroori', 'jaruri', 'chahiye', 'mera', 'meri', 'mere', 'aapka', 'apna', 'apni', 'shu', 'su', 'che', 'chhe', 'aa', 'e', 'te', 'ama',
  'aama', 'aano', 'aanu', 'ahiya', 'ahi', 'etle', 'nu', 'no', 'ni', 'na', 'ma', 'lakhvu', 'lakhu', 'lakhvanu', 'bharvu', 'bharvanu', 'javab', 'saval', 'khanu',
  'jagya', 'joie', 'joiye', 'maru', 'mari', 'maro', 'tamaru',
  'क्या', 'है', 'हैं', 'हो', 'होता', 'होती', 'होते', 'यह', 'ये', 'वह', 'वो', 'इस', 'इसमें', 'इसका', 'इसकी', 'इसके', 'उस', 'यहाँ', 'यहां', 'मतलब', 'अर्थ', 'का', 'की',
  'के', 'को', 'में', 'लिखना', 'लिखूँ', 'लिखूं', 'लिखें', 'भरना', 'भरूँ', 'भरूं', 'भरें', 'बोलना', 'बोलूँ', 'जवाब', 'सवाल', 'फॉर्म', 'फ़ॉर्म', 'खाना', 'जगह', 'जरूरी',
  'ज़रूरी', 'चाहिए', 'मेरा', 'मेरी', 'मेरे', 'आपका', 'अपना', 'अपनी', 'तो', 'कौन', 'कहाँ', 'कहां', 'किसे', 'कहते', 'ढूँढूँ', 'ढूंढूं', 'पता', 'लाना', 'लाऊँ',
  'लाऊं', 'मदद', 'लिए', 'तक', 'वाला', 'वाली',
  'શું', 'છે', 'છો', 'હોય', 'આ', 'એ', 'તે', 'આમાં', 'આનો', 'આની', 'આનું', 'અહીં', 'અહિયાં', 'મતલબ', 'અર્થ', 'એટલે', 'નો', 'ની', 'નું', 'ના', 'માં', 'લખવું', 'લખું',
  'લખવાનું', 'ભરવું', 'ભરું', 'ભરવાનું', 'બોલવું', 'જવાબ', 'સવાલ', 'પ્રશ્ન', 'ફોર્મ', 'ખાનું', 'જગ્યા', 'જરૂરી', 'જોઈએ', 'મારે', 'મારું', 'મારી', 'મારો', 'તમારું',
  'તો', 'કોણ', 'ક્યાં', 'કયું', 'કઈ', 'જોવું', 'જોઉં', 'શોધું', 'લાવવું', 'લાવું', 'મદદ', 'માટે', 'સુધી', 'વાળું', 'વાળી',
]);

/** formVocab's result for each form, by its id. */
const vocabCache = new Map<string, Set<string>>();

/** Every word of a form's own texts, in the three languages: its title, details, rule questions, papers and their names. */
function formVocab(skill: Skill): Set<string> {
  const hit = vocabCache.get(skill.id);
  if (hit) return hit;
  const keys = [
    skill.titleKey, skill.confirmKey, 'help.what.gate', 'help.why.gate', 'help.what.docs', 'help.why.docs',
    ...skill.fields.flatMap((f) => [f.labelKey, f.askKey, f.whyKey, f.whatKey, f.whereKey, f.exampleKey]),
    ...skill.gates.flatMap((g) => [g.askKey, g.failKey]),
    ...skill.documents.flatMap((d) => [d.labelKey, d.needKey, ...(d.alternatives ?? []).map((k) => paperKind(k)?.labelKey)]),
  ].filter((k): k is string => !!k);
  const words = [
    ...(['en', 'hi', 'gu'] as Lang[]).flatMap((lang) => keys.map((k) => t(lang, k))),
    ...skill.fields.flatMap((f) => f.aliases ?? []),
    ...skill.documents.flatMap((d) => [...d.aliases, ...(d.alternatives ?? []).flatMap((k) => paperKind(k)?.aliases ?? [])]),
    ...skill.gates.map((g) => g.id.replace(/_/g, ' ')),
  ];
  const out = new Set(words.flatMap(tokenize).filter((w) => w.length >= 3 && !ABOUT_THIS_TOKENS.has(w)));
  vocabCache.set(skill.id, out);
  return out;
}

/** One word heard is one of the form's words, or the same word with an ending ("આવકનો", "incomes"). */
function formWord(vocab: Set<string>, tk: string): boolean {
  if (vocab.has(tk)) return true;
  if (tk.length < 4) return false;
  for (const v of Array.from(vocab)) if (v.length >= 4 && (tk.startsWith(v) || v.startsWith(tk))) return true;
  return false;
}

/**
 * A "what is …?" or "where is …?" that asks about something the form and the question on screen never mention: "what is the
 * capital of France?", "is there parking here?", "where is the nearest ATM?". It is not about the question on screen, so the
 * help for that question does not answer it: a question for the counter ("unknown"), or off the forms. Never for "what is
 * this?", "what does it mean?", "what should I write?" or a question naming any word of the form ("what is the annual
 * limit?"), which the help answers.
 */
export function asksAboutElse(raw: string, ctx: IntentCtx): boolean {
  if (!ctx.skill) return false;
  const vocab = formVocab(ctx.skill);
  // Short words are endings and particles ("से", "થી", "to"): never what a question is about.
  const rest = tokenize(raw).filter((tk) => tk.length > 2 && !ABOUT_THIS_TOKENS.has(tk) && !ASK_WORD_TOKENS.has(tk) && !/^\d+$/.test(tk));
  return rest.length > 0 && !rest.some((tk) => formWord(vocab, tk));
}

/** The question for a "what is …?" about something else: off the forms when its words say so, else for the counter. */
export const elseAsked = (raw: string): Interp => ({ text: raw, intent: 'question', faq: offTopicHits(raw).length ? 'off_topic' : 'unknown' });
