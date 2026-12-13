/**
 * Is a sentence a question? Read from its words, whatever the punctuation: speech recognisers add a "?" to a rising tone
 * ("Aarav Patel?"), so where an answer is expected the words decide.
 *
 * A sentence is cut into parts ("yes, but why do you need it?" -> "yes", "why do you need it?"). A part asks when it holds a
 * question word, starts with an English opener, or holds a question phrase. The word helpers at the top are shared with the
 * prepared answers (lib/faq.ts) and the off-topic words (lib/offtopic.ts).
 */

/* ---------- words in a sentence ---------- */

/** The words of a lower-cased sentence: runs of letters, digits, marks and apostrophes. */
export const tokensOf = (low: string): string[] => low.split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
/** A word-list entry in Latin letters: a word, a phrase, or a word ending in * (which also matches longer words). */
export const LATIN = /^[a-z' ]+\*?$/;

/**
 * The sentence (lower-cased, and its words) holds the word-list entry `w`. Latin words match whole words (a trailing * also
 * matches longer words: "document*" matches "documents"); Latin phrases match whole words in a row; Gujarati and Devanagari
 * match anywhere in the sentence.
 */
export function hears(low: string, toks: string[], w: string): boolean {
  if (!LATIN.test(w)) return low.includes(w);
  if (w.includes(' ')) return ` ${toks.join(' ')} `.includes(` ${w} `);
  if (w.endsWith('*')) return toks.some((tk) => tk.startsWith(w.slice(0, -1)));
  return toks.includes(w);
}

/* ---------- is it a question? ---------- */

/** Question words that may stand anywhere: Hindi and Gujarati often put them last ("naam kyon chahiye", "આ શું છે"). */
const ASK_ANYWHERE = new Set([
  'why', 'kya', 'kyon', 'kyun', 'kyu', 'kyo', 'kaise', 'kab', 'kahan', 'kahaan', 'kidhar', 'kaun', 'kitna', 'kitni', 'kitne', 'shu', 'kem', 'kyare', 'kyan', 'kon', 'ketla', 'ketli', 'ketlu', 'ketlo',
  'explain', 'batao', 'bataiye', 'samjhao', 'samjavo',
  'क्या', 'क्यों', 'क्यूँ', 'क्यूं', 'कैसे', 'कब', 'कहाँ', 'कहां', 'कौन', 'किधर', 'कितना', 'कितनी', 'कितने', 'किसलिए', 'बताओ', 'बताइए', 'बताइये', 'बताएं', 'समझाओ', 'समझाइए',
  'શું', 'કેમ', 'ક્યારે', 'ક્યાં', 'કયાં', 'ક્યાંથી', 'કોણ', 'કેટલું', 'કેટલા', 'કેટલી', 'કેટલો', 'કેવી', 'કેવું', 'કયું', 'કયો', 'કયા', 'કઈ', 'કઇ', 'સમજાવો',
  // "of / for what", "whose", "which": "આ ફોર્મ શેના માટે છે?", "यह किसका है?"
  'શેના', 'શેનું', 'શેની', 'શેનો', 'શેને', 'શેમાં', 'શાના', 'શાનું', 'શાની', 'શાનો', 'શેનાં', 'કેવો', 'કેવા', 'કોનું', 'કોની', 'કોનો', 'કોના', 'કોને',
  'किस', 'किसका', 'किसकी', 'किसके', 'किसको', 'किसे', 'किसमें', 'कौनसा', 'कौनसी', 'कौनसे', 'kis', 'kiska', 'kiski', 'kiske', 'kisko', 'kisliye', 'kaunsa', 'kaunsi',
  // "how is …": "आज मौसम कैसा है?", "aaj mausam kaisa hai", and Hindi heard in Gujarati letters ("આજ મૌસમ કૈસા હૈ?")
  'कैसा', 'कैसी', 'kaisa', 'kaisi', 'કૈસા', 'કૈસી', 'કૈસે',
]);
/** English question words and openers count only where a part of the sentence starts: "what is this", "yes, but is it free". */
const ASK_START = new Set(['what', "what's", 'how', 'where', 'when', 'which', 'who', 'whom', 'whose', 'is', 'are', 'can', 'could', 'do', 'does', 'did', 'would', 'should', 'shall', 'am']);
/** Words that may come before the question word of a part: "ok so what", "and why", "sir, where". */
export const LEAD = new Set(['but', 'and', 'so', 'then', 'ok', 'okay', 'yes', 'no', 'haan', 'ha', 'han', 'hmm', 'also', 'wait', 'sorry', 'sir', 'madam', 'please', 'achha', 'accha', 'acha', 'ji', 'tell', 'me']);
/** Question phrases that may stand anywhere: "yes, but can I do it online", "the name, is it needed". */
// "Is there", "are there" ask only where a part starts ("is there a fee?"; ASK_START): "all three are there" says they are.
const QUESTION_OPENER_PHRASES = ['can i', 'do i', 'is it', 'is this', 'is that', 'is my', 'are you', 'will i', 'will it', 'will you', 'will a', 'will an', 'will the', 'will this', 'will that', 'will my', 'would a', 'would the', 'would this', 'would that', 'would it', 'should i', 'can you', 'do you', 'can someone', 'can my', 'does it', 'what if', 'how much', 'how many', 'how long', 'tell me',
  'શા માટે', 'શાના માટે', 'શું કામ', 'किस लिए'];

/**
 * Where one sentence may hold two parts: punctuation, a full stop before a space, a dash, and "but" in each language. Never
 * inside a number ("1,20,000"), and not after a digit or an initial ("R. K. Patel").
 */
const PART_SPLIT = /(?<!\d),|,(?!\d)|(?<!(?:^|[\s\d])\p{L}|\d)\.(?=\s)|[;!।॥]|(?<=[?？])|\s[-–—]\s|[–—]|\s(?:but|however|though|lekin|magar|parantu)\s|(?:^|\s)(?:પણ|પરંતુ|લેકિન|लेकिन|मगर|परंतु|किंतु)(?=\s|$)/iu;

/** The parts of a sentence: "yes, but why do you need it?" -> "yes", "why do you need it?". */
export function sentenceParts(text: string): string[] {
  return text.split(PART_SPLIT).map((p) => (p ?? '').trim()).filter((p) => /[\p{L}\p{N}]/u.test(p));
}

/** One part asks something, by its words: a question word, an opener where the part starts, or a question phrase. */
function partAsks(part: string): boolean {
  const toks = tokensOf(part.toLowerCase().normalize('NFC'));
  if (toks.some((tk) => ASK_ANYWHERE.has(tk))) return true;
  const head = toks.find((tk) => !LEAD.has(tk));
  if (head && ASK_START.has(head)) return true;
  const joined = ` ${toks.join(' ')} `;
  return QUESTION_OPENER_PHRASES.some((p) => joined.includes(` ${p} `));
}

/**
 * True when the words ask something, whatever the punctuation. Speech recognisers add a "?" to a rising tone ("Aarav
 * Patel?"), so where an answer is expected this, not a question mark, decides.
 */
export function asksInWords(text: string): boolean {
  return sentenceParts(text).some(partAsks);
}

/** Which parts of a sentence ask something, by their words. */
export function askingParts(text: string): { part: string; asks: boolean }[] {
  return sentenceParts(text).map((part) => ({ part, asks: partAsks(part) }));
}

/** True when the sentence reads like a question rather than an answer: its words ask, or it ends a part with "?". */
export function looksLikeQuestion(text: string): boolean {
  return /[?？]/.test(text) || asksInWords(text);
}
