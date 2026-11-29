import type { Interp, Lang, Skill, Step } from './types';
import { routeRequest } from './skills';
import { askingParts, asksInWords, COUNTER_FAQ, faqTopic, looksLikeQuestion, matchFaq } from './faq';

export interface IntentCtx {
  step: Step;
  /** true when the next input should be a yes or no */
  expectYesNo: boolean;
  /** true when a field value is being asked for or corrected */
  inField: boolean;
  /** The service being filled in, so "I don't have the Aadhaar" can be matched to a paper. */
  skill?: Skill | null;
}

const YES = new Set([
  'હા', 'હાં', 'હાજી', 'જી', 'બરાબર', 'સાચું', 'સાચુ', 'ઠીક', 'ચાલો', 'ઓકે',
  'हाँ', 'हां', 'हा', 'जी', 'हाँजी', 'सही', 'ठीक', 'बिल्कुल', 'ओके',
  'yes', 'yeah', 'yep', 'ok', 'okay', 'correct', 'right', 'sure', 'haan', 'ha', 'haa',
]);
const DOC_YES = new Set(['છે', 'ચે', 'है', 'hai', 'chhe', 'che', 'have', 'got', 'બધા', 'બધું', 'બધાં', 'सब', 'सभी', 'sab', 'badha', 'all', 'everything']);
const NEG = new Set(['no', 'not', 'without', 'missing', 'lost', 'dont', "don't", 'nahi', 'nahin', 'nathi', 'ના', 'નથી', 'નહીં', 'નહિ', 'नहीं', 'नही', 'ना', 'ખોવાઈ', 'ખોવાય', 'खो', 'खोया', 'खोई']);
const NO = new Set([
  'ના', 'નહીં', 'નહિ', 'ખોટું', 'ખોટુ', 'નથી',
  'ना', 'नहीं', 'नही', 'गलत', 'नहीं है',
  'no', 'nope', 'wrong', 'nahi', 'nahin', 'na',
]);
/** Yes words that a no-word turns around: "ठीक नहीं", "ઠીક નથી", "सही नहीं है", "not correct" are a no. */
const TURNED_BY_NO = new Set(['ठीक', 'ઠીક', 'सही', 'સાચું', 'સાચુ', 'બરાબર', 'बिल्कुल', 'correct', 'right']);
/** The words that turn them: the no-words, and "not", "isn't", "don't", "nathi", "never". */
const TURNERS = new Set([...Array.from(NO), 'not', "isn't", 'isnt', "don't", 'dont', 'nathi', 'never']);

/**
 * Softer ways of saying yes: "theek hai", "હો", "બરોબર", "yup". They count only in a short reply with no no-word,
 * so "theek nahi hai" stays a no and "bilkul theek nahi" is never read as yes, and never at a rule check.
 */
const SOFT_YES = new Set([
  'theek', 'thik', 'thek', 'barobar', 'barabar', 'yup', 'sahi', 'bilkul', 'sachu', 'saachu', 'perfect', 'alright', 'fine', 'chalega', 'chalse',
  'હો', 'બરોબર', 'ચાલશે', 'चलेगा',
]);

const has = (low: string, words: string[]) => words.some((w) => low.includes(w));

const REPEAT = ['ફરી', 'ફરીથી', 'दोबारा', 'फिर से', 'फिरसे', 'repeat', 'again', 'once more'];
const SLOW = ['ધીમે', 'ધીરે', 'धीरे', 'slow', 'slowly'];
const BACK = ['પાછળ', 'પાછા', 'पीछे', 'वापस', 'go back', 'previous', 'back', 'peeche', 'piche', 'pichhe', 'peechhe', 'wapas', 'vapas', 'pachal', 'pachhal', 'paachal'];
const WHY = ['કેમ', 'શા માટે', 'શું કામ', 'क्यों', 'क्यूँ', 'क्यूं', 'why'];
const WHAT = ['શું છે', 'આ શું', 'એટલે શું', 'क्या है', 'यह क्या', 'क्या होता', 'what is', 'what does', 'what'];
const DONT_HAVE = ['નથી', 'નહીં હોય', 'नहीं है', 'नही है', "don't have", 'dont have', 'do not have', 'not have', 'no idea', "don't know", 'khabar nahi'];
const SKIP = ['છોડો', 'છોડી દો', 'skip', 'छोड़', 'छोड़ो'];
const CHANGE = ['બદલ', 'સુધાર', 'बदल', 'सुधार'];
const CHANGE_EN = ['change', 'edit', 'fix', 'correct'];
const SPELL = ['spell', 'spelling', 'letters', 'સ્પેલ', 'સ્પેલિંગ', 'અક્ષર', 'स्पेल', 'स्पेलिंग', 'अक्षर'];
const PRINT = ['છાપો', 'છાપ', 'प्रिंट', 'print', 'पिंट'];
/** "Is it needed?": with a paper's name and no "have" or "not", the sentence asks about the paper. */
const NEED = ['જોઈએ', 'જોઇએ', 'જરૂરી', 'चाहिए', 'ज़रूरी', 'जरूरी', 'need', 'required', 'chahiye', 'chaiye', 'joie', 'joiye', 'jaruri', 'zaroori'];

const TYPE_WORDS: Record<string, string[]> = {
  person_name: ['નામ', 'नाम', 'name', 'naam'],
  date: ['તારીખ', 'જન્મ', 'तारीख', 'जन्म', 'date', 'birth', 'dob'],
  regno: ['નંબર', 'નોંધણી', 'नंबर', 'पंजीकरण', 'number', 'registration', 'no.'],
  amount: ['આવક', 'આવકની', 'आय', 'income', 'amount', 'રકમ', 'रकम', 'salary'],
  text: ['હેતુ', 'उद्देश्य', 'purpose', 'reason', 'કારણ', 'कारण'],
};

/** Which field a "change the name" style sentence points at, by the kind of field it is. */
function fieldByWords(skill: Skill | null | undefined, low: string): string | undefined {
  if (!skill) return undefined;
  for (const f of skill.fields) if ((TYPE_WORDS[f.type] ?? []).some((w) => low.includes(w))) return f.id;
  return undefined;
}

const LANG_WORDS: Record<Lang, string[]> = {
  gu: ['ગુજરાતી', 'gujarati'],
  hi: ['હિન્દી', 'હિંદી', 'हिन्दी', 'हिंदी', 'hindi'],
  en: ['અંગ્રેજી', 'अंग्रेजी', 'अंग्रेज़ी', 'english', 'inglish'],
};

function tokenize(text: string): string[] {
  return text.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
}


/**
 * "What is this / why do you need it / where do I find it", in three languages and in Hinglish typed with Latin letters.
 * Latin words must match a whole word; Gujarati and Devanagari words match anywhere in the sentence.
 */
const ASK_WORDS: Record<'where' | 'why' | 'what', { latin: string[]; indic: string[] }> = {
  where: {
    latin: ['where', 'kahan', 'kahaan', 'kaha', 'kyan', 'kyanthi', 'kyathi', 'milega', 'milegi', 'milta', 'milti', 'malshe', 'dikhega', 'dikhegi', 'dikhta', 'dekhu'],
    indic: ['કયાં', 'ક્યાં', 'ક્યાંથી', 'મળશે', 'મળે', 'દેખાશે', 'જોવા', 'कहाँ', 'कहां', 'मिलेगा', 'मिलेगी', 'मिलता', 'मिलती', 'दिखेगा', 'दिखता', 'देखूं', 'देखूँ'],
  },
  why: {
    latin: ['why', 'kyun', 'kyu', 'kyon', 'kem', 'kisliye', 'shu mate'],
    indic: ['કેમ', 'શા માટે', 'શું કામ', 'શાના માટે', 'क्यों', 'क्यूँ', 'क्यूं', 'किसलिए', 'किस लिए', 'क्यों चाहिए'],
  },
  what: {
    latin: ['what', 'meaning', 'matlab', 'explain'],
    indic: ['શું છે', 'શું હોય', 'શું હોય છે', 'આ શું', 'એટલે શું', 'મતલબ', 'क्या है', 'क्या होता', 'क्या होती', 'यह क्या', 'ये क्या', 'मतलब', 'किसे कहते'],
  },
};
const ASK_PHRASES: Record<'where' | 'why' | 'what', RegExp> = {
  where: /\b(?:from where|how (?:do|can|to) i (?:get|find|see|check))\b/,
  why: /\bwhy\b/,
  what: /\b(?:kya (?:hai|hota|hoti|matlab|hota hai)|ye kya|yeh kya|shu (?:che|hoy|hoy che)|e shu|aa shu|su che|kise kehte|what is|what does)\b/,
};

/** English "what" and "where" ask only where a part of the sentence starts: "what is this?", not "that's what I said". */
const AT_START = new Set(['what', 'where']);

/** askKind for a whole sentence. */
export const askKindOf = (text: string): 'where' | 'why' | 'what' | null => askKind(text.toLowerCase().normalize('NFC'), tokenize(text));

/** Which kind of help the sentence asks for, or null when it is not asking for help. Where beats why beats what. */
export function askKind(low: string, toks: string[]): 'where' | 'why' | 'what' | null {
  const latinHit = (x: string) => (x.includes(' ') ? low.includes(x) : toks.includes(x) && (!AT_START.has(x) || asksInWords(low)));
  for (const kind of ['where', 'why', 'what'] as const) {
    const w = ASK_WORDS[kind];
    if (w.latin.some(latinHit) || w.indic.some((x) => low.includes(x)) || ASK_PHRASES[kind].test(low)) return kind;
  }
  return null;
}

const CLAUSE_SPLIT = /[,;.]|\b(?:but|and|also|while|except)\b|(?:પણ|અને|સિવાય|બાકી|લેકિન|लेकिन|और|सिवाय|बाकी|मगर)/giu;

function mentions(tokens: string[], low: string, alias: string): boolean {
  const a = alias.toLowerCase();
  if (a.includes(' ') || !/^[a-z]+$/.test(a)) return low.includes(a);
  return tokens.some((tk) => tk === a || (a.length > 3 && tk.startsWith(a)));
}

/**
 * Which papers the sentence says the person has (true) or lacks (false). Each clause is judged on its own:
 * "I have Aadhaar and ID but not the old certificate" -> old certificate missing, the others present.
 * A model can do this better; this keeps the app useful with no key.
 */
export function docsFromText(skill: Skill, text: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const clauses = text.toLowerCase().normalize('NFC').split(CLAUSE_SPLIT).map((c) => c.trim()).filter(Boolean);
  let carry = false;
  for (const clause of clauses) {
    const tokens = tokenize(clause);
    const neg = tokens.some((tk) => NEG.has(tk));
    const hits = skill.documents.filter((d) => d.aliases.some((a) => mentions(tokens, clause, a)));
    // "I don't have Aadhaar and ID": the negation carries into a bare follow-on clause.
    const verbless = tokens.length <= 3;
    for (const d of hits) out[d.id] = !(neg || (carry && verbless));
    if (hits.length === 0 && neg) carry = true;
    else carry = neg && hits.length > 0;
  }
  return out;
}

/* ---- handoffs: the desk helper, "I said it wrong", languages we do not speak ---- */

/** Words for a person (helper, employee): asking for one is always a request for the desk helper. */
const HELPER_WORDS = {
  latin: ['helper', 'employee', 'clerk', 'human', 'karmachari', 'sahayak'],
  indic: ['સહાયક', 'કર્મચારી', 'હેલ્પર', 'सहायक', 'कर्मचारी', 'हेल्पर'],
};
/** Plain "help": a request for the desk helper unless the sentence is a question about the form ("help, what is this?"). */
const HELP_WORDS = {
  latin: ['help', 'madad', 'madat', 'assist', 'assistance'],
  indic: ['મદદ', 'સહાય', 'मदद', 'सहायता'],
};
const HELP_PHRASES = ['talk to someone', 'call someone', 'real person', 'koi aao', 'koi bulao'];
/** "Call" words: with a helper word they make an explicit request, even where an answer is expected. */
const CALL_WORDS = { latin: ['call', 'bulao', 'bulaiye', 'bulana', 'bolavo', 'bolavi', 'bolao'], indic: ['બોલાવ', 'बुला'] };
/** Help words as whole words, and words that carry no answer ("please", "I need", "karo", "chahiye"). */
const HELP_TOKENS = new Set(['help', 'madad', 'madat', 'assist', 'assistance', 'helper', 'મદદ', 'સહાય', 'હેલ્પર', 'मदद', 'सहायता', 'हेल्पर']);
const FILLER = new Set([
  'please', 'pls', 'plz', 'i', 'need', 'want', 'me', 'some', 'now', 'sir', 'madam', 'ji', 'mujhe', 'muje', 'mane', 'karo', 'kariye', 'kijiye',
  'chahiye', 'chaiye', 'joie', 'joiye', 'koi', 'karjo', 'jarur', 'zarurat', 'મને', 'કરો', 'કરજો', 'જોઈએ', 'છે', 'કોઈ', 'જરૂર', 'પ્લીઝ',
  'मुझे', 'करो', 'कीजिए', 'करें', 'चाहिए', 'कोई', 'है', 'जी', 'ज़रूरत', 'जरूरत', 'प्लीज',
]);

/** "I said it wrong" at a rule question: go back to that question. A bare "wrong" stays a "no". */
const SAID_WRONG = [
  'said it wrong', 'said wrong', 'wrong answer', 'mistake', 'galat bola', 'galat bol', 'galat kaha', 'galti', 'khotu bolyo', 'khotu kahyu',
  'ખોટું બોલ', 'ખોટુ બોલ', 'ખોટું કહ', 'ખોટુ કહ', 'ભૂલ', 'गलत बोल', 'गलत कहा', 'गलती', 'भूल से',
];

/** "Wrong" on its own. While stopped at a failed rule check it means "I said it wrong"; at an ordinary question it stays a "no". */
const WRONG_WORDS = ['galat', 'galt', 'wrong', 'khotu', 'गलत', 'ગલત', 'ખોટું', 'ખોટુ'];
export function saysWrong(text: string): boolean {
  const toks = tokenize(text);
  return toks.length > 0 && toks.length <= 3 && toks.some((tk) => WRONG_WORDS.includes(tk));
}

/** "Start again": never a "repeat", though both say "again" (फिर से, ફરી). */
const RESTART = [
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
  const named = wordHit(low, toks, HELPER_WORDS);
  if (HELP_PHRASES.some((p) => low.includes(p)) || (named && wordHit(low, toks, CALL_WORDS))) return true;
  if (where === 'answer') return toks.length <= 5 && toks.some((tk) => HELP_TOKENS.has(tk)) && toks.every((tk) => HELP_TOKENS.has(tk) || FILLER.has(tk));
  return named || (where === 'other' && wordHit(low, toks, HELP_WORDS) && !aboutPaper && askKind(low, toks) === null);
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
  return [CHANGE, BACK, PRINT, SPELL, SKIP, REPEAT, SLOW].some((w) => has(low, w)) || toks.some((tk) => CHANGE_EN.includes(tk));
}

const COUNT = /(\d|\bone\b|\btwo\b|\bthree\b|એક|બે|ત્રણ|एक|दो|तीन)/u;
const PARTIAL = /(out of|માંથી|में से|mathi|\bonly\b|ફક્ત|માત્ર|सिर्फ|सिर्फ़|केवल)/u;

/** Fast, offline interpretation. Works with no keys at all. */
export function localInterpret(text: string, ctx: IntentCtx): Interp {
  const raw = text.trim();
  return answerAndQuestion(raw, ctx) ?? interpretOne(raw, ctx);
}

/* ---- an answer and a question in one sentence ---- */

const ASKING = new Set(['question', 'why', 'what', 'where']);
/** Words that are no answer on their own, where a value is asked for: "okay, what is this?" is only a question. */
const NO_VALUE = new Set([
  'ok', 'okay', 'hmm', 'hm', 'sir', 'madam', 'maam', 'please', 'sorry', 'wait', 'hello', 'hi', 'achha', 'accha', 'acha', 'theek', 'thik', 'bhai', 'ben', 'ji', 'so', 'and', 'also', 'but', 'then',
  'अच्छा', 'ठीक', 'जी', 'सर', 'मैडम', 'भाई', 'सुनिए', 'सुनो', 'साहब', 'સાહેબ', 'ભાઈ', 'બેન', 'જી', 'સાંભળો', 'ઠીક', 'અચ્છા',
]);
/** Words that say whether the person has a paper. A paper named with none of them ("આધાર પણ જોઈએ?") is not an answer. */
const HAVE_WORDS = (toks: string[]) => toks.some((tk) => DOC_YES.has(tk) || NEG.has(tk) || YES.has(tk) || NO.has(tk));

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
      return ['yes', 'no', 'partial', 'dont_have'].includes(a.intent) || (a.intent === 'doc' && HAVE_WORDS(toks));
    case 'FIELDS':
      if (!ctx.inField) return ['yes', 'no', 'value', 'change', 'spell', 'dont_have'].includes(a.intent);
      if (a.intent === 'dont_have' || a.intent === 'skip') return true;
      return a.intent === 'value' && !plainYesNo(text) && !toks.every((tk) => NO_VALUE.has(tk));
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
  let parts = askingParts(raw);
  // Said with no pause or comma: "haan kitne din lagenge", "ના આ કેમ જોઈએ".
  if (parts.length === 1) {
    const [first, ...rest] = raw.split(/\s+/);
    const tk = first.toLowerCase().replace(/[^\p{L}\p{M}']/gu, '');
    if ((YES.has(tk) || NO.has(tk)) && rest.length && asksInWords(rest.join(' '))) parts = [{ part: first, asks: false }, { part: rest.join(' '), asks: true }];
  }
  const asked = parts.filter((p) => p.asks).map((p) => p.part);
  const said = parts.filter((p) => !p.asks).map((p) => p.part);
  if (!asked.length || !said.length) return null;
  const question = asked.join(' ');
  const q = interpretOne(question, { ...ctx, expectYesNo: false, inField: false });
  if (!ASKING.has(q.intent)) return null;
  const answer = said.join(', ');
  const a = interpretOne(answer, ctx);
  if (!answersNow(a, answer, ctx)) return null;
  return { ...a, extra: extraOf(q, a, ctx.skill) };
}

/** One sentence (or one part of it), offline. */
function interpretOne(raw: string, ctx: IntentCtx): Interp {
  const low = raw.toLowerCase().normalize('NFC');
  const toks = tokenize(raw);
  const base = { text: raw };
  if (!toks.length) return { ...base, intent: 'unknown' };
  // A language Mitra does not speak: never guess, never switch silently.
  if (otherScript(raw)) return { ...base, intent: 'unsupported_lang' };

  // Language switch: short utterances naming a language
  if (toks.length <= 4) {
    for (const l of ['gu', 'hi', 'en'] as Lang[]) {
      if (LANG_WORDS[l].some((w) => low.includes(w))) return { ...base, intent: 'lang', lang: l };
    }
  }

  const negated = toks.some((tk) => TURNERS.has(tk)) || has(low, ['નહીં હોય', 'नहीं है']);
  // "ठीक नहीं" is a no. A plain yes word with a no-word ("haan, nahi") stays undecided, as before.
  const plainYes = toks.some((tk) => YES.has(tk) && !TURNED_BY_NO.has(tk));
  const turned = negated && !plainYes && toks.some((tk) => TURNED_BY_NO.has(tk) || SOFT_YES.has(tk));
  const tokNo = toks.some((tk) => NO.has(tk)) || has(low, ['નહીં હોય', 'नहीं है']) || turned;
  // Not at a rule check: a factual question ("is the child under 15?") takes only a plain yes or no.
  const softYes = ctx.step !== 'GATES' && toks.length <= 4 && toks.some((tk) => SOFT_YES.has(tk)) && !toks.some((tk) => NO.has(tk) || NEG.has(tk));
  const tokYes = !turned && (toks.some((tk) => YES.has(tk)) || softYes);
  // "Kahaan" is also a name: "Kahaan Patel" at a name question is a name, not "where".
  const nameOnly = ctx.inField && /^kahaa?n$/.test(toks[0] ?? '') && toks.length <= 3 && !asksInWords(toks.slice(1).join(' ')) && !askKindOf(toks.slice(1).join(' '));

  if (ctx.step === 'WELCOME' || ctx.step === 'REQUEST') {
    // "Is it free?", "can I do this online?": a question, never taken as the yes or no it may hold ("no" in "no fee?").
    const asks = asksInWords(raw) && !plainYesNo(raw);
    if (ctx.step === 'REQUEST' && !asks) {
      if (tokNo && !tokYes) return { ...base, intent: 'no' };
      if (tokYes) return { ...base, intent: 'yes' };
    }
    // A sentence that names a form (one, or several equally) is a request for it, even with "help" in it.
    const route = routeRequest(raw);
    if (!route.pick && route.choices.length === 0) {
      if (wantsHelper(low, toks, 'start')) return { ...base, intent: 'human_help' };
      // A bare "help" or "madad" at the start means "what can you do?": the options (and the form routing), not a call.
      if (wordHit(low, toks, HELP_WORDS) && askKind(low, toks) === null) {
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
    const about = ctx.step === 'REQUEST' && !tokYes && !tokNo && !route.pick ? faqTopic(raw) : null;
    if (about) return { ...base, intent: 'question', faq: about };
    // One clear form (ready or planned) gives its id; several equal matches leave it empty and the engine asks which one.
    return { ...base, intent: 'service', value: route.pick ?? '' };
  }

  // The desk helper, at any moment. "I said it wrong" at a rule question goes back to it.
  const answering = ctx.inField || (ctx.step === 'FIELDS' && ctx.expectYesNo);
  if (wantsHelper(low, toks, answering ? 'answer' : 'other', !!ctx.skill && Object.keys(docsFromText(ctx.skill, raw)).length > 0)) return { ...base, intent: 'human_help' };
  // "What if I make a mistake?" asks; "I made a mistake" (or "mistake, go back") goes back.
  if (ctx.step === 'GATES' && has(low, SAID_WRONG) && !(asksInWords(raw) && !has(low, BACK))) return { ...base, intent: 'back' };
  if (has(low, RESTART)) return { ...base, intent: 'restart' };

  // A question about a paper or a field, at any moment: answered from prepared texts, never taken as an answer.
  if (ctx.skill && ctx.step !== 'PRINT') {
    const kind = nameOnly ? null : askKind(low, toks);
    const docHits = Object.keys(docsFromText(ctx.skill, raw));
    const aboutPlace = /\b(?:office|offices|address|counter|centre|center|branch|timing|timings)\b|ઓફિસ|સરનામ|કાઉન્ટર|ऑफिस|दफ्तर|पता |काउंटर|ऑफ़िस/u.test(low);
    // "When will I get it?" ("kab milega", "ક્યારે મળશે") is about time, not where to get a paper: only the counter knows.
    const topic = faqTopic(raw);
    const counterOnly = !!topic && topic !== 'place' && COUNTER_FAQ.includes(topic);
    if (kind && !counterOnly && !(aboutPlace && !docHits.length)) {
      // The paper's own name must not count as a field word: "income proof" is a paper, not the income field.
      let rest = low;
      for (const d of ctx.skill.documents.filter((x) => docHits.includes(x.id))) for (const a of [...d.aliases].sort((x, y) => y.length - x.length)) rest = rest.split(a.toLowerCase()).join(' ');
      const field = fieldByWords(ctx.skill, rest);
      // Not about one paper or field, but about a prepared answer ("what if I make a mistake?", "what are the rules?"): that answer.
      if (!field && !docHits.length && topic && topic !== 'docs' && topic !== 'services') return { ...base, intent: 'question', faq: topic };
      return { ...base, intent: kind, ...(field ? { field } : {}), ...(docHits.length ? { doc: docHits[0] } : {}) };
    }
  }

  if (ctx.step === 'DOCS' && ctx.skill) {
    const docs = docsFromText(ctx.skill, raw);
    const negated = toks.some((tk) => NEG.has(tk));
    // "Do I need the Aadhaar?", "આધાર પણ જોઈએ?" name a paper but say nothing about having it: a question, not an answer.
    const asks = asksInWords(raw) || has(low, NEED);
    if (Object.keys(docs).length && asks && !toks.some((tk) => DOC_YES.has(tk) || NEG.has(tk))) return { ...base, intent: 'question', faq: faqTopic(raw) ?? 'docs' };
    if (Object.keys(docs).length) return { ...base, intent: 'doc', docs };
    if (COUNT.test(low) && PARTIAL.test(low)) return { ...base, intent: 'partial' };
    // "છે" and "है" say "I have them", but not in "ફી કેટલી છે?", "ડેટા સુરક્ષિત છે?" or "फीस कितनी है?".
    const topic = faqTopic(raw);
    if (!negated && !asksInWords(raw) && (!topic || topic === 'docs') && toks.some((tk) => DOC_YES.has(tk))) return { ...base, intent: 'yes' };
  }

  if (has(low, REPEAT) && toks.length <= 4) return { ...base, intent: 'repeat' };
  if (has(low, SLOW) && toks.length <= 5) return { ...base, intent: 'slow' };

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
    if (ctx.step === 'REVIEW' && has(low, PRINT)) return { ...base, intent: 'print' };
    if (tokNo && !tokYes) return { ...base, intent: 'no' };
    if (tokYes && !tokNo) return { ...base, intent: 'yes' };
  }

  if (has(low, SPELL) && toks.length <= 4) return { ...base, intent: 'spell' };

  if (has(low, CHANGE) || toks.some((tk) => CHANGE_EN.includes(tk))) {
    const field = fieldByWords(ctx.skill, low);
    return field ? { ...base, intent: 'change', field } : { ...base, intent: 'change' };
  }

  if (has(low, WHY)) return { ...base, intent: 'why' };
  if (has(low, WHAT)) return { ...base, intent: 'what' };
  // Where an answer is expected the words decide, not a "?" (speech recognisers add one to a rising tone: "Aarav Patel?").
  // A "?" counts there only with words about a prepared answer that no name or purpose would hold ("મારો ડેટા સુરક્ષિત છે?").
  const topicAsked = ctx.step === 'FIELDS' && /[?？]/.test(raw) && FIELD_SAFE_TOPICS.has(faqTopic(raw) ?? '');
  if (!nameOnly && (ctx.inField || ctx.expectYesNo ? asksInWords(raw) || topicAsked : looksLikeQuestion(raw))) {
    const topic = faqTopic(raw);
    if (topic) return { ...base, intent: 'question', faq: topic };
    // "isme kya likhu?", "kya?": about the question on screen, so its help answers it. Never kept as the value.
    if (ctx.inField && toks.length <= 4) return { ...base, intent: 'what' };
    return { ...base, intent: 'question', faq: 'unknown' };
  }
  if (ctx.inField && has(low, SKIP)) return { ...base, intent: 'skip' };
  if (has(low, DONT_HAVE)) return { ...base, intent: 'dont_have' };
  if (has(low, BACK) && toks.length <= 4) return { ...base, intent: 'back' };

  if (ctx.inField) return { ...base, intent: 'value' };
  if (ctx.expectYesNo) return { ...base, intent: 'unknown' };
  return { ...base, intent: 'unknown' };
}


/** Words that may sit around a plain yes or no without adding anything: "yes sir", "haan ji", "હા બરાબર છે", "no, that's wrong". */
const YES_NO_FILLER = new Set([
  'ji', 'sir', 'madam', 'please', 'it', 'is', "it's", 'its', 'that', "that's", 'thats', 'this', 'very', 'good', 'true', 'not', "isn't", 'isnt',
  'hai', 'he', 'che', 'chhe', 'ekdum', 'sab',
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
    if (YES.has(tk) || NO.has(tk) || SOFT_YES.has(tk) || TURNED_BY_NO.has(tk) || NEG.has(tk) || WRONG_WORDS.includes(tk) || (docs && DOC_YES.has(tk))) polar = true;
    else if (!YES_NO_FILLER.has(tk)) return false;
  }
  return polar;
}

/**
 * True when the sentence holds a yes or no word at all ("haan", "ના", "not", "nathi"; soft words such as "theek" do not
 * count, as at a rule question). A model's yes or no to a rule question is used only then: "my son was born in Surat"
 * is not an answer to "is the birth registered in Ahmedabad?", whatever a model makes of it.
 */
export function hearsYesNo(text: string): boolean {
  const low = text.toLowerCase().normalize('NFC');
  return tokenize(text).some((tk) => YES.has(tk) || TURNERS.has(tk)) || has(low, ['નહીં હોય', 'नहीं है']);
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
      return tk && !YES.has(tk) && !NO.has(tk) && !NEG.has(tk);
    })
    .join(' ');
}
