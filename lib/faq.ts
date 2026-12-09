import type { FaqId, Lang, Say, Skill } from './types';
import { t } from './i18n';
import { READY_SKILLS, catalogueEntry, officeKey } from './skills';

/**
 * Questions a person may ask at any moment, each with a prepared answer in i18n/ (faq.*). The answers are never written by
 * a model: a model (or the word lists below) only chooses which one fits, and may reword only the CITABLE_FAQ ones.
 */
export const FAQ_IDS: FaqId[] = [
  'docs', 'eligibility', 'next', 'privacy', 'official', 'services', 'capability', 'how', 'mistake',
  'fees', 'time', 'hours', 'place', 'status', 'online', 'proxy', 'unknown',
];
export const isFaqId = (v: unknown): v is FaqId => typeof v === 'string' && (FAQ_IDS as string[]).includes(v);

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
  unknown: 'anything else not listed above',
};

/** Prepared answers about the form or this app, which a model may reword into a shorter answer (design D7). */
export const CITABLE_FAQ: FaqId[] = ['docs', 'eligibility', 'next', 'privacy', 'official', 'capability', 'how', 'mistake'];

/**
 * Questions only the counter can answer truthfully: the fee, the time taken, office hours, where exactly to go, an
 * application's status, applying online, someone else applying, and anything else. Their prepared text is said exactly as
 * written, never in a model's words, and never offered to a model to reword.
 */
export const COUNTER_FAQ: FaqId[] = ['fees', 'time', 'hours', 'place', 'status', 'online', 'proxy', 'unknown'];
export const saidAsWritten = (id: FaqId | '' | undefined): boolean => !!id && COUNTER_FAQ.includes(id);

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
]);
/** English question words and openers count only where a part of the sentence starts: "what is this", "yes, but is it free". */
const ASK_START = new Set(['what', "what's", 'how', 'where', 'when', 'which', 'who', 'whom', 'whose', 'is', 'are', 'can', 'could', 'do', 'does', 'did', 'would', 'should', 'shall', 'am']);
/** Words that may come before the question word of a part: "ok so what", "and why", "sir, where". */
const LEAD = new Set(['but', 'and', 'so', 'then', 'ok', 'okay', 'yes', 'no', 'haan', 'ha', 'han', 'hmm', 'also', 'wait', 'sorry', 'sir', 'madam', 'please', 'achha', 'accha', 'acha', 'ji', 'tell', 'me']);
/** Question phrases that may stand anywhere: "yes, but can I do it online", "the name, is it needed". */
const ASK_PHRASES = ['can i', 'do i', 'is it', 'is this', 'is that', 'is my', 'is there', 'are there', 'are you', 'will i', 'will it', 'will you', 'should i', 'can you', 'do you', 'can someone', 'can my', 'does it', 'what if', 'how much', 'how many', 'how long', 'tell me',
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

/** Picks a prepared answer for a question, or null when the sentence is not about any. A question about nothing listed is "unknown". */
export function matchFaq(text: string): FaqId | null {
  return faqTopic(text) ?? (looksLikeQuestion(text) ? 'unknown' : null);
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
