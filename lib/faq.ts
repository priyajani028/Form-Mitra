import type { FaqId, Lang, Say, Skill } from './types';
import { t } from './i18n';
import { READY_SKILLS } from './skills';
import { catalogueEntry, officeKey } from './catalogue';
import { checkIn } from './checkin';

/**
 * Check-ins said to Mitra herself (lib/checkin.ts): a short, fixed reply, then the question that was waiting again. Said
 * exactly as written, like the counter's answers, so the line is always the same (and its audio can be kept), and never
 * offered to a model to reword. CheckInId (lib/types.ts) is one of these.
 */
export const CHECKIN_FAQ = ['hear_me', 'cant_hear', 'are_you_there', 'hello', 'understood', 'thanks', 'your_name', 'how_are_you', 'wait'] as const;

/**
 * Questions a person may ask at any moment, each with a prepared answer in i18n/ (faq.*). The answers are never written by
 * a model: a model (or the word lists below) only chooses which one fits, and may reword only the CITABLE_FAQ ones.
 * FaqId (lib/types.ts) is one of these. The order is the order the model's instruction lists them in.
 */
export const FAQ_IDS = [
  'docs', 'eligibility', 'next', 'privacy', 'official', 'services', 'capability', 'how', 'mistake',
  'fees', 'time', 'hours', 'place', 'status', 'online', 'proxy', 'unknown', 'off_topic',
  ...CHECKIN_FAQ,
] as const;
export const isFaqId = (v: unknown): v is FaqId => typeof v === 'string' && (FAQ_IDS as readonly string[]).includes(v);

/** What each prepared answer is about, in plain words for a model's instruction (lib/adapters/prompt.ts). */
export const FAQ_MEANING: Record<FaqId, string> = {
  docs: 'which papers/documents to bring',
  eligibility: 'who can apply, the conditions, the rules',
  next: 'what happens next, after sending the form, the token number, how it reaches the counter',
  privacy: 'is my data safe, stored, saved, who sees it',
  official: 'is this a real/official form or a demo',
  services: 'which forms or services are available',
  capability: 'who are you, what can you do',
  how: 'how to fill the form, how this works',
  mistake: 'what if I make a mistake or say something wrong',
  fees: 'the fee, cost or charges, whether it is free',
  time: 'how long it takes, when the certificate comes',
  hours: 'office hours, timings, open or closed days',
  place: 'where to go, which office or counter, the address',
  status: 'the status of an application already made',
  online: 'whether it can be done online or from home',
  proxy: 'whether someone else can come or apply for them',
  unknown: 'a question about the forms, the papers or this office that nothing above answers',
  off_topic: 'anything that has nothing to do with the forms at this civic centre: the weather, cricket, the news, politics, a joke, a song or a film, food, booking a ticket, small talk ("I like mangoes")',
  hear_me: 'a check that Mitra can hear them, or that the mic works ("can you hear me?", "meri awaaz aa rahi hai?", "mari avaj aave che?", "mic mein kuch problem hai?")',
  cant_hear: 'they cannot hear Mitra well, or ask her to speak louder ("I can\'t hear you", "awaaz kam hai")',
  are_you_there: 'a check that Mitra is still there ("hello?", "are you there?", "Mitra?", "koi hai?")',
  hello: 'a greeting and nothing else ("namaste", "good morning")',
  understood: 'a check that Mitra understood or is following ("samjha?", "did you get that?")',
  thanks: 'thanks and nothing else ("thank you", "dhanyavad", "aabhar")',
  your_name: 'Mitra\'s own name ("what is your name?")',
  how_are_you: 'how Mitra is ("how are you?", "kem cho?")',
  wait: 'they ask Mitra to wait a moment ("ek minute", "ruko", "one second")',
};

/** Prepared answers about the form or this app, which a model may reword into a shorter answer. */
export const CITABLE_FAQ: FaqId[] = ['docs', 'eligibility', 'next', 'privacy', 'official', 'capability', 'how', 'mistake'];

/**
 * Questions only the counter can answer truthfully: the fee, the time taken, office hours, where exactly to go, an
 * application's status, applying online, someone else applying, and anything else. Their prepared text is said exactly as
 * written, never in a model's words, and never offered to a model to reword.
 */
export const COUNTER_FAQ: FaqId[] = ['fees', 'time', 'hours', 'place', 'status', 'online', 'proxy', 'unknown'];

const isCheckInId = (id: FaqId): boolean => (CHECKIN_FAQ as readonly FaqId[]).includes(id);
export const isCheckIn = (id: FaqId | '' | undefined): boolean => !!id && isCheckInId(id);

/**
 * A sentence about something other than the forms here ("what is the weather today?", "tell me a joke", "I like mangoes"):
 * one fixed line, that Mitra helps only with this civic centre's forms, then the question that was waiting. Not "unknown",
 * which is a question about the forms with no prepared answer ("please ask the employee at the counter").
 */
export const OFF_TOPIC: FaqId = 'off_topic';

export const saidAsWritten = (id: FaqId | '' | undefined): boolean => !!id && (COUNTER_FAQ.includes(id) || isCheckInId(id) || id === OFF_TOPIC);

/**
 * The words that choose a prepared answer, most specific first: "how long" is about time, not about how to fill the form.
 * Latin words match whole words (a trailing * also matches longer words: "document*" matches "documents"); Latin phrases
 * match whole words in a row; Gujarati and Devanagari match anywhere in the sentence.
 */
const KEYWORDS: [FaqId, string[]][] = [
  ['status', [
    'status', 'track*', 'application number', 'pending', 'arji nu shu', 'arji ka kya', 'application ka kya',
    'સ્થિતિ', 'સ્ટેટસ', 'અરજીનું શું', 'स्थिति', 'स्टेटस', 'आवेदन का क्या', 'अर्जी का क्या',
  ]],
  ['time', [
    'how long', 'how many days', 'how much time', 'how soon', 'when will i get', 'when will it', 'when do i get', 'when can i get', 'by when',
    'kitne din', 'kitna time', 'kitna samay', 'kab milega', 'kab milegi', 'kab tak', 'kab aayega', 'ketla divas', 'ketlo samay', 'ketlo time', 'kyare malse', 'kyare madse', 'kyare aavse',
    'કેટલા દિવસ', 'કેટલો સમય', 'કેટલો ટાઇમ', 'ક્યારે મળશે', 'ક્યાં સુધી', 'ક્યારે આવશે',
    'कितने दिन', 'कितना समय', 'कितना टाइम', 'कब मिलेगा', 'कब मिलेगी', 'कब तक', 'कब आएगा',
  ]],
  ['fees', [
    'fee', 'fees', 'charge*', 'cost*', 'price', 'pay', 'payment*', 'paisa', 'paise', 'money', 'free', 'shulk', 'kharch', 'kharcha',
    'ફી', 'શુલ્ક', 'ખર્ચ', 'ચાર્જ', 'પૈસા', 'મફત', 'फीस', 'फ़ीस', 'शुल्क', 'खर्च', 'चार्ज', 'पैसा', 'पैसे', 'मुफ्त', 'मुफ़्त',
  ]],
  ['hours', [
    'timing', 'timings', 'hours', 'open*', 'close', 'closed', 'closing', 'holiday*', 'sunday', 'saturday', 'lunch', 'what time', 'office time',
    'kitne baje', 'ketla vage', 'ketla vaage', 'khulta', 'khulti', 'khulega', 'khule', 'khulse', 'chhutti', 'chutti',
    'ખુલ્લ', 'ખુલે', 'ખૂલે', 'ખુલશે', 'બંધ', 'વાગ્યે', 'વાગે', 'રજા', 'સમય', 'ટાઇમ', 'ટાઈમ',
    'खुल', 'बंद', 'बजे', 'छुट्टी', 'टाइमिंग', 'समय',
  ]],
  ['place', [
    'where to go', 'where do i go', 'where should i go', 'where shall i go', 'where do i submit', 'where to submit', 'where do i take',
    'which office', 'which counter', 'which window', 'address', 'location', 'office', 'offices', 'counter', 'civic centre', 'civic center',
    'kahan jana', 'kaha jana', 'kidhar jana', 'kahan jaun', 'kahan jama', 'kyan javu', 'kya javu', 'kyan javanu', 'kyan jama',
    'ક્યાં જવ', 'ક્યાં જમા', 'કઈ ઓફિસ', 'કયા કાઉન્ટર', 'સરનામ', 'ઓફિસ', 'ઑફિસ', 'કાઉન્ટર', 'કચેરી',
    'कहाँ जाना', 'कहां जाना', 'कहाँ जाऊँ', 'कहां जाऊं', 'कहाँ जमा', 'कहां जमा', 'किस ऑफिस', 'कौन से ऑफिस', 'ऑफिस', 'ऑफ़िस', 'दफ्तर', 'दफ़्तर', 'काउंटर', 'का पता',
  ]],
  ['online', [
    'online', 'website', 'internet', 'from home', 'at home', 'on my phone', 'from my phone', 'mobile app',
    'ghar se', 'ghar baithe', 'ghare thi', 'gharethi', 'mobile se', 'phone se',
    'ઓનલાઇન', 'ઓનલાઈન', 'વેબસાઇટ', 'ઘરેથી', 'ઘરે બેઠા', 'ऑनलाइन', 'वेबसाइट', 'घर से', 'घर बैठे',
  ]],
  ['proxy', [
    'someone else', 'somebody else', 'anyone else', 'another person', 'instead of me', 'on my behalf', 'in my place', 'come for me', 'go for me', 'family member', 'relative*',
    'koi aur aa', 'koi aur jama', 'koi dusra', 'koi doosra', 'meri jagah', 'mere badle', 'mari jagya', 'mara badle', 'biju koi', 'bijo koi', 'koi biju',
    'બીજું કોઈ', 'બીજો કોઈ', 'કોઈ બીજું', 'કોઈ બીજો', 'મારા બદલે', 'મારી જગ્યાએ',
    'मेरी जगह', 'मेरे बदले', 'मेरी तरफ से', 'मेरी तरफ़ से', 'कोई और आ', 'कोई और जमा', 'कोई दूसरा',
  ]],
  ['privacy', [
    'privacy', 'private', 'safe', 'safety', 'secure', 'security', 'data', 'stored', 'store', 'save', 'saved', 'secret', 'recording', 'who will see', 'who can see', 'delete*', 'misuse', 'leak*', 'aadhaar number',
    'surakshit', 'kaun dekhega', 'kon jose',
    'ગોપનીય', 'સુરક્ષિત', 'ડેટા', 'સેવ', 'કોણ જોશે', 'ખાનગી', 'गोपनीय', 'सुरक्षित', 'डेटा', 'सेव', 'कौन देखेगा',
  ]],
  ['official', [
    'official', 'officially', 'real form', 'genuine', 'sample', 'demo', 'fake', 'government form', 'government app', 'sarkari form', 'is this real',
    'સત્તાવાર', 'અસલી', 'સેમ્પલ', 'ડેમો', 'સરકારી ફોર્મ', 'आधिकारिक', 'असली', 'सैंपल', 'डेमो', 'नकली', 'सरकारी फॉर्म',
  ]],
  ['capability', [
    'what can you do', 'who are you', 'what are you', 'help me with', 'what do you do', 'are you a robot', 'are you human', 'are you a person', 'robot', 'who is this',
    'tame kon', 'aap kaun', 'tum kaun', 'kaun ho',
    'તમે કોણ', 'તમે શું કરી', 'તમે શું કરો', 'આપ કોણ', 'રોબોટ', 'आप कौन', 'आप क्या कर', 'तुम कौन', 'रोबोट',
  ]],
  ['eligibility', [
    'eligible', 'eligibility', 'who can', 'can i apply', 'can i get', 'am i allowed', 'qualify', 'rule', 'rules', 'condition*', 'patra', 'patrata', 'layak', 'laayak', 'yogya',
    'પાત્ર', 'લાયક', 'કોણ કરી શકે', 'શરત', 'નિયમ', 'पात्र', 'योग्य', 'कौन कर सकता', 'शर्त', 'नियम',
  ]],
  ['mistake', [
    'mistake*', 'wrong', 'error*', 'galti', 'galat', 'bhool', 'bhul', 'ભૂલ', 'ખોટું', 'ખોટુ', 'गलती', 'ग़लती', 'भूल', 'गलत', 'ग़लत',
  ]],
  ['next', [
    'what happens', 'what next', 'next step', 'next steps', 'after this', 'after that', 'after printing', 'after print', 'submit*', 'then what', 'process', 'steps',
    'agla', 'aage kya', 'phir kya', 'uske baad', 'pachhi shu', 'pachi shu', 'aagal shu', 'print ke baad', 'after sending', 'token', 'bhejne ke baad', 'mokalya pachi',
    'ટોકન', 'મોકલ્યા પછી', 'टोकन', 'भेजने के बाद',
    'આગળ શું', 'પછી શું', 'પ્રક્રિયા', 'જમા', 'પ્રિન્ટ પછી', 'आगे क्या', 'फिर क्या', 'उसके बाद', 'प्रक्रिया', 'जमा', 'प्रिंट के बाद',
  ]],
  ['how', [
    'how to fill', 'how do i fill', 'how should i fill', 'how does this work', 'how does it work', 'how do i use', 'how to use', 'what do i do', 'what should i do', 'what do i have to do',
    'kaise bhare', 'kaise bharu', 'kaise bharna', 'kaise bharein', 'kaise bharen', 'kaise kare', 'kaise karu', 'kaise karna', 'kem bharvu', 'kevi rite', 'kai rite',
    'કેવી રીતે', 'કઈ રીતે', 'કેમ ભર', 'कैसे भर', 'कैसे करें', 'कैसे करूँ', 'कैसे करूं', 'कैसे करना', 'कैसे काम',
  ]],
  ['docs', [
    'document*', 'paper*', 'what to bring', 'bring', 'required', 'need', 'needed', 'carry', 'proof', 'kaagaz', 'kagaz', 'kagal', 'dastavej', 'dastavez',
    'દસ્તાવેજ', 'કાગળ', 'સાથે લાવ', 'શું જોઈએ', 'શું લાવ', 'જરૂરી', 'जरूरी कागज', 'ज़रूरी', 'दस्तावेज', 'कागज', 'कागज़', 'क्या लाना', 'क्या चाहिए', 'क्या लेकर',
  ]],
  ['services', [
    'services', 'service', 'which forms', 'what forms', 'other form', 'other forms', 'other service', 'forms',
    'સેવા', 'ફોર્મ', 'સેવાઓ', 'सेवा', 'सेवाएं', 'फॉर्म', 'फार्म',
  ]],
];

const tokensOf = (low: string): string[] => low.split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
const LATIN = /^[a-z' ]+\*?$/;

function hears(low: string, toks: string[], w: string): boolean {
  if (!LATIN.test(w)) return low.includes(w);
  if (w.includes(' ')) return ` ${toks.join(' ')} `.includes(` ${w} `);
  if (w.endsWith('*')) return toks.some((tk) => tk.startsWith(w.slice(0, -1)));
  return toks.includes(w);
}

/* ---- is it a question? ---- */

/** Question words that may stand anywhere: Hindi and Gujarati often put them last ("naam kyon chahiye", "આ શું છે"). */
const ASK_ANYWHERE = new Set([
  'why', 'kya', 'kyon', 'kyun', 'kyu', 'kyo', 'kaise', 'kab', 'kahan', 'kahaan', 'kidhar', 'kaun', 'kitna', 'kitni', 'kitne', 'shu', 'kem', 'kyare', 'kyan', 'kon', 'ketla', 'ketli', 'ketlu', 'ketlo',
  'explain', 'batao', 'bataiye', 'samjhao', 'samjavo',
  'क्या', 'क्यों', 'क्यूँ', 'क्यूं', 'कैसे', 'कब', 'कहाँ', 'कहां', 'कौन', 'किधर', 'कितना', 'कितनी', 'कितने', 'किसलिए', 'बताओ', 'बताइए', 'बताइये', 'बताएं', 'समझाओ', 'समझाइए',
  'શું', 'કેમ', 'ક્યારે', 'ક્યાં', 'કયાં', 'ક્યાંથી', 'કોણ', 'કેટલું', 'કેટલા', 'કેટલી', 'કેટલો', 'કેવી', 'કેવું', 'કયું', 'કયો', 'કયા', 'કઈ', 'કઇ', 'સમજાવો',
  // "of / for what", "whose", "which": "આ ફોર્મ શેના માટે છે?", "यह किसका है?" (QA-14)
  'શેના', 'શેનું', 'શેની', 'શેનો', 'શેને', 'શેમાં', 'શાના', 'શાનું', 'શાની', 'શાનો', 'શેનાં', 'કેવો', 'કેવા', 'કોનું', 'કોની', 'કોનો', 'કોના', 'કોને',
  'किस', 'किसका', 'किसकी', 'किसके', 'किसको', 'किसे', 'किसमें', 'कौनसा', 'कौनसी', 'कौनसे', 'kis', 'kiska', 'kiski', 'kiske', 'kisko', 'kisliye', 'kaunsa', 'kaunsi',
  // "how is …": "आज मौसम कैसा है?", "aaj mausam kaisa hai", and Hindi heard in Gujarati letters ("આજ મૌસમ કૈસા હૈ?")
  'कैसा', 'कैसी', 'kaisa', 'kaisi', 'કૈસા', 'કૈસી', 'કૈસે',
]);
/** English question words and openers count only where a part of the sentence starts: "what is this", "yes, but is it free". */
const ASK_START = new Set(['what', "what's", 'how', 'where', 'when', 'which', 'who', 'whom', 'whose', 'is', 'are', 'can', 'could', 'do', 'does', 'did', 'would', 'should', 'shall', 'am']);
/** Words that may come before the question word of a part: "ok so what", "and why", "sir, where". */
const LEAD = new Set(['but', 'and', 'so', 'then', 'ok', 'okay', 'yes', 'no', 'haan', 'ha', 'han', 'hmm', 'also', 'wait', 'sorry', 'sir', 'madam', 'please', 'achha', 'accha', 'acha', 'ji', 'tell', 'me']);
/** Question phrases that may stand anywhere: "yes, but can I do it online", "the name, is it needed". */
// "Is there", "are there" ask only where a part starts ("is there a fee?"; ASK_START): "all three are there" says they are (QA-15).
const ASK_PHRASES = ['can i', 'do i', 'is it', 'is this', 'is that', 'is my', 'are you', 'will i', 'will it', 'will you', 'will a', 'will an', 'will the', 'will this', 'will that', 'will my', 'would a', 'would the', 'would this', 'would that', 'would it', 'should i', 'can you', 'do you', 'can someone', 'can my', 'does it', 'what if', 'how much', 'how many', 'how long', 'tell me',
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
  return ASK_PHRASES.some((p) => joined.includes(` ${p} `));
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

/** The prepared answer whose words the sentence uses, or null. */
export function faqTopic(text: string): FaqId | null {
  const low = text.toLowerCase().normalize('NFC');
  const toks = tokensOf(low);
  for (const [id, words] of KEYWORDS) if (words.some((w) => hears(low, toks, w))) return id;
  return null;
}

/* ---- off the forms ---- */

/**
 * Words about something other than the forms here: the weather, cricket, politics, a joke, a song or a film, a train or a
 * ticket, mangoes, the news. Latin words match whole words (phrases: whole words in a row). Gujarati and Devanagari match a
 * whole word, or one with a case ending ("ક્રિકેટનો", "હવામાનમાં"), so "ટ્રેનિંગ" is not a train. Words that are also used
 * about the forms are left out: "match" ("the name doesn't match"), "election" (the election card), "khabar" ("khabar nathi"),
 * "aam" ("aam taur par", Gujarati "aam" = "like this"), "bus" (heard for "bas"), "varsha" and "megha" (names).
 */
const OFF_TOPIC_WORDS = [
  'weather', 'forecast', 'temperature', 'rain', 'raining', 'rainy', 'mausam', 'barish', 'baarish', 'varsad', 'havaman', 'hawaman', 'hot', 'garmi', 'thand', 'thandi',
  'cricket', 'ipl', 'score', 'scores', 'football', 'kabaddi', 'world cup',
  'prime minister', 'chief minister', 'pradhan mantri', 'pradhanmantri', 'mukhya mantri', 'mukhyamantri', 'vadapradhan', 'vada pradhan', 'rashtrapati', 'politics',
  'joke', 'jokes', 'chutkula', 'chutkule', 'tuchko', 'tuchka', 'song', 'songs', 'music', 'movie', 'movies', 'film', 'films', 'gaana', 'geet',
  'train', 'trains', 'ticket', 'tickets', 'flight', 'flights', 'hotel', 'taxi',
  'mango', 'mangoes', 'keri', 'pizza', 'recipe', 'biryani',
  'news', 'samachar',
  'मौसम', 'बारिश', 'तापमान', 'गर्मी', 'ठंड', 'ठंडी', 'क्रिकेट', 'स्कोर', 'प्रधानमंत्री', 'मुख्यमंत्री', 'राष्ट्रपति', 'चुटकुला', 'चुटकुले', 'जोक', 'गाना', 'गाने', 'फिल्म', 'फ़िल्म',
  'मूवी', 'गीत', 'ट्रेन', 'टिकट', 'होटल', 'समाचार', 'न्यूज़', 'न्यूज',
  'હવામાન', 'વરસાદ', 'તાપમાન', 'ગરમી', 'ઠંડી', 'મૌસમ', 'મોસમ', 'ક્રિકેટ', 'સ્કોર', 'વડાપ્રધાન', 'મુખ્યમંત્રી', 'રાષ્ટ્રપતિ', 'જોક', 'ટુચકો', 'ટુચકા', 'ફિલ્મ', 'મૂવી', 'ગીત',
  'ટ્રેન', 'ટિકિટ', 'હોટલ', 'કેરી', 'સમાચાર', 'ન્યૂઝ',
];
/** Case endings a Gujarati off-topic word may carry: "ક્રિકેટનો સ્કોર", "હવામાનમાં". */
const OFF_TOPIC_ENDINGS = ['', 'નો', 'ની', 'નું', 'ના', 'નાં', 'માં', 'થી', 'ને', 'મા'];
/** Off-topic words that are also names ("Mausam Patel", "Geet Shah"): they count only in a sentence that asks or asks for something. */
export const OFF_TOPIC_NAMES = new Set(['mausam', 'keri', 'geet', 'मौसम', 'गीत', 'મૌસમ', 'મોસમ', 'ગીત']);
/**
 * "I like mangoes", "मुझे आम पसंद है", "મને કેરી ગમે છે": small talk. Not "I'd like" or "I would like" (a request), and not
 * "ગમે તે" or "ગમે ત્યારે" ("any", "any time").
 */
const LIKING = [
  /(?:^|\s)(?:i|we)(?: really| just| also| too)? (?:like|love)(?=\s|$)/u,
  /(?:^|\s)(?:मुझे|हमें|mujhe|hame|hamein)\s(?:.*\s)?(?:पसंद|pasand)(?=\s|$)/u,
  /(?:^|\s)(?:મને|અમને|mane|amne)\s(?:.*\s)?(?:ગમે|ગમ્યું|ગમ્યો|ગમી|game)(?!\s+(?:તે|ત્યાં|ત્યારે|te|tyare))(?=\s|$)/u,
];
/** What offTopicHits reports for a liking said ("I like mangoes"). */
export const LIKING_SAID = 'liking';

/**
 * Words that ask for something to be done or told: "tell me a joke", "book a train ticket", "एक चुटकुला सुनाओ", "ગીત ગાઓ".
 * The Hindi and Gujarati ones are imperatives wherever they stand; the English verbs only where a part of the sentence starts
 * ("please book a ticket", "can you play a song"), so "we book train tickets" (what a shop does) asks nothing.
 */
const ASKS_FOR_EN = new Set(['tell', 'sing', 'play', 'book', 'order', 'show', 'give']);
const ASKS_FOR = new Set([
  'sunao', 'sunaao', 'sunaiye', 'gao', 'gaao', 'bajao', 'sambhlavo', 'sambhalavo',
  'kaho', 'सुनाओ', 'सुनाइए', 'सुनाइये', 'सुनाएं', 'गाओ', 'बजाओ', 'कहो', 'સંભળાવો', 'ગાઓ', 'વગાડો', 'કહો', 'કહોને',
]);
/** Words that may come before an English request: "please", "Mitra, can you", "ok now". */
const ASK_LEAD = new Set([...Array.from(LEAD).filter((w) => !ASKS_FOR_EN.has(w)), 'can', 'could', 'will', 'would', 'you', 'mitra', 'now', 'just', 'pls', 'plz', 'kindly', 'hey', 'hi', 'hello']);
/** The sentence asks for something to be done or told (see ASKS_FOR). */
export function asksFor(text: string): boolean {
  return sentenceParts(text).some((part) => {
    const toks = tokensOf(part.toLowerCase().normalize('NFC'));
    if (toks.some((tk) => ASKS_FOR.has(tk))) return true;
    const head = toks.find((tk) => !ASK_LEAD.has(tk));
    return !!head && ASKS_FOR_EN.has(head);
  });
}

/** The off-topic words in a sentence (LIKING_SAID for a liking said), or none. */
export function offTopicHits(text: string): string[] {
  const low = ` ${text.toLowerCase().normalize('NFC').replace(/[?.!,।;:"“”]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const toks = tokensOf(low);
  const hits = OFF_TOPIC_WORDS.filter((w) => (LATIN.test(w) ? hears(low, toks, w) : toks.some((tk) => OFF_TOPIC_ENDINGS.some((e) => tk === w + e))));
  return LIKING.some((re) => re.test(low)) ? [...hits, LIKING_SAID] : hits;
}

/**
 * Picks a prepared answer for a question, or null when the sentence is not about any. A check-in ("can you hear me?") is
 * its own (lib/checkin.ts); a question about something other than the forms ("what is the weather today?") is OFF_TOPIC;
 * a question about nothing listed is "unknown".
 */
export function matchFaq(text: string): FaqId | null {
  const other = () => (offTopicHits(text).length ? OFF_TOPIC : 'unknown');
  return checkIn(text) ?? faqTopic(text) ?? (looksLikeQuestion(text) ? other() : null);
}

/** The office that handles a form, from the catalogue, in the session language. */
function officeOf(lang: Lang, id: string | undefined): string | null {
  const entry = catalogueEntry(id);
  return entry ? t(lang, officeKey(entry.office)) : null;
}

/**
 * The prepared answer, filled in for the form being asked about. `serviceId` names a catalogue form when no ready form is
 * chosen ("where do I go for a marriage certificate?").
 */
export function faqSays(lang: Lang, skill: Skill | null, id: FaqId, serviceId?: string): Say[] {
  const mk = (key: string, vars?: Record<string, string>): Say => ({ key, text: t(lang, key, vars), fixed: !vars });
  const services = READY_SKILLS.map((s) => t(lang, s.titleKey)).join(', ');
  switch (id) {
    case 'docs': {
      if (!skill) return [mk('welcome.options', { list: services })];
      // The papers the form needs, then any it asks for only if the person has one ("required": false).
      const papers = (optional: boolean) => skill.documents.filter((d) => (d.required === false) === optional).map((d) => t(lang, d.labelKey)).join(', ');
      const optional = papers(true);
      return [optional ? mk('faq.docs_optional', { docs: papers(false), optional }) : mk('faq.docs', { docs: papers(false) })];
    }
    case 'eligibility':
      return skill
        ? [mk('faq.eligibility', { gates: skill.gates.map((g) => t(lang, g.askKey)).join(' ') })]
        : [mk('welcome.options', { list: services })];
    case 'services':
      return [mk('welcome.options', { list: services })];
    case 'place': {
      const office = officeOf(lang, skill?.id ?? serviceId);
      return office ? [mk('faq.place', { office })] : [mk('faq.place.none')];
    }
    default:
      return [mk(`faq.${id}`)];
  }
}

/**
 * The prepared answers a model may reword for this form, filled in, by key (lib/adapters/sources.ts). The papers and the
 * rule questions need a chosen form; the COUNTER_FAQ answers are never offered.
 */
export function citableFaq(lang: Lang, skill: Skill | null): Say[] {
  return CITABLE_FAQ.filter((id) => skill || (id !== 'docs' && id !== 'eligibility')).flatMap((id) => faqSays(lang, skill, id));
}
