import { asksInWords } from '../asking';
import { lower, tokenize, has } from './text';
import { asksQuestion } from './questions';

/*
 * Yes and no: the words for them in Gujarati, Hindi, English and Latin-letter Hinglish and Gujlish, a soft yes ("theek
 * hai", "ચાલશે") and when it asks instead of answering, a reply that only says "wrong", and "I don't know".
 *
 * The _TOKENS sets hold whole words, compared with the words of the sentence (tokenize in ./text.ts); IS_NOT_PHRASES are
 * found anywhere. plainYesNo is the fast path in lib/turn/route.ts: a plain yes or no needs no model call. stripPolarity
 * takes the yes or no words off a correction for the engine (lib/engine/fields.ts).
 */

/** Yes words: "હા", "हाँ", "yes", "haan", "ok". */
export const YES_TOKENS = new Set([
  'yes', 'yeah', 'yep', 'ok', 'okay', 'correct', 'right', 'sure', 'haan', 'ha', 'haa',
  'हाँ', 'हां', 'हा', 'जी', 'हाँजी', 'सही', 'ठीक', 'बिल्कुल', 'ओके',
  'હા', 'હાં', 'હાજી', 'જી', 'બરાબર', 'સાચું', 'સાચુ', 'ઠીક', 'ચાલો', 'ઓકે',
]);
/**
 * Softer ways of saying yes: "theek hai", "હો", "બરોબર", "yup". They count only in a short reply with no no-word,
 * so "theek nahi hai" stays a no and "bilkul theek nahi" is never read as yes, and never at a rule check.
 */
export const SOFT_YES_TOKENS = new Set([
  'theek', 'thik', 'thek', 'barobar', 'barabar', 'yup', 'sahi', 'bilkul', 'sachu', 'saachu', 'perfect', 'alright', 'fine', 'chalega', 'chalse',
  'चलेगा',
  'હો', 'બરોબર', 'ચાલશે',
]);
/** Words that say the papers are had: "છે", "है", "have", "all", "sab". */
export const DOC_YES_TOKENS = new Set(['hai', 'chhe', 'che', 'have', 'got', 'sab', 'badha', 'all', 'everything', 'है', 'सब', 'सभी', 'છે', 'ચે', 'બધા', 'બધું', 'બધાં']);
/** A "not" of any kind: "nahi", "નથી", "नहीं", "without", "missing", "lost", "खो". */
export const NEGATION_TOKENS = new Set(['no', 'not', 'without', 'missing', 'lost', 'dont', "don't", 'nahi', 'nahin', 'nathi', 'नहीं', 'नही', 'ना', 'खो', 'खोया', 'खोई', 'ના', 'નથી', 'નહીં', 'નહિ', 'ખોવાઈ', 'ખોવાય']);
/** No words: "ના", "नहीं", "no", "wrong", "nahi". */
export const NO_TOKENS = new Set([
  'no', 'nope', 'wrong', 'nahi', 'nahin', 'na',
  'ना', 'नहीं', 'नही', 'गलत', 'नहीं है',
  'ના', 'નહીં', 'નહિ', 'ખોટું', 'ખોટુ', 'નથી',
]);
/**
 * Yes words that a no-word turns around: "ठीक नहीं", "ઠીક નથી", "सही नहीं है", "not correct" are a no. "जी" and "જી" beside a
 * no are polite, not a yes: "नहीं जी, बिल्कुल नहीं", "जी नहीं", "ના જી" are a no.
 */
export const TURNED_BY_NO_TOKENS = new Set(['correct', 'right', 'ठीक', 'सही', 'बिल्कुल', 'जी', 'ઠીક', 'સાચું', 'સાચુ', 'બરાબર', 'જી']);
/** The words that turn them: the no-words, and "not", "isn't", "don't", "nathi", "never". */
export const TURNER_TOKENS = new Set([...Array.from(NO_TOKENS), 'not', "isn't", 'isnt', "don't", 'dont', 'nathi', 'never']);

/** "Is not" in two words, which no single word holds: "નહીં હોય", "नहीं है". */
export const IS_NOT_PHRASES = ['नहीं है', 'નહીં હોય'];

/** Sounds of a bare yes or no ("ji", "hmm", "nai", "હાજી"): no yes or no word by themselves, and nothing more beside one. */
export const BARE_YES_NO_TOKENS = new Set(['ji', 'jee', 'haanji', 'hanji', 'han', 'hmm', 'nai', 'nahi', 'nahin', 'हाँजी', 'હાજી']);

/** Words that may sit around a plain yes or no without adding anything: "yes sir", "haan ji", "હા બરાબર છે", "no, that's wrong". */
export const YES_NO_FILLER_TOKENS = new Set([
  'ji', 'sir', 'madam', 'please', 'it', 'is', "it's", 'its', 'that', "that's", 'thats', 'this', 'very', 'good', 'true', 'not', "isn't", 'isnt',
  'hai', 'he', 'che', 'chhe', 'ekdum', 'sab',
  // "yes, thank you", "ના, આભાર": courtesy with the answer (lib/checkin.ts)
  'thank', 'thanks', 'you', 'dhanyavad', 'dhanyavaad', 'dhanyawad', 'shukriya', 'aabhar', 'abhar', 'धन्यवाद', 'शुक्रिया', 'आभार', 'આભાર', 'ધન્યવાદ',
  'जी', 'है', 'हैं', 'एकदम', 'सर', 'मैडम', 'साहब',
  'જી', 'છે', 'એકદમ', 'બરાબર', 'સાહેબ', 'મેડમ',
]);

/** "Wrong" on its own. While stopped at a failed rule check it means "I said it wrong"; at an ordinary question it stays a "no". */
export const WRONG_TOKENS = ['galat', 'galt', 'wrong', 'khotu', 'गलत', 'ગલત', 'ખોટું', 'ખોટુ'];

/** Saying a value is wrong: "the date is wrong", "surname galat hai", "નંબર ખોટો છે", "नाम गलत है". */
export const VALUE_WRONG_TOKENS = new Set(['wrong', 'incorrect', 'mistake', 'galat', 'galt', 'ghalat', 'khotu', 'khoti', 'khoto', 'गलत', 'ग़लत', 'गलती', 'ગલત', 'ખોટું', 'ખોટુ', 'ખોટી', 'ખોટો', 'ભૂલ']);

/** Nouns that only name the value being read back: "no, wrong number", "गलत नाम है", "ખોટી તારીખ છે". */
const VALUE_NOUN_TOKENS = new Set(['number', 'name', 'date', 'value', 'answer', 'amount', 'one', 'spelling', 'naam', 'numbar', 'tarikh', 'नंबर', 'नाम', 'तारीख', 'रकम', 'નંબર', 'નામ', 'તારીખ', 'રકમ']);
/** More ways to say "that's wrong" around a no: "you got it wrong", "the whole thing is incorrect". */
const NO_CHATTER_TOKENS = new Set(['the', 'a', 'was', 'you', 'got', 'heard', 'have', 'written', 'wrote', 'said', 'all', 'totally', 'completely', 'hua', 'gaya', 'thayu', 'हुआ', 'गया', 'लिखा', 'થયું', 'લખ્યું']);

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

/**
 * True when a reply to a read-back says only that it is wrong: "No, that's wrong", "ના, ખોટું છે", "गलत है", "सही नहीं है",
 * "no, wrong number". Nothing in it can be a new value, so Mitra asks for the value again.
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

/** True when a short reply (three words at most) says "wrong". */
export function saysWrong(text: string): boolean {
  const toks = tokenize(text);
  return toks.length > 0 && toks.length <= 3 && toks.some((tk) => WRONG_TOKENS.includes(tk));
}

/** True when the sentence holds a "not" of any kind: नहीं, નથી, "don't", "missing", "lost", "without". */
export function saysNot(text: string): boolean {
  const low = lower(text);
  return tokenize(text).some((tk) => NEGATION_TOKENS.has(tk) || TURNER_TOKENS.has(tk)) || has(low, IS_NOT_PHRASES);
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

/** The soft yes words that say "it will do": with anything else named ("ઝેરોક્ષ ચાલશે", "photocopy chalega") they ask whether that will do. */
const WILL_DO_SOFT_TOKENS = new Set(['chalega', 'chalegi', 'chalse', 'chalshe', 'चलेगा', 'चलेगी', 'ચાલશે']);
/** Words that may stand with a "will do" and still leave it a soft yes: "ye chalega", "aa chalse", "sab chalega", "હા, ચાલશે". */
const WILL_DO_BARE_TOKENS = new Set(['ye', 'yeh', 'yah', 'woh', 'wo', 'vo', 'aa', 'e', 'this', 'that', 'it', 'one', 'bhi', 'pan', 'to', 'toh', 'यह', 'ये', 'वो', 'वह', 'भी', 'तो', 'આ', 'એ', 'પણ', 'તો']);
/** The Gujarati tag that asks "won't it?" at the end: "ચાલશે ને", "chalse ne". */
const ASK_TAG_TOKENS = new Set(['ne', 'ને']);
/** "Right?" tags said with a soft yes ("chalega na?"): nothing named. */
const TAG_TOKENS = new Set(['na', 'naa', 'ना', 'ના']);

/**
 * A sentence that asks something, by a question word, a "?", a tag ("ke nahi", "ya nahi") or the Gujarati "ને" at the end.
 * A soft yes said so ("ઝેરોક્ષ ચાલશે?", "theek hai?", "chalse ne") is a question, never a yes.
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
export function willDoAsks(part: string): boolean {
  const w = softYesAsked(part);
  return w.asked && !w.bare;
}

/**
 * A sentence that asks, by its words, and holds no yes word at all ("will a photocopy do?", "is it free?"): never a yes,
 * whatever a model calls it. A plain yes said with a rising tone ("correct?", "ok?") holds its yes word.
 */
export function asksWithoutYes(text: string): boolean {
  return asksInWords(text) && !tokenize(text).some((tk) => YES_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk) || DOC_YES_TOKENS.has(tk));
}

/**
 * "I don't know", "पता नहीं", "मालूम नहीं", "ખબર નથી", "not sure", "shayad": the person does not know. Where a yes or no is asked
 * it decides nothing: never the "no" its "नहीं" or "નથી" sounds like (that failed or passed a rule, or marked the papers
 * missing). Where a value is asked it is "I don't know it" (left for the employee).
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
