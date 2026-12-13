import type { FieldType, Interp, Lang, Skill, Step } from './types';
import { paperKind, routeRequest } from './skills';
import { askingParts, asksFor, asksInWords, COUNTER_FAQ, faqTopic, isCheckIn, LIKING_SAID, looksLikeQuestion, matchFaq, OFF_TOPIC_NAMES, offTopicHits, sentenceParts } from './faq';
import { KB_EXTRA, kbMatch, papersHeard } from './kb';
import { allKinds, formAlts, kindsHeard } from './papers';
import { t } from './i18n';
import { CHANGE_HELPER_TOKENS, CHANGE_VERB_TOKENS, mentionsNamePart } from './corrections';
import { aboutHearing, checkIn, checkInOf, noWord, notUnderstood, untagged, waitOpener } from './checkin';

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

const YES_TOKENS = new Set([
  'હા', 'હાં', 'હાજી', 'જી', 'બરાબર', 'સાચું', 'સાચુ', 'ઠીક', 'ચાલો', 'ઓકે',
  'हाँ', 'हां', 'हा', 'जी', 'हाँजी', 'सही', 'ठीक', 'बिल्कुल', 'ओके',
  'yes', 'yeah', 'yep', 'ok', 'okay', 'correct', 'right', 'sure', 'haan', 'ha', 'haa',
]);
const DOC_YES_TOKENS = new Set(['છે', 'ચે', 'है', 'hai', 'chhe', 'che', 'have', 'got', 'બધા', 'બધું', 'બધાં', 'सब', 'सभी', 'sab', 'badha', 'all', 'everything']);
const NEGATION_TOKENS = new Set(['no', 'not', 'without', 'missing', 'lost', 'dont', "don't", 'nahi', 'nahin', 'nathi', 'ના', 'નથી', 'નહીં', 'નહિ', 'नहीं', 'नही', 'ना', 'ખોવાઈ', 'ખોવાય', 'खो', 'खोया', 'खोई']);
const NO_TOKENS = new Set([
  'ના', 'નહીં', 'નહિ', 'ખોટું', 'ખોટુ', 'નથી',
  'ना', 'नहीं', 'नही', 'गलत', 'नहीं है',
  'no', 'nope', 'wrong', 'nahi', 'nahin', 'na',
]);
/**
 * Yes words that a no-word turns around: "ठीक नहीं", "ઠીક નથી", "सही नहीं है", "not correct" are a no. "जी" and "જી" beside a
 * no are polite, not a yes: "नहीं जी, बिल्कुल नहीं", "जी नहीं", "ના જી" are a no (QA-15).
 */
const TURNED_BY_NO_TOKENS = new Set(['ठीक', 'ઠીક', 'सही', 'સાચું', 'સાચુ', 'બરાબર', 'बिल्कुल', 'correct', 'right', 'जी', 'જી']);
/** The words that turn them: the no-words, and "not", "isn't", "don't", "nathi", "never". */
const TURNER_TOKENS = new Set([...Array.from(NO_TOKENS), 'not', "isn't", 'isnt', "don't", 'dont', 'nathi', 'never']);

/**
 * Softer ways of saying yes: "theek hai", "હો", "બરોબર", "yup". They count only in a short reply with no no-word,
 * so "theek nahi hai" stays a no and "bilkul theek nahi" is never read as yes, and never at a rule check.
 */
const SOFT_YES_TOKENS = new Set([
  'theek', 'thik', 'thek', 'barobar', 'barabar', 'yup', 'sahi', 'bilkul', 'sachu', 'saachu', 'perfect', 'alright', 'fine', 'chalega', 'chalse',
  'હો', 'બરોબર', 'ચાલશે', 'चलेगा',
]);
/** The soft yes words that say "it will do": with anything else named ("ઝેરોક્ષ ચાલશે", "photocopy chalega") they ask whether that will do. */
const WILL_DO_SOFT_TOKENS = new Set(['chalega', 'chalegi', 'chalse', 'chalshe', 'ચાલશે', 'चलेगा', 'चलेगी']);
/** Words that may stand with a "will do" and still leave it a soft yes: "ye chalega", "aa chalse", "sab chalega", "હા, ચાલશે". */
const WILL_DO_BARE_TOKENS = new Set(['ye', 'yeh', 'yah', 'woh', 'wo', 'vo', 'aa', 'e', 'this', 'that', 'it', 'one', 'bhi', 'pan', 'to', 'toh', 'यह', 'ये', 'वो', 'वह', 'भी', 'तो', 'આ', 'એ', 'પણ', 'તો']);
/** The Gujarati tag that asks "won't it?" at the end: "ચાલશે ને", "chalse ne". */
const ASK_TAG_TOKENS = new Set(['ne', 'ને']);
/** "Right?" tags said with a soft yes ("chalega na?"): nothing named. */
const TAG_TOKENS = new Set(['na', 'naa', 'ना', 'ના']);

/**
 * A sentence that asks something, by a question word, a "?", a tag ("ke nahi", "ya nahi") or the Gujarati "ને" at the end.
 * A soft yes said so ("ઝેરોક્ષ ચાલશે?", "theek hai?", "chalse ne") is a question, never a yes (QA-04).
 */
function asksSoftly(text: string): boolean {
  const toks = tokenize(text);
  return asksQuestion(text) || ASK_TAG_TOKENS.has(toks[toks.length - 1] ?? '');
}

/**
 * A soft yes ("chalega", "ચાલશે", "theek hai") that asks instead of answering: said as a question ("ઝેરોક્ષ ચાલશે?",
 * "theek hai?", "chalse ne"), or a "will it do" about something named ("photocopy chalega", "xerox chalse"). "Will X do?"
 * is a question about X. Never with a plain yes word ("haan, chalega"), and never a part that only answers.
 * `bare`: nothing but yes words and filler, so there is nothing to answer ("ચાલશે?", "theek hai?").
 */
/**
 * A sentence that asks, by its words, and holds no yes word at all ("will a photocopy do?", "is it free?"): never a yes,
 * whatever a model calls it. A plain yes said with a rising tone ("correct?", "ok?") holds its yes word.
 */
export function asksWithoutYes(text: string): boolean {
  return asksInWords(text) && !tokenize(text).some((tk) => YES_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk) || DOC_YES_TOKENS.has(tk));
}

export function softYesAsked(text: string): { asked: boolean; bare: boolean } {
  const toks = tokenize(text);
  const none = { asked: false, bare: false };
  if (!toks.some((tk) => SOFT_YES_TOKENS.has(tk) || WILL_DO_SOFT_TOKENS.has(tk)) || toks.some((tk) => YES_TOKENS.has(tk) && !TURNED_BY_NO_TOKENS.has(tk))) return none;
  const filler = (tk: string) => YES_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk) || WILL_DO_SOFT_TOKENS.has(tk) || YES_NO_FILLER_TOKENS.has(tk) || ASK_TAG_TOKENS.has(tk) || BARE_YES_NO_TOKENS.has(tk) || TAG_TOKENS.has(tk);
  const bare = toks.every((tk) => filler(tk) || WILL_DO_BARE_TOKENS.has(tk));
  const named = toks.some((tk) => WILL_DO_SOFT_TOKENS.has(tk)) && !bare;
  return asksSoftly(text) || named ? { asked: true, bare: toks.every(filler) } : none;
}

/** A part that asks whether something will do ("ઝેરોક્ષ ચાલશે?", "photocopy chalega"), not a bare "ચાલશે?". */
function willDoAsks(part: string): boolean {
  const w = softYesAsked(part);
  return w.asked && !w.bare;
}

const has = (low: string, words: string[]) => words.some((w) => low.includes(w));

/** "Is not" in two words, which no single word holds: "નહીં હોય", "नहीं है". */
const IS_NOT_PHRASES = ['નહીં હોય', 'नहीं है'];

/*
 * Repeat, slowly and back are matched as whole words or phrases, never inside a word: ધીરેન, धीरेंद्र and ફરીદા are names,
 * not "slowly" or "again", and "Backer" is not "back" (audit Tier 1 #4).
 */
const REPEAT_PHRASES = ['ફરી', 'ફરીથી', 'ફરીવાર', 'दोबारा', 'दुबारा', 'फिर से', 'फ़िर से', 'फिरसे', 'repeat', 'again', 'once more', 'phir se', 'fir se', 'phirse', 'firse', 'dobara', 'dubara', 'fari', 'farithi'];
const SLOW_PHRASES = ['ધીમે', 'ધીમેથી', 'ધીરે', 'ધીરેથી', 'धीरे', 'slow', 'slowly', 'slower', 'dheere', 'dhire', 'dheeme', 'dhime'];
const BACK_PHRASES = ['પાછળ', 'પાછા', 'पीछे', 'वापस', 'go back', 'previous', 'back', 'peeche', 'piche', 'pichhe', 'peechhe', 'wapas', 'vapas', 'pachal', 'pachhal', 'paachal'];
/** Words that go with a command without adding anything to it: "please say it again", "થોડું ધીમે બોલો", "पीछे जाओ". */
const COMMAND_COMPANION_TOKENS = new Set([
  'please', 'pls', 'say', 'speak', 'tell', 'it', 'that', 'the', 'question', 'once', 'more', 'go', 'one', 'step', 'can', 'could', 'you', 'a', 'bit', 'little', 'sir', 'madam', 'ji',
  'bolo', 'boliye', 'bolie', 'kaho', 'kahiye', 'batao', 'bataiye', 'jao', 'jaiye', 'chalo', 'thoda', 'zara', 'jara', 'karo', 'kijiye', 'se', 'ek', 'baar', 'bar', 'vaar', 'var',
  'બોલો', 'બોલશો', 'બોલજો', 'કહો', 'કહેશો', 'કહેજો', 'જાઓ', 'જાવ', 'ચાલો', 'થોડું', 'થોડા', 'જરા', 'પ્લીઝ', 'જી', 'સવાલ', 'પ્રશ્ન', 'કરો', 'એક', 'વાર', 'વખત',
  'बोलो', 'बोलिए', 'बोलिये', 'बोलें', 'कहो', 'कहिए', 'कहिये', 'बताओ', 'बताइए', 'जाओ', 'जाइए', 'चलो', 'थोड़ा', 'ज़रा', 'जरा', 'प्लीज', 'जी', 'सवाल', 'से', 'करो', 'कीजिए', 'एक', 'बार',
]);

const phraseToks = (list: string[]): string[][] => list.map((p) => tokenize(p));
const COMMANDS: { intent: 'repeat' | 'slow' | 'back'; phrases: string[][]; max: number }[] = [
  { intent: 'repeat', phrases: phraseToks(REPEAT_PHRASES), max: 4 },
  { intent: 'slow', phrases: phraseToks(SLOW_PHRASES), max: 5 },
  { intent: 'back', phrases: phraseToks(BACK_PHRASES), max: 4 },
];
const COMMAND_TOKENS = new Set(COMMANDS.flatMap((c) => c.phrases.flat()));

/** True when the words hold one of the phrases as whole, consecutive words. */
function holdsPhrase(toks: string[], phrases: string[][]): boolean {
  return phrases.some((p) => {
    for (let i = 0; i + p.length <= toks.length; i++) if (p.every((w, j) => toks[i + j] === w)) return true;
    return false;
  });
}

/**
 * Which command a short sentence gives (repeat, slowly or back), matched as whole words, within each command's word limit.
 * Where a name is asked for or read back, a command word beside any other word ("ધીરે Patel") may be part of the name, so it
 * counts only when the rest are words that go with a command ("ધીમે બોલો", "please repeat").
 */
function commandIn(toks: string[], nameField = false): 'repeat' | 'slow' | 'back' | null {
  const c = COMMANDS.find((x) => toks.length <= x.max && holdsPhrase(toks, x.phrases));
  if (!c) return null;
  return nameField && !onlyCommandWords(toks) ? null : c.intent;
}

const onlyCommandWords = (toks: string[]): boolean => toks.length > 0 && toks.every((tk) => COMMAND_TOKENS.has(tk) || COMMAND_COMPANION_TOKENS.has(tk));

/**
 * The command the sentence gives when it holds nothing but a command and the words that go with one: "repeat", "please say
 * it again", "थोड़ा धीरे बोलिए", "પાછળ જાઓ". Null for anything with other content ("ધીરેન પટેલ", "go back to the name").
 * These are the commands the app answers with no model call (lib/turn.ts).
 */
export function pureCommand(text: string): 'repeat' | 'slow' | 'back' | null {
  const toks = tokenize(text);
  return onlyCommandWords(toks) ? commandIn(toks) : null;
}
const WHY_PHRASES = ['કેમ', 'શા માટે', 'શું કામ', 'क्यों', 'क्यूँ', 'क्यूं', 'why'];
const WHAT_PHRASES = ['શું છે', 'આ શું', 'એટલે શું', 'क्या है', 'यह क्या', 'क्या होता', 'what is', 'what does', 'what'];
const DONT_HAVE_PHRASES = ['નથી', 'નહીં હોય', 'नहीं है', 'नही है', "don't have", 'dont have', 'do not have', 'not have', 'no idea', "don't know", 'khabar nahi'];
const SKIP_PHRASES = ['છોડો', 'છોડી દો', 'skip', 'छोड़', 'छोड़ो'];
/**
 * "I don't know", "पता नहीं", "मालूम नहीं", "ખબર નથી", "not sure", "shayad": the person does not know. Where a yes or no is asked
 * it decides nothing (QA-05): never the "no" its "नहीं" or "નથી" sounds like (that failed or passed a rule, or marked the papers
 * missing). Where a value is asked it is "I don't know it" (left for the employee), as before.
 */
const DONT_KNOW_PATTERNS: RegExp[] = [
  /\b(?:do\s*n'?t|do\s+not|did\s*n'?t|did\s+not)\s+(?:really\s+)?know\b/u, /\bdunno\b/u, /\bno\s+(?:idea|clue)\b/u, /\bnot\s+(?:really\s+|quite\s+|very\s+|so\s+|too\s+)?(?:sure|certain)\b/u, /\bwho\s+knows\b/u,
  /\b(?:do\s*n'?t|do\s+not|can'?t|cannot|can\s+not)\s+(?:remember|recall|say)\b/u,
  /\b(?:pata|pta|maloom|malum|maaloom|maalum|yaad|yad|pakka|pakki|khabar|khabr|khyal|khyaal|khatri)\s+(?:nahi|nahin|nai|nhi|nathi)\b/u,
  /\b(?:nahi|nahin|nai|nhi)\s+(?:pata|pta|maloom|malum|maaloom|maalum|yaad)\b/u, /\b(?:kya|kia)\s+pata\b/u, /\b(?:shu|su)\s+khabar\b/u,
  /(?:पता|मालूम|याद|पक्का|खबर|ख़बर|ज्ञात)\s*(?:नहीं|नही)/u, /(?:नहीं|नही)\s*(?:पता|मालूम|याद)/u, /क्या\s+पता/u,
  /(?:ખબર|ખ્યાલ|યાદ|ખાતરી|જાણ)\s*(?:નથી|નહીં|નહિ)/u, /શું\s+ખબર/u,
];
/** "Maybe", "शायद", "કદાચ": no yes or no either, but not "I don't know it" where a value is asked. */
const MAYBE_PATTERNS: RegExp[] = [/\b(?:maybe|perhaps|shayad|shaayad|kadach|kadaach)\b/u, /शायद/u, /કદાચ/u];
/** Words that may stand with "I don't know" without saying anything more: "mujhe pata nahi", "ना, मुझे नहीं पता", "sorry, no idea". */
const DONT_KNOW_FILLER_TOKENS = new Set([
  'i', "i'm", 'im', 'am', 'me', 'really', 'exactly', 'actually', 'sorry', 'sir', 'madam', 'maam', 'ji', 'jee', 'bhai', 'ben', 'it', 'that', 'for', 'sure', 'to', 'be', 'honest', 'about',
  'mujhe', 'muje', 'mujhko', 'hame', 'hamen', 'humein', 'mane', 'amne', 'abhi', 'hamna', 'to', 'toh', 'hai', 'he', 'che', 'chhe', 'ki', 'ke', 'kuch', 'koi', 'bilkul',
  'मुझे', 'मुझको', 'हमें', 'अभी', 'तो', 'है', 'कि', 'कुछ', 'कोई', 'बिल्कुल', 'जी', 'भाई', 'साहब', 'सर', 'मैडम', 'સાહેબ', 'મને', 'અમને', 'હમણાં', 'તો', 'છે', 'કે', 'કંઈ', 'કાંઈ', 'બિલકુલ', 'જી', 'ભાઈ', 'બેન',
]);

/**
 * True when the sentence only says "I don't know" (perhaps with a yes or no word, or "sorry"): "पता नहीं", "मुझे नहीं पता",
 * "ખબર નથી", "I don't know", "no idea", "not sure", "maybe". "I don't know the date" or "पता नहीं आधार कहाँ है" say more, and
 * are read as usual.
 */
export function saysDontKnow(text: string, maybe = true): boolean {
  let low = lower(text).replace(/[’‘]/g, "'");
  const res = maybe ? [...DONT_KNOW_PATTERNS, ...MAYBE_PATTERNS] : DONT_KNOW_PATTERNS;
  if (!res.some((re) => re.test(low))) return false;
  for (const re of res) low = low.replace(new RegExp(re.source, 'gu'), ' ');
  return tokenize(low).every((tk) => DONT_KNOW_FILLER_TOKENS.has(tk) || YES_TOKENS.has(tk) || NO_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || BARE_YES_NO_TOKENS.has(tk) || TURNER_TOKENS.has(tk));
}

/** Asking to change something: Gujarati and Hindi stems match inside a word ("બદલો", "बदलना"), Latin words whole. */
const CHANGE_PHRASES = ['બદલ', 'સુધાર', 'बदल', 'सुधार'];
const CHANGE_TOKENS = ['change', 'edit', 'fix', 'correct', 'update', 'modify', 'badlo', 'badliye', 'badalna', 'badalni', 'badlna', 'sudharo', 'sudharna', 'badlavu', 'badalvu', 'sudharvu'];
/** Words after which "correct" is a verb ("correct the name", "correct it"); "the correct name is X" is a value, not a change. */
const CORRECT_OBJECT_TOKENS = new Set(['the', 'my', 'it', 'this', 'that', 'his', 'her', 'its', 'their', 'our', 'a']);
/** Saying a value is wrong: "the date is wrong", "surname galat hai", "નંબર ખોટો છે", "नाम गलत है". */
const VALUE_WRONG_TOKENS = new Set(['wrong', 'incorrect', 'mistake', 'galat', 'galt', 'ghalat', 'khotu', 'khoti', 'khoto', 'गलत', 'ग़लत', 'गलती', 'ગલત', 'ખોટું', 'ખોટુ', 'ખોટી', 'ખોટો', 'ભૂલ']);
/** "Make it", "write": a change only together with words that name a detail ("उपनाम शाह करो", "અટક શાહ કરો", "make the surname Shah"). */
const SET_TOKENS = ['make', 'put', 'write', 'karo', 'kardo', 'kijiye', 'likho', 'lakho'];
const SET_PHRASES = ['kar do', 'करो', 'कर दो', 'कीजिए', 'करें', 'लिखो', 'लिखिए', 'કરો', 'કરી દો', 'કરજો', 'લખો'];
const SPELL_PHRASES = ['spell', 'spelling', 'letters', 'સ્પેલ', 'સ્પેલિંગ', 'અક્ષર', 'स्पेल', 'स्पेलिंग', 'अक्षर'];
const PRINT_PHRASES = ['છાપો', 'છાપ', 'प्रिंट', 'print', 'पिंट'];

/* ---- sending at the review ---- */

const nfcSet = (words: string[]) => new Set(words.map((w) => w.normalize('NFC')));
/**
 * Words that send the form at the review (or print it), matched as whole words only: "Jamalpur" is not "jama", "જમાઈ"
 * is not "જમા", "भेजने" is not "भेज".
 */
const SEND_TOKENS = nfcSet([
  'send', 'submit', 'done', 'finish', 'finished', 'print', 'printout',
  'bhej', 'bhejo', 'bhejdo', 'bhejiye', 'bhejie', 'bhejna', 'jama', 'mokal', 'mokli', 'moklo', 'mokalo', 'moklido', 'mokaldo', 'moklijo', 'moklavu', 'mokalvu',
  'भेज', 'भेजो', 'भेजिए', 'भेजिये', 'भेजें', 'भेजना', 'भेजदो', 'जमा', 'सबमिट', 'प्रिंट', 'पिंट',
  'મોકલ', 'મોકલો', 'મોકલી', 'મોકલજો', 'મોકલશો', 'મોકલવું', 'મોકલવાનું', 'જમા', 'સબમિટ', 'છાપો', 'છાપ', 'છાપી', 'પ્રિન્ટ',
]);
/** Send words that only say something is finished: they send the whole form, not "done with the name, now the income". */
const COMPLETION_TOKENS = nfcSet(['done', 'finish', 'finished']);
/** "Next", "agla", "अगला", "આગળ": moving on to another part, so "done" there is not the whole form. */
const NEXT_TOKENS = nfcSet(['next', 'agla', 'agle', 'agli', 'अगला', 'अगली', 'अगले', 'આગળ', 'આગળનું', 'પછીનું']);
/** Words naming one detail of a form ("done with the name"), whatever the form. */
const DETAIL_TOKENS = nfcSet([
  'name', 'surname', 'income', 'date', 'birth', 'dob', 'address', 'number', 'purpose', 'place', 'amount', 'year', 'field', 'detail', 'details',
  'registration', 'father', 'mother', 'parent', 'husband', 'wife', 'child', 'village', 'ward', 'paper', 'papers', 'document', 'documents',
  'naam', 'aay', 'aavak', 'avak', 'tarikh', 'tareekh', 'pata', 'sarnamu', 'nambar', 'hetu', 'karan', 'vigat', 'jankari',
  'नाम', 'उपनाम', 'आय', 'आमदनी', 'तारीख', 'तारीख़', 'जन्म', 'पता', 'नंबर', 'कारण', 'उद्देश्य', 'जानकारी', 'कागज़', 'कागज',
  'નામ', 'અટક', 'આવક', 'તારીખ', 'જન્મ', 'સરનામું', 'નંબર', 'હેતુ', 'કારણ', 'વિગત', 'માહિતી', 'કાગળ',
]);
/** Words for the whole form: "all the details are right, done" is the whole form after all. */
const WHOLE_FORM_TOKENS = nfcSet(['all', 'everything', 'every', 'whole', 'entire', 'form', 'sab', 'sabhi', 'saari', 'sari', 'sara', 'poora', 'pura', 'puri', 'badhu', 'badha', 'aakhu', 'सब', 'सभी', 'सारी', 'सारा', 'पूरा', 'पूरी', 'फ़ॉर्म', 'फॉर्म', 'બધું', 'બધી', 'બધા', 'આખું', 'ફોર્મ']);
/** Two words that send together, and only together: "ho gaya", "થઈ ગયું", "हो गया". */
const SEND_PAIRS = [['ho', 'gaya'], ['ho', 'gya'], ['thai', 'gayu'], ['thai', 'gyu'], ['thai', 'gaya'], ['हो', 'गया'], ['થઈ', 'ગયું'], ['થઇ', 'ગયું']].map((p) => p.map((w) => w.normalize('NFC')));
const SEND_PAIR_TOKENS = new Set(SEND_PAIRS.flat());
/** "Before", "then", "first", "pehle", "phir", "बाद", "પછી": a send that comes after something else is not a send now. */
const SEQUENCE_TOKENS = nfcSet([
  'before', 'then', 'first', 'after', 'afterwards', 'pehle', 'pahle', 'pehla', 'pahla', 'phir', 'fir', 'baad', 'badme', 'pachhi', 'pachi', 'pela', 'pehlan',
  'पहले', 'फिर', 'फ़िर', 'बाद', 'પહેલાં', 'પહેલા', 'પછી',
]);
/** "Read it again", "पढ़कर सुनाओ", "ફરી વાંચી સંભળાવો": the form read out once more. */
const READ_TOKENS = nfcSet([
  'read', 'reread', 'repeat', 'again', 'padh', 'padho', 'padhkar', 'padhke', 'padhiye', 'sunao', 'sunaiye', 'sunado', 'dobara', 'dubara',
  'vanch', 'vancho', 'vanchi', 'vanchine', 'sambhlavo', 'sambhalavo', 'fari', 'farithi',
  'पढ़', 'पढ़ो', 'पढ़कर', 'पढ़के', 'पढ़िए', 'पढ़ें', 'सुनाओ', 'सुनाइए', 'सुनाएं', 'दोबारा', 'दुबारा',
  'વાંચ', 'વાંચો', 'વાંચી', 'વાંચીને', 'વાંચજો', 'સંભળાવો', 'સંભળાવ', 'સંભળાવશો', 'ફરી', 'ફરીથી',
]);
/** "Once more", "फिर से", "ફરી એક વાર": read out again, in words that are not one token. */
const READ_AGAIN_PATTERN = /\b(?:once more|one more time)\b|फिर से|फ़िर से|ફરી\s+એક\s+વાર/u;
/** "Let me check", "I haven't finished checking", "dekhna hai", "ચેક કરવું છે": still looking. */
const CHECK_TOKENS = nfcSet([
  'check', 'checking', 'checked', 'verify', 'look', 'looking', 'dekh', 'dekhna', 'dekhne', 'dekho', 'dekhlu', 'chek', 'joi', 'jou', 'jovu', 'tapas',
  'चेक', 'जांच', 'जाँच', 'जांचना', 'देख', 'देखना', 'देखने', 'देखो', 'देखूं', 'ચેક', 'જોઉં', 'જોવું', 'જોઈ', 'તપાસ', 'તપાસી',
]);
/** "Send me a copy", "send it to my son", "मुझे भेजो", "મને મોકલો": sent somewhere else, not to the counter. */
const RECIPIENT_TOKENS = nfcSet([
  'me', 'my', 'mine', 'myself', 'him', 'her', 'them', 'his', 'copy', 'copies', 'whatsapp', 'email', 'mail', 'sms', 'message',
  'mujhe', 'mujhko', 'mere', 'meri', 'mera', 'usko', 'unko', 'mane', 'mara', 'mari', 'maru', 'maro', 'nakal', 'kopi',
  'मुझे', 'मुझको', 'मेरे', 'मेरी', 'मेरा', 'उसे', 'उसको', 'उनको', 'कॉपी', 'कापी', 'प्रति',
  'મને', 'મારા', 'મારી', 'મારો', 'મારું', 'તેને', 'એને', 'કોપી', 'નકલ',
]);
/** "Don't send it yet", "abhi mat bhejo", "હમણાં ના મોકલો", "I haven't": not now. */
const NOT_NOW_TOKENS = nfcSet([
  'mat', 'मत', 'yet', 'wait', 'hold', 'later', 'ruko', 'ruk', 'रुको', 'रुकिए', 'રોકો', 'થોભો',
  "haven't", 'havent', "didn't", 'didnt', "isn't", 'isnt', "can't", 'cant', 'never',
]);
/**
 * "No changes", "nothing to change", "no, everything is correct", "कुछ नहीं बदलना", "કંઈ બદલવું નથી": nothing to change.
 * Taken out before the rest is read, so their "no" or "nahi" does not stop the send that follows ("no changes, send it").
 */
const NO_CHANGE_PATTERNS: RegExp[] = [
  /\b(?:no|nothing)\s+(?:more\s+)?(?:changes?|corrections?)(?:\s+needed)?\b/giu,
  /\bnothing\s+(?:to|i\s+want\s+to|needs\s+to\s+be)\s+(?:change|correct)(?:ed)?\b/giu,
  /\bno\s+need\s+to\s+change\b/giu,
  /^\s*no\b[\s,.!-]*(?=(?:everything|all|it|it's|its|that's|thats|this)\b[^.]*\b(?:correct|fine|right|ok|okay|good|perfect)\b)/giu,
  /\b(?:kuch|kuchh|kuchhu)\s+(?:nahi|nahin|nai)\s+badal\w*(?:\s+(?:hai|he))?/giu,
  /\bkoi\s+(?:badlav|badlaav|change|sudhar)\s+(?:nahi|nahin|nai)(?:\s+(?:hai|he))?/giu,
  /कुछ\s+(?:भी\s+)?(?:नहीं|नही)\s+बदल\S*(?:\s+है)?/gu,
  /कोई\s+(?:बदलाव|परिवर्तन|सुधार|चेंज)\s+(?:नहीं|नही)(?:\s+है)?/gu,
  /\b(?:kai|kain|kashu|kasu|kai\s+pan)\s+badal\w*\s+(?:nathi|nai)\b/giu,
  /\bkoi\s+ferfar\s+nathi\b/giu,
  /(?:કંઈ|કઈ|કશું|કાંઈ|કંઈ\s+પણ)\s+બદલ\S*\s+નથી/gu,
  /કોઈ\s+ફેરફાર\s+નથી/gu,
];

/** The sentence without its "nothing to change" parts, and whether there were any. */
function withoutNoChange(raw: string): { rest: string; noChange: boolean } {
  let rest = raw.normalize('NFC');
  for (const re of NO_CHANGE_PATTERNS) rest = rest.replace(re, ' , ');
  return { rest, noChange: rest !== raw.normalize('NFC') };
}

/** A send word, or a two-word send phrase, among these words. */
function sendWordIn(toks: string[]): boolean {
  if (toks.some((tk) => SEND_TOKENS.has(tk))) return true;
  return SEND_PAIRS.some(([a, b]) => toks.some((tk, i) => tk === a && toks[i + 1] === b));
}

/** Words that go with a plain send without adding anything: "please send it to the counter", "हाँ, भेज दो", "હા, મોકલી દો". */
const SEND_COMPANION_TOKENS = nfcSet([
  'please', 'it', 'now', 'do', 'the', 'form', 'go', 'ahead', 'everything', 'all', 'is', 'fine', 'good', 'ok', 'okay', 'yes', 'haan', 'ji', 'karo', 'kar', 'kijiye', 'sab', 'theek', 'hai',
  'to', 'counter', 'i', 'am', "i'm", 'we', 'are', 'de', 'dijiye', 'kari', 'karjo', 'aapo', 'badhu', 'barabar', 'che', 'chhe', 'have', 'par', 'pe', 'correct', 'right',
  'हाँ', 'हां', 'करो', 'कर', 'दो', 'दीजिए', 'कीजिए', 'करें', 'जी', 'सब', 'ठीक', 'है', 'अब', 'काउंटर', 'पर', 'को', 'सही',
  'હા', 'કરો', 'આપો', 'જી', 'બધું', 'બરાબર', 'છે', 'હવે', 'કરી', 'દો', 'કાઉન્ટર', 'પર', 'ને', 'સાચું',
]);

export interface SendCheck {
  /** The form should go now. */
  send: boolean;
  /** The person asked for the form to be read out again first. */
  read: boolean;
  /**
   * Something in the sentence says "not yet" (a sequence, a read or check cue): a yes in it is not a send either
   * ("ok, let me check first"). A question mark or "me" / "a copy" stop only a send word, not a plain yes.
   */
  holdsYes: boolean;
  /** A send word that something above stops ("ok, don't send it yet", "yes, send me a copy"): no yes either. */
  held: boolean;
  /** Short and nothing but a send ("send it", "done", "મોકલી દો", "no changes, submit"): code answers with no model call. */
  plain: boolean;
}

/**
 * What a sentence said at the review means for sending the form. A send word counts only as a whole word, and not with:
 * a sequence ("read it before you send it", "pehle check karna hai phir bhejna"), a read or check cue, someone else to
 * send it to ("send me a copy", "send it to my son"), a question ("done?"), a negation ("don't send it yet", "I haven't
 * finished checking"), a change or "wrong", or a call for the helper. "Done" alone (no send verb) does not send one part:
 * "done with the name, now the income", "નામ થઈ ગયું, હવે આવક", "done, next the date". "No changes" and its like are taken out first, so
 * "no changes, send it" and "કંઈ બદલવું નથી, મોકલી દો" send.
 */
export function sendCheck(text: string): SendCheck {
  const raw = text.trim();
  const { rest, noChange } = withoutNoChange(raw);
  const toks = tokenize(rest);
  const low = rest.toLowerCase();
  const hasSend = sendWordIn(toks);
  const read = toks.some((tk) => READ_TOKENS.has(tk)) || READ_AGAIN_PATTERN.test(low);
  const holdsYes = read || toks.some((tk) => SEQUENCE_TOKENS.has(tk) || CHECK_TOKENS.has(tk));
  const blocked =
    holdsYes || /[?？]/.test(raw) || toks.some((tk) => RECIPIENT_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || NOT_NOW_TOKENS.has(tk)) ||
    changeCue(rest) || saysWrong(rest) || asksInWords(rest) || wordHit(low, toks, CALL_TERMS);
  // Only "done" / "ho gaya" with a next part or one named detail, and no word for the whole form: that part is done, not the form.
  const explicit = toks.some((tk) => SEND_TOKENS.has(tk) && !COMPLETION_TOKENS.has(tk));
  const partial = hasSend && !explicit && (toks.some((tk) => NEXT_TOKENS.has(tk)) || (toks.some((tk) => DETAIL_TOKENS.has(tk)) && !toks.some((tk) => WHOLE_FORM_TOKENS.has(tk))));
  const send = hasSend && !blocked && !partial;
  const plain = send && toks.length <= (noChange ? 5 : 6) && toks.every((tk) => SEND_TOKENS.has(tk) || SEND_PAIR_TOKENS.has(tk) || SEND_COMPANION_TOKENS.has(tk));
  return { send, read, holdsYes, held: hasSend && !send, plain };
}

/** "Is it needed?": with a paper's name and no "have" or "not", the sentence asks about the paper. */
const NEED_PHRASES = ['જોઈએ', 'જોઇએ', 'જરૂરી', 'चाहिए', 'ज़रूरी', 'जरूरी', 'need', 'required', 'chahiye', 'chaiye', 'joie', 'joiye', 'jaruri', 'zaroori'];

/**
 * Words for a kind of field, in every language: "change the name", "the date is wrong", "the number". Matched as whole words
 * (Gujarati endings such as "નામમાં" dropped), so "surname" is not "name" and "No." is not a number.
 */
const NUMBER_TOKENS = ['નંબર', 'नंबर', 'number', 'numbar', 'nambar', 'સંખ્યા', 'संख्या', 'ક્રમાંક', 'क्रमांक'];
const TYPE_TOKENS: Record<FieldType, string[]> = {
  person_name: ['નામ', 'नाम', 'name', 'naam', 'spelling', 'સ્પેલિંગ', 'स्पेलिंग'],
  date: ['તારીખ', 'तारीख', 'तिथि', 'date', 'dob', 'tarikh', 'tareekh', 'taarikh'],
  regno: NUMBER_TOKENS,
  digits: NUMBER_TOKENS,
  amount: ['આવક', 'आय', 'income', 'amount', 'રકમ', 'रकम', 'salary', 'પગાર', 'पगार', 'कमाई', 'आमदनी', 'aavak', 'kamai', 'aamdani'],
  text: ['હેતુ', 'उद्देश्य', 'purpose', 'reason', 'કારણ', 'कारण'],
};

/** Label words that never tell one field from another: little words, and adjectives a value can have ("new", "correct"). */
const LABEL_STOP_TOKENS = new Set([
  'of', 'the', 'on', 'or', 'now', 'a', 'an', 'and', 'to', 'in', 'for', 'my', 'is', 'at', 'by', 'no', 'new', 'correct', 'right', 'current',
  'ની', 'નું', 'ના', 'નો', 'ને', 'પર', 'અથવા', 'હાલ', 'અને', 'નવા', 'નવો', 'નવી', 'સાચું', 'સાચુ', 'સાચી',
  'का', 'की', 'के', 'पर', 'या', 'अभी', 'और', 'में', 'से', 'नए', 'नया', 'नई', 'सही', 'कर',
]);
const GU_ENDS = ['માંથી', 'માં', 'નું', 'નાં', 'ના', 'ની', 'નો', 'ને', 'થી'];

/** A word as compared with field words: lower case, no "'s", and no Gujarati ending glued on ("માલિકનું" = "માલિક"). */
function stemWord(tok: string): string {
  let w = lower(tok).replace(/(?:'s|s')$/u, '');
  if (/\p{Script=Gujarati}/u.test(w)) {
    const end = GU_ENDS.find((e) => w.endsWith(e) && w.length > e.length + 1);
    if (end) w = w.slice(0, -end.length);
  }
  return w;
}
/** The same word said a little differently: "owners" = "owner", "बैनामे" = "बैनामा", "बच्चे" = "बच्चा". */
function core(w: string): string {
  return /^[a-z]+$/.test(w) ? w.replace(/s$/, '') : w.replace(/\p{M}+$/u, '');
}
const sameWord = (a: string, b: string): boolean => a === b || (core(a).length >= 3 && core(a) === core(b));

interface FieldWords {
  /** Distinct words of the field's label in the three languages, without type words and little words. */
  label: string[];
  /** The pack's own words for the field ("buyer", "ખરીદનાર"), each as a run of words. */
  aliases: string[][];
}
const WORDS_CACHE = new Map<string, { byField: Map<string, FieldWords>; df: Map<string, number> }>();
const STEMMED_TYPE_TOKENS = new Set(Object.values(TYPE_TOKENS).flat().map(stemWord));

/** Each field's words, from its label in Gujarati, Hindi and English and its aliases in the pack. Built once per form. */
function fieldWordsOf(skill: Skill): { byField: Map<string, FieldWords>; df: Map<string, number> } {
  const hit = WORDS_CACHE.get(skill.id);
  if (hit) return hit;
  const byField = new Map<string, FieldWords>();
  const df = new Map<string, number>();
  for (const f of skill.fields) {
    const label = new Set<string>();
    for (const l of ['gu', 'hi', 'en'] as Lang[]) for (const tk of tokenize(t(l, f.labelKey))) {
      const w = stemWord(tk);
      if (w.length > 1 && !LABEL_STOP_TOKENS.has(w) && !STEMMED_TYPE_TOKENS.has(w)) label.add(w);
    }
    for (const w of Array.from(label)) df.set(w, (df.get(w) ?? 0) + 1);
    const aliases = (f.aliases ?? []).map((a) => tokenize(a).map(stemWord)).filter((a) => a.length);
    byField.set(f.id, { label: Array.from(label), aliases });
  }
  const out = { byField, df };
  WORDS_CACHE.set(skill.id, out);
  return out;
}

/** Which field a sentence names, and how. */
export interface FieldMatch {
  /** The one field the words point at, when one stands out. */
  id?: string;
  /** The fields that fit equally well ("the surname" with a seller and a buyer), or the one that fits. */
  candidates: string[];
  /** The words of the sentence that named the field (its label or the pack's words for it), to drop before reading a new value. */
  used: string[];
  /** Only the kind of field was named ("the name", "the date"), not its label. */
  byType: boolean;
}

/**
 * The field a sentence names: "change the buyer's name", "the registration number is wrong", "પિતાનું નામ", "बैनामे की
 * तारीख". The words for a kind of field ("name", "date", "number", or a part of a name such as "surname") narrow it to those
 * fields; then the words of each field's label, in all three languages, and the pack's own words for it ("aliases") pick one.
 * A label word only one field has counts more than a shared one. No form-specific code: everything comes from the pack.
 */
export function matchField(skill: Skill | null | undefined, text: string): FieldMatch {
  const none: FieldMatch = { candidates: [], used: [], byType: false };
  if (!skill || !text.trim()) return none;
  const raw = tokenize(text);
  const stems = raw.map(stemWord);
  const types = new Set<string>();
  for (const [type, words] of Object.entries(TYPE_TOKENS)) if (stems.some((x) => words.some((w) => sameWord(x, stemWord(w))))) types.add(type);
  if (mentionsNamePart(text)) types.add('person_name');
  const typed = skill.fields.filter((f) => types.has(f.type));
  const pool = typed.length ? typed : skill.fields;
  const { byField, df } = fieldWordsOf(skill);
  let best = 0;
  let top: { id: string; used: Set<number> }[] = [];
  for (const f of pool) {
    const words = byField.get(f.id);
    if (!words) continue;
    let score = 0;
    const used = new Set<number>();
    stems.forEach((x, k) => {
      const w = words.label.find((l) => sameWord(x, l));
      if (!w) return;
      score += (df.get(w) ?? 1) === 1 ? 3 : 1;
      used.add(k);
    });
    for (const a of words.aliases) {
      for (let k = 0; k + a.length <= stems.length; k++) {
        if (!a.every((w, j) => sameWord(stems[k + j], w))) continue;
        score += 2 + 2 * a.length;
        for (let j = 0; j < a.length; j++) used.add(k + j);
        break;
      }
    }
    if (score > best) {
      best = score;
      top = [{ id: f.id, used }];
    } else if (score > 0 && score === best) top.push({ id: f.id, used });
  }
  if (best > 0) {
    const used = Array.from(new Set(top.flatMap((x) => Array.from(x.used)))).sort((a, b) => a - b).map((k) => raw[k]);
    return { ...(top.length === 1 ? { id: top[0].id } : {}), candidates: top.map((x) => x.id), used, byType: false };
  }
  if (!typed.length) return none;
  return { ...(typed.length === 1 ? { id: typed[0].id } : {}), candidates: typed.map((f) => f.id), used: [], byType: true };
}

/** An explicit request to change: "change", "edit", "correct the ...", "બદલો", "सुधारना है". Not "the correct name is ...". */
function asksChange(low: string, toks: string[]): boolean {
  if (has(low, CHANGE_PHRASES)) return true;
  return toks.some((tk, k) => (CHANGE_TOKENS.includes(tk) && (tk !== 'correct' || CORRECT_OBJECT_TOKENS.has(toks[k + 1] ?? ''))) || (CHANGE_VERB_TOKENS.has(tk) && CHANGE_HELPER_TOKENS.has(toks[k + 1] ?? '')));
}

/**
 * True when the sentence asks to change something or says a value is wrong: "change ...", "બદલો", "बदलना है", "correct the
 * name", "... is wrong", "galat hai", "ખોટું છે", "सही नहीं है". With `named`, also "make it ..." / "... करो" / "... કરો",
 * which ask for a change only when they come with words that name a detail.
 */
export function changeCue(text: string, named = false): boolean {
  const low = lower(text);
  const toks = tokenize(text);
  if (asksChange(low, toks) || toks.some((tk) => VALUE_WRONG_TOKENS.has(tk))) return true;
  // "सही नहीं है", "સાચું નથી", "not correct": a yes word turned by a no word.
  if (toks.some((tk) => TURNED_BY_NO_TOKENS.has(tk)) && toks.some((tk) => TURNER_TOKENS.has(tk))) return true;
  return named && (has(low, SET_PHRASES) || toks.some((tk) => SET_TOKENS.includes(tk)));
}

/* ---- another form asked for part-way through one ---- */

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
/** "For …" (the purpose after it), and "… के लिए", "… ke liye", "… માટે", "… mate" (the purpose before it). */
const FOR_AFTER_PATTERN = /(?:^|[^a-z])for\s+(.+)$/u;
const FOR_BEFORE_PATTERN = /^(.*?)(?:(?:^|[^a-z])(?:ke\s*liye|ke\s*lie|maa?te)(?=$|[^a-z])|के\s*लि(?:ए|ये)|માટે)/u;
const FORM_STEPS = new Set<Step>(['GATES', 'DOCS', 'FIELDS', 'REVIEW']);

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

/** The sentence without these words: Latin ones as whole words or phrases, Gujarati and Devanagari ones anywhere. */
function withoutWords(text: string, words: string[]): string {
  let low = lower(text);
  for (const w of [...words].map((x) => lower(x)).sort((a, b) => b.length - a.length)) {
    low = /^[a-z' -]+$/.test(w) ? low.replace(new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '\\-')}(?=$|[^a-z])`, 'g'), '$1 ') : low.split(w).join(' ');
  }
  return low;
}

/**
 * Another form asked for while one is being filled: "actually I want a death certificate copy", "असल में मुझे मृत्यु
 * प्रमाणपत्र की कॉपी चाहिए", "ખરેખર મારે મરણ દાખલાની નકલ જોઈએ છે". It must ask for it ("want", "चाहिए", "જોઈએ") and name the
 * form by its own words, not by the words of a kind of paper, nor at the papers step by the words of one of this form's
 * papers ("I want to bring the birth certificate" there is about a paper), nor only as what something is for. The one form, or the forms it fits equally; null for
 * anything else. The engine offers the switch (QA-03).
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
 * "एक चुटकुला सुनाओ", "આજે હવામાન કેવું છે?", "ક્રિકેટનો સ્કોર શું છે?" (lib/faq.ts offTopicHits). Mitra says she helps only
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

/** Every word of a form's own texts, in the three languages: its title, details, rule questions, papers and their names. */
const vocabCache = new Map<string, Set<string>>();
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

/** The words of ASK_TOKENS and ASK_PHRASES ("kahan", "milega", "ક્યાંથી"), one by one: made on first use, as they come later in the file. */
let asking: Set<string> | null = null;

/**
 * A "what is …?" or "where is …?" that asks about something the form and the question on screen never mention: "what is the
 * capital of France?", "is there parking here?", "where is the nearest ATM?". It is not about the question on screen, so the
 * help for that question does not answer it: a question for the counter ("unknown"), or off the forms. Never for "what is
 * this?", "what does it mean?", "what should I write?" or a question naming any word of the form ("what is the annual
 * limit?"), which the help answers.
 */
function asksAboutElse(raw: string, ctx: IntentCtx): boolean {
  if (!ctx.skill) return false;
  const vocab = formVocab(ctx.skill);
  const askWords = (asking ??= new Set([...Object.values(ASK_TOKENS).flat(), ...Object.values(ASK_PHRASES).flat()].flatMap(tokenize)));
  // Short words are endings and particles ("से", "થી", "to"): never what a question is about.
  const rest = tokenize(raw).filter((tk) => tk.length > 2 && !ABOUT_THIS_TOKENS.has(tk) && !askWords.has(tk) && !/^\d+$/.test(tk));
  return rest.length > 0 && !rest.some((tk) => formWord(vocab, tk));
}

/** The question for a "what is …?" about something else: off the forms when its words say so, else for the counter. */
const elseAsked = (raw: string): Interp => ({ text: raw, intent: 'question', faq: offTopicHits(raw).length ? 'off_topic' : 'unknown' });

/** Each language's name in all three scripts and as typed in Latin letters ("गुजराती में बोलो", "અંગ્રેજીમાં", "Gujarati mein"). */
const LANG_NAME_PHRASES: Record<Lang, string[]> = {
  gu: ['ગુજરાતી', 'ગુજરાતિ', 'गुजराती', 'गुजराथी', 'गुजरती', 'gujarati', 'gujrati', 'gujarathi', 'gujraati'],
  hi: ['હિન્દી', 'હિંદી', 'हिन्दी', 'हिंदी', 'hindi', 'hindee'],
  en: ['અંગ્રેજી', 'ઇંગ્લિશ', 'ઈંગ્લિશ', 'ઇંગ્લીશ', 'अंग्रेजी', 'अंग्रेज़ी', 'इंग्लिश', 'इंगलिश', 'english', 'inglish', 'angrezi', 'angreji', 'angrezee'],
};
/** Words asking to be spoken to in a language: a longer sentence with one of them and a language's name asks for it. */
const LANG_TALK_TERMS = [
  'speak', 'talk', 'language', 'switch', 'change', 'bolo', 'boliye', 'bolie', 'bolna', 'boliyo', 'baat', 'bhasha', 'bolsho', 'bolo ne', 'vaat',
  'बोलो', 'बोलिए', 'बोलिये', 'बोलना', 'बोल', 'बात', 'भाषा', 'બોલો', 'બોલજો', 'બોલશો', 'બોલવાનું', 'વાત', 'ભાષા',
];

/**
 * A language asked for: a short sentence with its name ("हिंदी में", "in Gujarati", "ગુજરાતીમાં"), or a longer one that asks
 * to be spoken to in it ("क्या आप गुजराती में बात कर सकते हैं"). The first of gu, hi, en named; null for none.
 */
function langAsked(low: string, toks: string[]): Lang | null {
  const l = (['gu', 'hi', 'en'] as Lang[]).find((x) => LANG_NAME_PHRASES[x].some((w) => low.includes(w)));
  if (!l) return null;
  return toks.length <= 4 || (toks.length <= 9 && saysAny(low, toks, LANG_TALK_TERMS)) ? l : null;
}

/** Lower case, then NFC (so a nukta written either way is the same letter). */
function lower(text: string): string {
  return text.toLowerCase().normalize('NFC');
}

function tokenize(text: string): string[] {
  return lower(text).split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
}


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
  where: ['કયાં', 'ક્યાં', 'ક્યાંથી', 'મળશે', 'મળે', 'દેખાશે', 'જોવા', 'कहाँ', 'कहां', 'मिलेगा', 'मिलेगी', 'मिलता', 'मिलती', 'दिखेगा', 'दिखता', 'देखूं', 'देखूँ'],
  why: ['shu mate', 'કેમ', 'શા માટે', 'શું કામ', 'શાના માટે', 'क्यों', 'क्यूँ', 'क्यूं', 'किसलिए', 'किस लिए', 'क्यों चाहिए'],
  what: ['શું છે', 'શું હોય', 'શું હોય છે', 'આ શું', 'એટલે શું', 'મતલબ', 'क्या है', 'क्या होता', 'क्या होती', 'यह क्या', 'ये क्या', 'मतलब', 'किसे कहते'],
};
/** English and Latin-letter phrases that ask, as patterns. */
const ASK_PATTERNS: Record<AskKind, RegExp> = {
  where: /\b(?:from where|how (?:do|can|to) i (?:get|find|see|check))\b/,
  why: /\bwhy\b/,
  what: /\b(?:kya (?:hai|hota|hoti|matlab|hota hai)|ye kya|yeh kya|shu (?:che|hoy|hoy che)|e shu|aa shu|su che|kise kehte|what is|what does)\b/,
};

/** English "what" and "where" ask only where a part of the sentence starts: "what is this?", not "that's what I said". */
const AT_START_TOKENS = new Set(['what', 'where']);

/** askKind for a whole sentence. */
export const askKindOf = (text: string): AskKind | null => askKind(lower(text), tokenize(text));

/** Which kind of help the sentence asks for, or null when it is not asking for help. Where beats why beats what. */
export function askKind(low: string, toks: string[]): AskKind | null {
  const tokenHit = (x: string) => toks.includes(x) && (!AT_START_TOKENS.has(x) || asksInWords(low));
  for (const kind of ['where', 'why', 'what'] as const) {
    if (ASK_TOKENS[kind].some(tokenHit) || has(low, ASK_PHRASES[kind]) || ASK_PATTERNS[kind].test(low)) return kind;
  }
  return null;
}

const CLAUSE_SPLIT_PATTERN = /[,;.]|\b(?:but|and|also|while|except)\b|(?:પણ|અને|સિવાય|બાકી|લેકિન|लेकिन|और|सिवाय|बाकी|मगर)/giu;

/**
 * Which papers the sentence says the person has (true) or lacks (false). Each clause is judged on its own:
 * "I have Aadhaar and ID but not the old certificate" -> old certificate missing, the others present.
 * "મારું આધાર છે" is the parent's own Aadhaar (their photo ID), not the child's: see papersHeard in lib/kb.ts.
 * A model can do this better; this keeps the app useful with no key.
 */
export function docsFromText(skill: Skill, text: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const clauses = lower(text).split(CLAUSE_SPLIT_PATTERN).map((c) => c.trim()).filter(Boolean);
  let carry = false;
  let last: string[] = [];
  for (const clause of clauses) {
    const tokens = tokenize(clause);
    const neg = tokens.some((tk) => NEGATION_TOKENS.has(tk));
    const hits = papersHeard(skill, clause).map((p) => p.doc);
    // "I don't have Aadhaar and ID": the negation carries into a bare follow-on clause.
    const verbless = tokens.length <= 3;
    // Decided per paper: once a clause says a paper is lacking, words heard elsewhere in the sentence ("I don't have the light
    // bill, will a ration card do?", where "ration" is also one of its words) do not make it had.
    for (const d of hits) out[d.id] = out[d.id] === false ? false : !(neg || (carry && verbless));
    // "I'm leaving my passbook at home, I don't have it": a "not" about "it" is about the paper just named.
    if (!hits.length && neg && tokens.some((tk) => BACK_REF_TOKENS.has(tk))) for (const id of last) out[id] = false;
    if (hits.length === 0 && neg) carry = true;
    else carry = neg && hits.length > 0;
    if (hits.length) last = hits.map((d) => d.id);
  }
  return out;
}

/** Words that point back to the paper just named: "it", "that one", "એ", "તે", "वो", "वह". */
const BACK_REF_TOKENS = new Set(['it', 'that', 'this', 'one', 'them', 'those', 'e', 'te', 'ae', 'એ', 'તે', 'એય', 'woh', 'vo', 'wo', 'वो', 'वह', 'यह', 'ये', 'वे']);

/* ---- something brought instead of a paper (docs/papers-sources.md) ---- */

/** Latin words match whole words, Latin phrases whole words in a row; Gujarati and Devanagari match anywhere. */
function saysAny(low: string, toks: string[], words: string[]): boolean {
  return words.some((w) => (/^[a-z']+$/.test(w) ? toks.includes(w) : /^[a-z' ]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}($|[^a-z])`).test(low) : low.includes(w)));
}
/** "Instead", "any other option", "बदले में", "તેના બદલે": a paper in place of another. */
const INSTEAD_TERMS = [
  'instead', 'alternative', 'alternatives', 'alternate', 'in place of', 'in its place', 'substitute', 'replacement', 'other option', 'another option', 'any option',
  'other options', 'other document', 'another document', 'other paper', 'another paper', 'other proof', 'another proof', 'badle', 'badale', 'badla', 'badlama', 'badle ma',
  'bajay', 'bajaye', 'ki jagah', 'ni jagyae', 'vikalp', 'option chhe', 'option che', 'option hai',
  'बदले', 'बजाय', 'की जगह', 'विकल्प', 'ऑप्शन', 'दूसरा कागज', 'दूसरा दस्तावेज', 'और कोई कागज',
  'બદલે', 'બદલામાં', 'ની જગ્યાએ', 'વિકલ્પ', 'ઓપ્શન', 'બીજો કાગળ', 'બીજો દસ્તાવેજ', 'બીજું ડોક્યુમેન્ટ', 'બીજો પુરાવો',
];
/** "Something else", "koi aur", "biju kai": with "will it do" or "can I bring", a question about what else is taken. */
const OTHER_TERMS = [
  'something else', 'anything else', 'what else', 'any other', 'koi aur', 'aur koi', 'koi dusra', 'koi doosra', 'dusra koi', 'aur kya', 'biju kai', 'bijo kai', 'biju kain',
  'biju shu', 'bijo koi', 'biju koi', 'koi biju',
  'कोई और', 'और कोई', 'कोई दूसरा', 'दूसरा कोई', 'और क्या', 'બીજું કંઈ', 'બીજુ કંઈ', 'બીજું કાંઈ', 'બીજો કોઈ', 'બીજું કોઈ', 'કોઈ બીજું', 'બીજું શું', 'બીજા કયા',
];
/** "Will it do?": "chalega", "ચાલશે", "accepted". */
const WILL_DO_TERMS = [
  'chalega', 'chalegi', 'chalenge', 'chal jayega', 'chalse', 'chalshe', 'chale', 'will do', 'will it do', 'would do', 'will work', 'would work', 'accepted', 'acceptable', 'allowed',
  'चलेगा', 'चलेगी', 'चलेंगे', 'चल जाएगा', 'चल जायेगा', 'ચાલશે', 'ચાલે', 'ચાલી જશે',
];
/** "Can I bring": "la sakte", "લાવી શકું". */
const BRING_TERMS = ['bring', 'la sakte', 'la sakta', 'la sakti', 'lau', 'laun', 'lavu', 'laavu', 'lavi', 'लाऊं', 'लाऊँ', 'ला सकते', 'ला सकता', 'ला सकती', 'लाना', 'लाएं', 'લાવું', 'લાવી', 'લાવવું', 'લાવીએ'];
/** "Document", "કાગળ", "कागज़": a paper in general. */
const PAPER_TERMS = ['document', 'documents', 'paper', 'papers', 'proof', 'kagal', 'kagaz', 'kagad', 'dastavej', 'purava', 'puravo', 'कागज', 'दस्तावेज', 'प्रमाण', 'કાગળ', 'દસ્તાવેજ', 'પુરાવો', 'પુરાવા', 'ડોક્યુમેન્ટ'];

/**
 * Words that ask for something in place of a paper: "instead", "any other option", "what else", "બીજું શું", "और कोई". With a
 * paper said to be missing ("I don't have the bill, what else?") they ask what can be brought instead of it (the engine
 * offers its alternatives whatever label the sentence got).
 */
export function asksForOther(text: string): boolean {
  const low = lower(text);
  const toks = tokenize(text);
  return saysAny(low, toks, INSTEAD_TERMS) || saysAny(low, toks, OTHER_TERMS);
}

/** Words that say "if … not" on their own: "न हो तो", "ન હોય તો", "nahi hai to". */
const IF_NOT_TERMS = [
  'न हो तो', 'ना हो तो', 'नहीं हो तो', 'नहीं है तो', 'न हुआ तो', 'नहीं हुआ तो', 'न हों तो', 'नहीं हैं तो',
  'ન હોય તો', 'ના હોય તો', 'નહીં હોય તો', 'નહિ હોય તો', 'નથી તો',
  'na ho to', 'nahi ho to', 'nahi hai to', 'nahin hai to', 'nai hai to', 'na hoy to', 'nathi to', 'nahi hoy to',
];
/** "If": with a "not", a question about lacking a paper. */
const IF_TERMS = ['what if', 'if i', 'if we', 'if there', 'if no', 'in case', 'suppose', 'agar', 'yadi', 'अगर', 'यदि'];
/** "Lost", "missing": "what if I lost it?" asks what to do about a lost paper (its own answer), not what can be brought instead. */
const LOST_TOKENS = new Set(['lost', 'missing', 'ખોવાઈ', 'ખોવાય', 'खो', 'खोया', 'खोई']);

/**
 * "What if I don't have the Aadhaar?", "अगर आधार नहीं है तो?", "આધાર ન હોય તો?": a question about lacking a paper, never a
 * statement that it is missing. Words that say "if … not" on their own ("न हो तो", "ન હોય તો"), or "if" with a "not".
 */
export function asksIfLacking(text: string): boolean {
  const low = lower(text).replace(/[?.!,।]+/g, ' ').replace(/\s+/g, ' ').trim();
  const toks = tokenize(low);
  if (saysAny(low, toks, IF_NOT_TERMS)) return true;
  return saysAny(low, toks, IF_TERMS) && saysNot(toks.filter((tk) => !LOST_TOKENS.has(tk)).join(' '));
}

/** The form's paper a "what if I don't have it?" question is about, by its words; null when it is not one. */
export function lackingAsked(text: string, skill: Skill | null | undefined): string | null {
  if (!skill || !asksIfLacking(text)) return null;
  return Object.keys(docsFromText(skill, text))[0] ?? null;
}

/** "All", "બધા", "सब": every paper ("yes, I have all the papers"). */
const ALL_TERMS = ['all', 'everything', 'all of them', 'sab', 'sabhi', 'saare', 'sare', 'badha', 'badhu', 'badhaj', 'सब', 'सभी', 'सारे', 'બધા', 'બધું', 'બધાં', 'બધાય'];
/** "Both", "બંને", "दोनों": a kind of paper for two papers at once ("the passport, for both"). */
const BOTH_TERMS = ['both', 'dono', 'donon', 'banne', 'bane', 'banney', 'दोनों', 'दोनो', 'બંને', 'બન્ને', 'બેઉ'];

/** "Yes, I have all the papers": the word for every paper. */
export function saysAll(text: string): boolean {
  // "All right", "બધું બરાબર", "सब ठीक": fine, not every paper.
  const low = lower(text).replace(/\ball (right|ok|okay|fine|good)\b|alright|બધું બરાબર|सब ठीक|badhu barabar|sab th[ie]+k/g, ' ');
  return saysAny(low, tokenize(low), ALL_TERMS);
}

/** Words that say the person has something: "I have", "got", "છે", "है", "mere paas", "મારી પાસે". */
const HAVE_TOKENS = new Set(['have', 'got', 'having', 'ive', "i've", 'છે', 'ચે', 'chhe', 'che', 'है', 'हैं', 'hai', 'hain', 'પાસે', 'पास', 'paas', 'pase']);

/** "I have all of them", "બધા છે", "सब है": "all" said as had, not "all of them" as an answer to "which are missing?". */
export function saysHave(text: string): boolean {
  return tokenize(text).some((tk) => HAVE_TOKENS.has(tk));
}

/** Words that say something is had, not only that it is (है, છે): "I have", "got", "मेरे पास", "મારી પાસે". */
const POSSESS_TOKENS = new Set(['have', 'got', 'having', 'ive', "i've", 'has', 'પાસે', 'पास', 'paas', 'pase']);
/** Numbers that count the papers: "all three are there", "ત્રણેય છે", "तीनों हैं". */
const PAPER_COUNT_TOKENS = new Set([
  'two', 'three', 'four', 'five', 'both', 'teen', 'teeno', 'teenon', 'tino', 'char', 'charo', 'dono', 'donon', 'tran', 'trane', 'traney', 'bane', 'banne',
  'दो', 'तीन', 'चार', 'पांच', 'दोनों', 'दोनो', 'तीनों', 'चारों', 'બે', 'ત્રણ', 'ચાર', 'પાંચ', 'બંને', 'બન્ને', 'ત્રણેય', 'ત્રણે', 'ચારેય',
]);
/**
 * Words that may stand in "yes, I have them all" besides the yes, have, all and paper words: "with me", "ready", "here",
 * "मेरे पास", "મારી પાસે", "ही", "જ".
 */
const PAPERS_YES_FILLER_TOKENS = new Set([
  'i', 'we', 'my', 'me', 'with', 'of', 'them', 'they', 'these', 'those', 'it', 'all', 'here', 'there', 'ready', 'already', 'are', 'am', 'the', 'and', 'also',
  'everything', 'everyone', 'every', 'one', 'brought', 'along', 'right', 'now', 'today', 'sir', 'madam', 'ji', 'yes', 'got',
  'mere', 'mera', 'meri', 'hamare', 'humare', 'paas', 'pass', 'pas', 'mari', 'mara', 'maari', 'pase', 'paase', 'j', 'ja', 'bhi', 'hi', 'to', 'toh', 'ke', 'ka', 'ki',
  'saath', 'sathe', 'taiyar', 'tayyar', 'taiyaar', 'haajar', 'hajar', 'laya', 'laye', 'lai', 'lavyo', 'lavya', 'lavi', 'sare', 'saare', 'sabhi', 'badhaj', 'badhay',
  'मेरे', 'मेरा', 'मेरी', 'हमारे', 'हम', 'मैं', 'पास', 'ही', 'भी', 'तो', 'के', 'का', 'की', 'साथ', 'तैयार', 'हाजिर', 'लाया', 'लाई', 'लाए', 'लाये', 'सारे', 'सारी',
  'મારી', 'મારા', 'મારે', 'અમારી', 'અમારા', 'હું', 'પાસે', 'જ', 'પણ', 'તો', 'સાથે', 'તૈયાર', 'હાજર', 'લાવ્યો', 'લાવ્યા', 'લાવી', 'બધાય', 'બધાંય', 'બધુંય',
]);

/**
 * "Yes, I have them all", "हाँ, सब हैं", "હા, બધા જ છે", "मेरे पास सारे कागज़ात हैं": only yes, have, all, count and paper words,
 * with nothing else in it. "मुझे आम पसंद है", "આજ મૌસમ કૈસા હૈ?" or "I have the wedding photo" hold a "है", "છે" or "have" too,
 * but say something else.
 */
export function papersYesOnly(text: string): boolean {
  const toks = tokenize(text);
  const paperTok = (tk: string) => PAPER_TERMS.some((w) => !w.includes(' ') && (tk === w || (tk.startsWith(w) && w.length >= 4)));
  const allTok = (tk: string) => ALL_TERMS.some((w) => !w.includes(' ') && tk === w);
  return toks.length > 0 && toks.every((tk) => YES_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk) || DOC_YES_TOKENS.has(tk) || HAVE_TOKENS.has(tk) || YES_NO_FILLER_TOKENS.has(tk) ||
    PAPERS_YES_FILLER_TOKENS.has(tk) || PAPER_COUNT_TOKENS.has(tk) || /^\d+$/.test(tk) || allTok(tk) || paperTok(tk));
}

/** "Some", "a few", "most", "none": how many papers, not which. */
const SOME_TOKENS = new Set(['some', 'few', 'most', 'none', 'any', 'half', 'kuch', 'thoda', 'thode', 'amuk', 'kai', 'कुछ', 'थोड़े', 'थोड़ा', 'કેટલાક', 'થોડા', 'અમુક']);

/** "I have them, let's go": the papers asked about, by a word that can mean only them. */
const THEM_TOKENS = new Set(['them', 'these', 'those']);

/** "I have a question", "I have a doubt": had, but not a paper. */
const NOT_PAPER_TOKENS = new Set(['question', 'questions', 'doubt', 'doubts', 'query', 'problem', 'issue', 'confusion', 'sawal', 'saval', 'prashn', 'samasya', 'sawaal',
  'सवाल', 'प्रश्न', 'समस्या', 'दिक्कत', 'સવાલ', 'પ્રશ્ન', 'સમસ્યા', 'તકલીફ']);

/**
 * At the papers step, "I have the wedding photo", "मेरे पास शादी की फोटो है", "મારી પાસે લગ્નનો ફોટો છે": something is had that
 * is not one of the form's papers, nor a kind of paper, nor all of them. Not a yes to every paper: the engine says it is not
 * on the list and asks again (and a model's yes is not taken). Never with a "not", a question, or "I have to …".
 */
export function saysOtherPaper(text: string, skill: Skill | null | undefined): boolean {
  if (!skill) return false;
  const toks = tokenize(text);
  const possess = toks.some((tk, i) => POSSESS_TOKENS.has(tk) && toks[i + 1] !== 'to');
  if (!possess || saysNot(text) || papersYesOnly(text) || saysHaveAll(text, skill.documents.length) || asksQuestion(text)) return false;
  if (toks.some((tk) => NOT_PAPER_TOKENS.has(tk) || THEM_TOKENS.has(tk))) return false;
  // "I have only two of them", "some of them", "2": how many, not what.
  if (toks.some((tk) => PAPER_COUNT_TOKENS.has(tk) || COUNT_TOKENS[tk] !== undefined || ONLY_TOKENS.has(tk) || SOME_TOKENS.has(tk) || /^\d+$/.test(tk))) return false;
  return !Object.keys(docsFromText(skill, text)).length && !kindsHeard(text, allKinds()).length;
}

/**
 * At the papers step, words that cannot be "yes, I have them all", whatever label they got: something not on the list said
 * to be had (saysOtherPaper), a question with no yes in it ("અહીં પાર્કિંગ છે?"), or "I have a question".
 */
export function notAllPapers(text: string, skill: Skill | null | undefined): boolean {
  if (saysOtherPaper(text, skill)) return true;
  if (hearsYesNo(text) || papersYesOnly(text) || saysAll(text)) return false;
  return asksQuestion(text) || tokenize(text).some((tk) => NOT_PAPER_TOKENS.has(tk));
}

/** "Found it", "मिल गया", "મળી ગયું": a paper said to be missing turned up. */
const FOUND_PHRASES = ['found', 'mil gaya', 'mil gayi', 'mil gai', 'mali gayu', 'mali gyu', 'मिल गया', 'मिल गई', 'मिल गयी', 'મળી ગયું', 'મળી ગયો', 'મળી ગઈ', 'મળ્યું'];

/** "I have it", "found it", "मेरे पास है", "મળી ગયું": the paper is there after all. Never with a "not". */
export function saysHaveIt(text: string): boolean {
  return (saysHave(text) || has(lower(text), FOUND_PHRASES)) && !saysNot(text);
}

/** "Except", "but", "સિવાય", "बाकी", "अलावा": the sentence leaves some paper out. */
const SAVE_FOR_PATTERN = /\b(?:except|but|besides|apart from|other than|siway|sivay|siva|sivaay|chhodke|chodke|chhod ke|baki|baaki)\b|સિવાય|બાકી|છોડીને|सिवाय|सिवा|अलावा|छोड़कर|छोड़ के|बाकी/iu;

/**
 * "Yes, I have all of them", "I have all the papers", "હા, બધા છે", "सब हैं": every paper is there. Never with a "not"
 * ("I don't have any of them"), an "only" with a count ("only two of them") or a paper left out ("all except Aadhaar").
 */
export function saysHaveAll(text: string, papers = Infinity): boolean {
  return saysAll(text) && saysHave(text) && !saysNot(text) && !onlySome(text, papers) && !SAVE_FOR_PATTERN.test(text.normalize('NFC'));
}

/** "That's all", "all done", "bas", "બસ આટલું", "बस इतना": done naming papers, never "all of them". */
const DONE_SENTENCES = new Set([
  "that's all", 'that is all', 'thats all', 'all done', "that's it", 'thats it', 'that is it',
  'bas', 'bas itna', 'bas itna hi', 'itna hi', 'bas yahi', 'bas aatlu', 'bas atlu', 'bas aatlu j', 'aatlu j',
  'बस', 'बस इतना', 'बस इतना ही', 'इतना ही', 'बस यही', 'બસ', 'બસ આટલું', 'બસ આટલું જ', 'આટલું જ', 'બસ આટલા', 'આટલા જ',
]);
const DONE_LEAD_PATTERN = /^(?:(?:yes|yeah|ok|okay|haan|han|ha|hmm|ji|हाँ|हां|जी|હા|હાં|જી)[\s,]+)+/u;
const DONE_IN_PATTERN = /(?:^|[\s,.!])(?:that'?s all|that is all|all done)(?=$|[\s,.!?])(?!\s+(?:of|the|my|three|two|papers?)\b)/u;
const DONE_NOT_PATTERN = /(?:^|\s)(?:not|no|nahi|nahin|nathi|isn'?t|aren'?t)(?=$|[\s,.!?])|नहीं|નથી/u;
/** A thank-you after the closer ("that's all, thanks", "बस, धन्यवाद", "બસ આટલું જ, આભાર"): still a closer. */
const DONE_TAIL_PATTERN = /(?:[\s,]+(?:thanks|thank you|thankyou|thanks a lot|dhanyavad|dhanyavaad|shukriya|aabhar|abhar|धन्यवाद|शुक्रिया|આભાર))+$/u;

/** The whole answer is a closer ("that's all", "yes, bas", "બસ આટલું જ"), perhaps after a yes or before a thank-you: the person is done. */
export function saysDone(text: string): boolean {
  const low = lower(text).replace(/[’‘`]/g, "'").replace(/[.!?।,]+$/u, '').replace(/\s+/g, ' ').trim();
  if (DONE_SENTENCES.has(low.replace(DONE_LEAD_PATTERN, '').replace(DONE_TAIL_PATTERN, '').replace(/[.!?।,]+$/u, '').trim())) return true;
  // Longer English ways of saying it ("thank you, that is all", "that's all, thank you so much"), never with a "not".
  return DONE_IN_PATTERN.test(low) && !DONE_NOT_PATTERN.test(low);
}

/** "For both", "બંને માટે", "दोनों के लिए": a kind of paper meant for every paper that takes it. */
export function saysBoth(text: string): boolean {
  const low = lower(text);
  return saysAny(low, tokenize(text), BOTH_TERMS);
}

/** "Instead", "in place of", "બદલે", "की जगह": something brought in place of a paper (not "any other option?"). */
export function saysInstead(text: string): boolean {
  const low = lower(text);
  return saysAny(low, tokenize(text), INSTEAD_TERMS);
}

/** The sentence with the given words taken out, so a kind's own words ("ration card") do not also name a form's paper. */
const without = (text: string, words: string[]): string => words.reduce((t, w) => t.split(w).join(' '), lower(text));

/**
 * "I have a voter ID instead of the light bill": the form's papers named in the part of the sentence that says "instead",
 * with the kind's own words taken out. Those are the papers it replaces, never papers the person has. Empty with no "instead".
 */
export function insteadOf(skill: Skill, text: string, kindId: string): string[] {
  if (!saysInstead(text)) return [];
  const rest = without(text, paperKind(kindId)?.aliases.map((a) => a.toLowerCase()) ?? []);
  const clause = rest.split(CLAUSE_SPLIT_PATTERN).find((c) => saysAny(c, tokenize(c), INSTEAD_TERMS)) ?? rest;
  return Array.from(new Set(papersHeard(skill, clause).filter((p) => p.specific).map((p) => p.doc.id)));
}

/**
 * Something brought instead of one of the form's papers, said offline (the model sends the same as "alt"):
 * - a question about it: "is there any other option?", "biju kai chale?", "बदले में क्या ला सकते हैं", "રેશન કાર્ડ ચાલશે?";
 * - a kind of paper said as had in place of one ("I have a ration card instead", "yes, the ration card"), at the papers step,
 *   or anywhere with "instead". A kind that is also one of the form's own papers ("Aadhaar card") counts only with "instead".
 * Null for anything else. "Can someone else come for me?" stays the prepared answer about that.
 */
function altSaid(skill: Skill, raw: string, ctx: IntentCtx): Interp | null {
  const low = lower(raw);
  const toks = tokenize(raw);
  const instead = saysAny(low, toks, INSTEAD_TERMS);
  // "Will a bank passbook do?", "would the ration card work?": the words around the kind's name.
  const willDo = saysAny(low, toks, WILL_DO_TERMS) || /\b(will|would|does|can)\b.*\b(do|work|suffice)\b/.test(low);
  const other = saysAny(low, toks, OTHER_TERMS);
  const paperWord = saysAny(low, toks, PAPER_TERMS);
  const heard = kindsHeard(raw, allKinds()).sort((a, b) => a.at - b.at);
  const formKinds = formAlts(skill);
  const isOwn = (id: string) => skill.documents.some((d) => (d.picture ?? d.id) === id);
  // The first kind named that the form lists in place of a paper, else one that is not one of its own papers.
  const kind = heard.find((h) => formKinds.includes(h.kind.id)) ?? heard.find((h) => !isOwn(h.kind.id));
  const kindWords = kind ? kind.kind.aliases.map((a) => a.toLowerCase()) : [];
  const papers = papersHeard(skill, kind ? without(raw, kindWords) : raw).filter((p) => p.specific);
  const doc = papers.sort((a, b) => b.at - a.at)[0]?.doc.id;
  const asks = asksQuestion(raw) || asksInWords(raw) || willDo;
  // "Can someone else come for me?": the prepared answer, unless a paper is what is asked about.
  const aboutPerson = faqTopic(raw) === 'proxy' && !paperWord && !kind && !doc && !willDo;
  if (asks && !aboutPerson && (kind ? instead || willDo || other : instead || (other && (willDo || paperWord || saysAny(low, toks, BRING_TERMS))))) {
    return { text: raw, intent: 'question', faq: 'unknown', alt: kind?.kind.id ?? 'any', ...(doc ? { doc } : {}) };
  }
  // A kind the form lists in place of one of its papers, or any known kind said with "instead" ("I have a voter ID instead
  // of the light bill"): the engine says whether that paper takes it. Never the paper it replaces as one they have.
  if (!kind || asks || (!formKinds.includes(kind.kind.id) && !instead)) return null;
  // Said as had: not in a clause that says "not".
  const clause = low.split(CLAUSE_SPLIT_PATTERN).find((c) => kind.kind.aliases.some((a) => c.includes(a.toLowerCase())));
  if (clause && tokenize(clause).some((tk) => NEGATION_TOKENS.has(tk) || TURNER_TOKENS.has(tk))) return null;
  if (!instead && (ctx.step !== 'DOCS' || isOwn(kind.kind.id))) return null;
  // During the details, "instead" also needs "I have" or "I'll bring": a purpose ("for a ration card instead") is a value.
  if (ctx.step === 'FIELDS' && !toks.some((tk) => DOC_YES_TOKENS.has(tk)) && !saysAny(low, toks, BRING_TERMS)) return null;
  const docs = docsFromText(skill, without(raw, kindWords));
  const replaced = insteadOf(skill, raw, kind.kind.id);
  for (const id of replaced) docs[id] = false;
  return { text: raw, intent: 'doc', alt: kind.kind.id, ...(replaced.length ? { doc: replaced[0] } : {}), ...(Object.keys(docs).length ? { docs } : {}) };
}

/** Question tags that end a spoken question with no "?": "ચાલશે કે નહીં", "चलेगा या नहीं", "or not". */
const QUESTION_TAG_PHRASES = ['કે નહીં', 'કે નહિ', 'કે ના', 'या नहीं', 'कि नहीं', 'or not', 'ke nahi', 'ki nahi', 'ya nahi'];

/** A question, by its words or its tag. */
function asksQuestion(text: string): boolean {
  const low = lower(text);
  return looksLikeQuestion(text) || QUESTION_TAG_PHRASES.some((q) => low.includes(q));
}

const COUNT_TOKENS: Record<string, number> = { one: 1, two: 2, three: 3, ek: 1, do: 2, teen: 3, be: 2, 'એક': 1, 'બે': 2, 'ત્રણ': 3, 'एक': 1, 'दो': 2, 'तीन': 3 };
const ONLY_TOKENS = new Set(['only', 'just', 'hi', 'j', 'bas', 'sirf', 'fakt', 'જ', 'ફક્ત', 'માત્ર', 'ही', 'बस', 'सिर्फ', 'सिर्फ़', 'केवल']);

/**
 * "બે જ છે", "दो ही हैं", "only two": a short count of papers with "only", fewer than the form lists. It means some are
 * missing, never "I have them all".
 */
export function onlySome(text: string, papers = Infinity): boolean {
  const toks = tokenize(text);
  if (toks.length > 7 || !toks.some((tk) => ONLY_TOKENS.has(tk))) return false;
  const n = toks.map((tk) => (/^[1-9]$/.test(tk) ? Number(tk) : COUNT_TOKENS[tk])).find((x) => x !== undefined);
  return n !== undefined && n < papers;
}

/** True when the sentence holds a "not" of any kind: नहीं, નથી, "don't", "missing", "lost", "without". */
export function saysNot(text: string): boolean {
  const low = lower(text);
  return tokenize(text).some((tk) => NEGATION_TOKENS.has(tk) || TURNER_TOKENS.has(tk)) || has(low, IS_NOT_PHRASES);
}

/* ---- handoffs: the desk helper, "I said it wrong", languages we do not speak ---- */

/** Words for a person (helper, employee): asking for one is always a request for the desk helper. */
const HELPER_TERMS = {
  latin: ['helper', 'employee', 'clerk', 'human', 'karmachari', 'sahayak'],
  indic: ['સહાયક', 'કર્મચારી', 'હેલ્પર', 'सहायक', 'कर्मचारी', 'हेल्पर'],
};
/** Plain "help": a request for the desk helper unless the sentence is a question about the form ("help, what is this?"). */
const HELP_TERMS = {
  latin: ['help', 'madad', 'madat', 'assist', 'assistance'],
  indic: ['મદદ', 'સહાય', 'मदद', 'सहायता'],
};
const HELP_PHRASES = ['talk to someone', 'call someone', 'real person', 'koi aao', 'koi bulao'];
/** "Call" words: with a helper word they make an explicit request, even where an answer is expected. */
const CALL_TERMS = { latin: ['call', 'bulao', 'bulaiye', 'bulana', 'bolavo', 'bolavi', 'bolao'], indic: ['બોલાવ', 'बुला'] };
/** Help words as whole words, and words that carry no answer ("please", "I need", "karo", "chahiye"). */
const HELP_TOKENS = new Set(['help', 'madad', 'madat', 'assist', 'assistance', 'helper', 'મદદ', 'સહાય', 'હેલ્પર', 'मदद', 'सहायता', 'हेल्पर']);
const HELP_FILLER_TOKENS = new Set([
  'please', 'pls', 'plz', 'i', 'need', 'want', 'me', 'some', 'now', 'sir', 'madam', 'ji', 'mujhe', 'muje', 'mane', 'karo', 'kariye', 'kijiye',
  'chahiye', 'chaiye', 'joie', 'joiye', 'koi', 'karjo', 'jarur', 'zarurat', 'મને', 'કરો', 'કરજો', 'જોઈએ', 'છે', 'કોઈ', 'જરૂર', 'પ્લીઝ',
  'मुझे', 'करो', 'कीजिए', 'करें', 'चाहिए', 'कोई', 'है', 'जी', 'ज़रूरत', 'जरूरत', 'प्लीज',
]);

/** "I said it wrong" at a rule question: go back to that question. A bare "wrong" stays a "no". */
const SAID_WRONG_PHRASES = [
  'said it wrong', 'said wrong', 'wrong answer', 'mistake', 'galat bola', 'galat bol', 'galat kaha', 'galti', 'khotu bolyo', 'khotu kahyu',
  'ખોટું બોલ', 'ખોટુ બોલ', 'ખોટું કહ', 'ખોટુ કહ', 'ભૂલ', 'गलत बोल', 'गलत कहा', 'गलती', 'भूल से',
];

/** "Change my answer" at a rule question: the words on the button of a failed rule check, and the way back it names. */
const ANSWER_AGAIN_PHRASES = [
  'change my answer', 'change answer', 'change the answer', 'answer again', 'jawab badal', 'jawab badl', 'javab badal', 'javab badl',
  'जवाब बदल', 'जवाब फिर', 'फिर से जवाब', 'दोबारा जवाब', 'જવાબ બદલ', 'જવાબ ફરી', 'ફરી જવાબ', 'ફરીથી જવાબ',
];

/**
 * "I said it wrong" or "change my answer", in any words around it ("no, I said it wrong", "હા, મારે જવાબ બદલવો છે"): take back
 * the answer to a rule question. Not a question about it ("what if I said it wrong?"), unless it also says "go back".
 */
export function takesBackAnswer(text: string): boolean {
  const low = lower(text);
  return (has(low, SAID_WRONG_PHRASES) || has(low, ANSWER_AGAIN_PHRASES)) && !(asksInWords(text) && !has(low, BACK_PHRASES));
}

/** "Wrong" on its own. While stopped at a failed rule check it means "I said it wrong"; at an ordinary question it stays a "no". */
const WRONG_TOKENS = ['galat', 'galt', 'wrong', 'khotu', 'गलत', 'ગલત', 'ખોટું', 'ખોટુ'];
export function saysWrong(text: string): boolean {
  const toks = tokenize(text);
  return toks.length > 0 && toks.length <= 3 && toks.some((tk) => WRONG_TOKENS.includes(tk));
}

/** "Start again": never a "repeat", though both say "again" (फिर से, ફરી). */
const RESTART_PHRASES = [
  'start again', 'start over', 'restart', 'new applicant', 'from the beginning', 'fir se shuru', 'phir se shuru', 'firse shuru', 'shuru se', 'fari sharu',
  'फिर से शुरू', 'फिरसे शुरू', 'शुरू से', 'नए सिरे', 'ફરી શરૂ', 'ફરીથી શરૂ', 'શરૂઆતથી', 'નવેસરથી',
];

function wordHit(low: string, toks: string[], w: { latin: string[]; indic: string[] }): boolean {
  return w.latin.some((x) => toks.includes(x)) || w.indic.some((x) => low.includes(x));
}

/**
 * True when the sentence asks for the desk helper, in any of the three languages or Hinglish.
 * - 'answer' (a field value or a read-back is expected): only an explicit request counts: "call the helper", "talk to
 *   someone", or nothing but help words ("help please", "મને મદદ જોઈએ છે"). "scholarship help" or "Sahayak Patel" stay answers.
 * - 'start' (no form chosen yet): a helper word or an explicit request. A bare "help" there asks for the options instead.
 * - 'other': also a plain "help", unless it is a question about the form or names a paper.
 */
export function wantsHelper(low: string, toks: string[], where: 'answer' | 'start' | 'other', aboutPaper = false): boolean {
  const named = wordHit(low, toks, HELPER_TERMS);
  if (HELP_PHRASES.some((p) => low.includes(p)) || (named && wordHit(low, toks, CALL_TERMS))) return true;
  if (where === 'answer') return toks.length <= 5 && toks.some((tk) => HELP_TOKENS.has(tk)) && toks.every((tk) => HELP_TOKENS.has(tk) || HELP_FILLER_TOKENS.has(tk));
  return named || (where === 'other' && wordHit(low, toks, HELP_TERMS) && !aboutPaper && askKind(low, toks) === null);
}

const SUPPORTED_SCRIPT = /[\p{Script=Gujarati}\p{Script=Devanagari}\p{Script=Latin}]/u;

/**
 * True when most letters are in a script other than Gujarati, Devanagari or Latin (Tamil, Telugu, Bengali, Urdu...).
 * Mitra then says which languages it speaks instead of guessing. Digits and punctuation do not count.
 */
export function otherScript(text: string): boolean {
  let ours = 0;
  let other = 0;
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    if (SUPPORTED_SCRIPT.test(ch)) ours++;
    else other++;
  }
  return other > ours;
}

/** Prepared answers whose words no name or purpose would hold, so that with a "?" they ask even at a value question. */
const FIELD_SAFE_TOPICS = new Set(['privacy', 'official', 'capability', 'fees', 'time', 'hours', 'status', 'online', 'proxy', 'how', 'eligibility']);

/** Requests that may be put as questions: "can you repeat?", "can I change the name?", "could you go back?". */
function commandWords(low: string, toks: string[]): boolean {
  return [CHANGE_PHRASES, BACK_PHRASES, PRINT_PHRASES, SPELL_PHRASES, SKIP_PHRASES, REPEAT_PHRASES, SLOW_PHRASES].some((w) => has(low, w)) || toks.some((tk) => CHANGE_TOKENS.includes(tk));
}

const PAPER_COUNT_PATTERN = /(\d|\bone\b|\btwo\b|\bthree\b|એક|બે|ત્રણ|एक|दो|तीन)/u;
const PARTIAL_PATTERN = /(out of|માંથી|में से|mathi|\bonly\b|ફક્ત|માત્ર|सिर्फ|सिर्फ़|केवल)/u;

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
  // or a value (lib/engine.ts answers it and changes nothing).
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
 * said with one ("sab hai, awaaz aa rahi hai?") is kept. Names and free texts: questionInValue in lib/engine.ts.
 */
function hearingTakenAsAnswer(i: Interp, raw: string): boolean {
  if (!PLAIN_ANSWERS.has(i.intent) || !aboutHearing(raw)) return false;
  if (!i.extra || aboutHearing(i.text)) return true;
  return (i.intent === 'yes' || i.intent === 'no') && tokenize(i.text).every((tk) => YES_TOKENS.has(tk) || NO_TOKENS.has(tk) || BARE_YES_NO_TOKENS.has(tk));
}
const BARE_YES_NO_TOKENS = new Set(['ji', 'jee', 'haanji', 'hanji', 'han', 'hmm', 'nai', 'nahi', 'nahin', 'हाँजी', 'હાજી']);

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

/**
 * "No wait", "wait no", "nahi ruko", "no, wait" where a value is read back or at the review: the no ("which part is
 * wrong?", "what should change?"), which only asks, with no pause. Elsewhere a no may fail a rule or mark a paper missing:
 * there it is the wait.
 */
const noWaitIsNo = (ctx: IntentCtx): boolean => ctx.step === 'REVIEW' || (ctx.step === 'FIELDS' && !ctx.inField && ctx.expectYesNo);

/* ---- an answer and a question in one sentence ---- */

const ASKING = new Set(['question', 'why', 'what', 'where']);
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
 * The question part as the engine takes it (design C6): a prepared answer's id, or for one paper or field the text that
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

/** Words that may sit around a plain yes or no without adding anything: "yes sir", "haan ji", "હા બરાબર છે", "no, that's wrong". */
const YES_NO_FILLER_TOKENS = new Set([
  'ji', 'sir', 'madam', 'please', 'it', 'is', "it's", 'its', 'that', "that's", 'thats', 'this', 'very', 'good', 'true', 'not', "isn't", 'isnt',
  'hai', 'he', 'che', 'chhe', 'ekdum', 'sab',
  // "yes, thank you", "ના, આભાર": courtesy with the answer (lib/checkin.ts)
  'thank', 'thanks', 'you', 'dhanyavad', 'dhanyavaad', 'dhanyawad', 'shukriya', 'aabhar', 'abhar', 'धन्यवाद', 'शुक्रिया', 'आभार', 'આભાર', 'ધન્યવાદ',
  'જી', 'છે', 'એકદમ', 'બરાબર', 'સાહેબ', 'મેડમ',
  'जी', 'है', 'हैं', 'एकदम', 'सर', 'मैडम', 'साहब',
]);

/**
 * True when the sentence is only a yes or a no (with polite filler), and carries nothing else: no new value, no question,
 * no paper. These are the turns the app answers with no model call (the fast path). "no, it is Aarav" is not plain.
 * At the papers step, "all", "have" and "chhe" count as yes words too.
 */
export function plainYesNo(text: string, docs = false): boolean {
  const toks = tokenize(text);
  if (!toks.length || toks.length > 5) return false;
  let polar = false;
  for (const tk of toks) {
    if (YES_TOKENS.has(tk) || NO_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk) || TURNED_BY_NO_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || WRONG_TOKENS.includes(tk) || (docs && DOC_YES_TOKENS.has(tk))) polar = true;
    else if (!YES_NO_FILLER_TOKENS.has(tk)) return false;
  }
  return polar;
}

/** Nouns that only name the value being read back: "no, wrong number", "गलत नाम है", "ખોટી તારીખ છે". */
const VALUE_NOUN_TOKENS = new Set(['number', 'name', 'date', 'value', 'answer', 'amount', 'one', 'spelling', 'naam', 'numbar', 'tarikh', 'નંબર', 'નામ', 'તારીખ', 'રકમ', 'नंबर', 'नाम', 'तारीख', 'रकम']);
/** More ways to say "that's wrong" around a no: "you got it wrong", "the whole thing is incorrect". */
const NO_CHATTER_TOKENS = new Set(['the', 'a', 'was', 'you', 'got', 'heard', 'have', 'written', 'wrote', 'said', 'all', 'totally', 'completely', 'hua', 'gaya', 'thayu', 'થયું', 'हुआ', 'गया', 'લખ્યું', 'लिखा']);

/**
 * True when a reply to a read-back says only that it is wrong: "No, that's wrong", "ના, ખોટું છે", "गलत है", "सही नहीं है",
 * "no, wrong number". Nothing in it can be a new value, so Mitra asks for the value again (audit Tier 1 #5).
 */
export function saysOnlyNo(text: string): boolean {
  const toks = tokenize(text);
  if (!toks.length || toks.length > 7) return false;
  let no = false;
  for (const tk of toks) {
    if (NO_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || TURNER_TOKENS.has(tk) || WRONG_TOKENS.includes(tk) || VALUE_WRONG_TOKENS.has(tk)) no = true;
    else if (!(YES_NO_FILLER_TOKENS.has(tk) || VALUE_NOUN_TOKENS.has(tk) || TURNED_BY_NO_TOKENS.has(tk) || NO_CHATTER_TOKENS.has(tk))) return false;
  }
  return no;
}

/** "Leave it", "never mind", "no change", "રહેવા દો", "जैसा था वैसा रखो": a change asked for is called off, with nothing changed. */
const CANCEL_TERMS = [
  'leave it', 'leave that', 'let it be', 'never mind', 'nevermind', 'cancel', 'no change', "don't change", 'dont change', 'do not change', 'as it was',
  'as before', 'keep the old', 'keep it as it is', 'keep it as it was', 'keep it same', 'keep the same', 'nothing to change', 'nothing',
  'rehne do', 'rahne do', 'rehene do', 'jaisa tha', 'pehle jaisa', 'pahle jaisa', 'mat badlo', 'mat badliye', 'nahi badalna', 'nahin badalna', 'kuch nahi',
  'rehva do', 'rahva do', 'reva do', 'jem hatu', 'pehla jevu', 'pahela jevu', 'nathi badalvu', 'kai nahi', 'kain nahi', 'kashu nahi',
  'રહેવા દો', 'રેવા દો', 'જેમ હતું', 'જેમ હતુ', 'પહેલાં જેવું', 'પહેલા જેવું', 'નથી બદલવું', 'ન બદલો', 'બદલવું નથી', 'બદલવાનું નથી', 'કંઈ નહીં', 'કશું નહીં', 'કંઈ નથી', 'રદ',
  'रहने दो', 'रहने दीजिए', 'रहने दें', 'जैसा था', 'पहले जैसा', 'मत बदलो', 'मत बदलिए', 'नहीं बदलना', 'बदलना नहीं', 'कुछ नहीं', 'रद्द',
];
/** "Keep it", "it's fine", "same", "ચાલશે", "ठीक है": in answer to the question of a detail being changed, it stays as it was. */
const KEEP_TOKENS = new Set(['keep', 'same', 'fine', 'ok', 'okay', 'theek', 'thik', 'sahi', 'barabar', 'barobar', 'chalega', 'chalse', 'wahi', 'vahi', 'ચાલશે', 'બરાબર', 'બરોબર', 'ઠીક', 'એજ', 'सही', 'ठीक', 'चलेगा', 'वही']);
const KEEP_FILLER_TOKENS = new Set(['it', 'that', 'one', 'old', 'the', 'as', 'is', 'was', 'just', 'please', 'only', 'એ', 'જ', 'છે', 'हो', 'है', 'ही', 'रखो', 'રાખો', 'rakho', 'rakh']);

/** A Gujarati or Hindi phrase found at the start of a word, so "રદ" (cancel) is heard in "રદ કરો" but not inside "સરદાર". */
const startsAWord = (low: string, p: string): boolean => {
  for (let i = low.indexOf(p); i >= 0; i = low.indexOf(p, i + 1)) if (i === 0 || !/[\p{L}\p{M}]/u.test(low[i - 1])) return true;
  return false;
};

/**
 * True when the person calls off a change: "leave it", "never mind", "no change", "રહેવા દો", "रहने दो". At the question of the
 * detail being changed (`atQuestion`), also "keep it", "it's fine", "same", or a plain yes: none of these is a new value.
 */
export function keepsAsIs(text: string, atQuestion = false): boolean {
  const low = lower(text).replace(/[’‘]/g, "'");
  const toks = tokenize(low);
  if (!toks.length) return false;
  if (toks.length <= 6 && CANCEL_TERMS.some((p) => (/^[a-z' ]+$/.test(p) ? new RegExp(`(?:^|[^a-z'])${p}(?:$|[^a-z'])`).test(low) : startsAWord(low, p)))) return true;
  if (!atQuestion || toks.length > 5) return false;
  if (toks.some((tk) => KEEP_TOKENS.has(tk)) && toks.every((tk) => KEEP_TOKENS.has(tk) || KEEP_FILLER_TOKENS.has(tk) || YES_NO_FILLER_TOKENS.has(tk) || YES_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk))) return true;
  return plainYesNo(text) && !toks.some((tk) => NO_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || TURNER_TOKENS.has(tk) || WRONG_TOKENS.includes(tk));
}

/** The words of a change request that are never part of the new value: "change", "the", "to", "बदलो", "કરો", "is wrong". */
const EDIT_TOKENS = new Set([
  'change', 'changes', 'changed', 'edit', 'fix', 'correct', 'update', 'modify', 'make', 'replace', 'set', 'put', 'write', 'to', 'into', 'it', 'as', 'should', 'be',
  'is', 'the', 'a', 'an', 'please', 'wrong', 'incorrect', 'not', 'no', 'can', 'could', 'i', 'want', 'would', 'like', 'need', 'my', 'you', 'do', 'with',
  'instead', 'of', 'mistake', 'from', 'actually', 'now', 'new', 'that', 'this', 'one', 'part', 'spelling',
  'badlo', 'badalna', 'badalni', 'sudharo', 'karo', 'kar', 'kardo', 'dijiye', 'kijiye', 'hai', 'galat', 'galt', 'khotu', 'che', 'chhe', 'nathi', 'nahi',
  'ko', 'me', 'mein', 'mane', 'mare', 'mujhe', 'likho', 'lakho',
  'બદલો', 'બદલ', 'બદલવું', 'બદલવી', 'બદલવો', 'બદલી', 'સુધારો', 'સુધાર', 'સુધારવું', 'કરો', 'કરી', 'દો', 'કરજો', 'છે', 'ખોટું', 'ખોટુ', 'ખોટી', 'ખોટો', 'નથી',
  'ના', 'નહીં', 'મારે', 'મારું', 'ને', 'માં', 'સાચું', 'હોવું', 'જોઈએ', 'કરવું', 'કરવી', 'કરવો', 'લખો', 'નવું', 'નવી', 'નવો',
  'बदलो', 'बदल', 'बदलना', 'बदलनी', 'बदलें', 'बदलिए', 'सुधारो', 'सुधार', 'सुधारना', 'करो', 'कर', 'दो', 'दीजिए', 'करें', 'कीजिए', 'है', 'गलत', 'ग़लत', 'नहीं',
  'मुझे', 'मेरा', 'को', 'में', 'सही', 'होना', 'चाहिए', 'करना', 'लिखो', 'लिखिए', 'नया', 'नई',
]);

/**
 * A change request without the words that ask for the change or name the detail, leaving the new value: "change the
 * purpose to school admission" -> "school admission"; "change the buyer's name to Ramesh Shah" (with "buyer's" in `drop`) ->
 * "Ramesh Shah". Type words ("name", "date", "number") go too. Digits and slashes stay as they are.
 */
export function stripChangeWords(text: string, drop: string[] = []): string {
  const gone = new Set(drop.map((w) => lower(w)));
  const typeWords = new Set(Object.values(TYPE_TOKENS).flat());
  const words = text.split(/\s+/);
  const low = words.map((w) => lower(w).replace(/[’‘]/g, "'").replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}']+$/gu, ''));
  return words
    .filter((_w, k) => {
      const tk = low[k];
      if (!tk) return false;
      // "naam badal do": "badal" and its helper are the verb here, not a name.
      if (CHANGE_VERB_TOKENS.has(tk) && CHANGE_HELPER_TOKENS.has(low[k + 1] ?? '')) return false;
      if (CHANGE_HELPER_TOKENS.has(tk) && CHANGE_VERB_TOKENS.has(low[k - 1] ?? '')) return false;
      const bare = tk.replace(/'s$/, '');
      return !gone.has(tk) && !gone.has(bare) && !EDIT_TOKENS.has(tk) && !typeWords.has(tk) && !typeWords.has(stemWord(tk));
    })
    .join(' ')
    .replace(/[,;:]+$/, '')
    .trim();
}

/**
 * True when the sentence holds a yes or no word at all ("haan", "ના", "not", "nathi"; soft words such as "theek" do not
 * count, as at a rule question). A model's yes or no to a rule question is used only then: "my son was born in Surat"
 * is not an answer to "is the birth registered in Ahmedabad?", whatever a model makes of it.
 */
export function hearsYesNo(text: string): boolean {
  const low = lower(text);
  return tokenize(text).some((tk) => YES_TOKENS.has(tk) || TURNER_TOKENS.has(tk)) || has(low, IS_NOT_PHRASES);
}

/**
 * The sentence without its yes/no words: "no, it is Aarav" -> "it is Aarav". Used to hear a correction.
 * Numbers stay whole, with their slashes: "no, B 2019 04812" -> "B 2019 04812".
 */
export function stripPolarity(text: string): string {
  return text
    .split(/\s+/)
    .filter((w) => {
      const tk = w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, '');
      return tk && !YES_TOKENS.has(tk) && !NO_TOKENS.has(tk) && !NEGATION_TOKENS.has(tk);
    })
    .join(' ');
}
