import type { Interp, Skill } from '../types';
import { paperKind } from '../skills';
import { asksInWords } from '../asking';
import { faqTopic } from '../faq';
import { papersHeard } from '../heard';
import { allKinds, formAlts, kindsHeard } from '../papers';
import { lower, tokenize, has, saysAny, without } from './text';
import { asksQuestion } from './questions';
import { YES_TOKENS, DOC_YES_TOKENS, NEGATION_TOKENS, TURNER_TOKENS, YES_NO_FILLER_TOKENS, saysNot, hearsYesNo, SOFT_YES_TOKENS } from './yesno';
import type { IntentCtx } from './index';

/*
 * What a sentence says about the form's papers: which are had or missing (docsFromText, clause by clause), "all of them",
 * "only some", "that's all", "what if I don't have it?", and something brought in place of a paper.
 *
 * Papers are found by their names in the pack (papersHeard in lib/heard.ts, kindsHeard in lib/papers.ts). The _TERMS lists
 * use saysAny (Latin as whole words, Gujarati and Devanagari anywhere); the _TOKENS sets hold whole words.
 */

/** Where one clause ends and the next begins: punctuation, "but", "and", "except", "પણ", "और", "सिवाय". */
const CLAUSE_SPLIT_PATTERN = /[,;.]|\b(?:but|and|also|while|except)\b|(?:પણ|અને|સિવાય|બાકી|લેકિન|लेकिन|और|सिवाय|बाकी|मगर)/giu;

/** Words that point back to the paper just named: "it", "that one", "એ", "તે", "वो", "वह". */
const BACK_REF_TOKENS = new Set(['it', 'that', 'this', 'one', 'them', 'those', 'e', 'te', 'ae', 'woh', 'vo', 'wo', 'वो', 'वह', 'यह', 'ये', 'वे', 'એ', 'તે', 'એય']);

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

/** "Is it needed?": with a paper's name and no "have" or "not", the sentence asks about the paper. */
export const NEED_PHRASES = ['need', 'required', 'chahiye', 'chaiye', 'joie', 'joiye', 'jaruri', 'zaroori', 'चाहिए', 'ज़रूरी', 'जरूरी', 'જોઈએ', 'જોઇએ', 'જરૂરી'];

/** Words that say the person has something: "I have", "got", "છે", "है", "mere paas", "મારી પાસે". */
const HAVE_TOKENS = new Set(['have', 'got', 'having', 'ive', "i've", 'chhe', 'che', 'hai', 'hain', 'paas', 'pase', 'है', 'हैं', 'पास', 'છે', 'ચે', 'પાસે']);

/**
 * True when the sentence holds a have word. Beside "all" it makes "all" said as had ("I have all of them", "બધા છે", "सब
 * है"), not "all of them" as an answer to "which are missing?".
 */
export function saysHave(text: string): boolean {
  return tokenize(text).some((tk) => HAVE_TOKENS.has(tk));
}

/** "Found it", "मिल गया", "મળી ગયું": a paper said to be missing turned up. */
const FOUND_PHRASES = ['found', 'mil gaya', 'mil gayi', 'mil gai', 'mali gayu', 'mali gyu', 'मिल गया', 'मिल गई', 'मिल गयी', 'મળી ગયું', 'મળી ગયો', 'મળી ગઈ', 'મળ્યું'];

/** "I have it", "found it", "मेरे पास है", "મળી ગયું": the paper is there after all. Never with a "not". */
export function saysHaveIt(text: string): boolean {
  return (saysHave(text) || has(lower(text), FOUND_PHRASES)) && !saysNot(text);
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

/** "For both", "બંને માટે", "दोनों के लिए": a kind of paper meant for every paper that takes it. */
export function saysBoth(text: string): boolean {
  const low = lower(text);
  return saysAny(low, tokenize(text), BOTH_TERMS);
}

/* ---- only some of the papers ---- */

/**
 * One to three as words, for "only two". Sibling number tables: COUNTS in lib/corrections.ts, WORD_DIGITS in
 * lib/parsers.ts, the tables of lib/numwords.ts, and PAPER_COUNT_TOKENS below.
 */
const COUNT_TOKENS: Record<string, number> = { one: 1, two: 2, three: 3, ek: 1, do: 2, teen: 3, be: 2, 'एक': 1, 'दो': 2, 'तीन': 3, 'એક': 1, 'બે': 2, 'ત્રણ': 3 };
/** "Only", "just", "bas", "ફક્ત", "सिर्फ". */
const ONLY_TOKENS = new Set(['only', 'just', 'hi', 'j', 'bas', 'sirf', 'fakt', 'ही', 'बस', 'सिर्फ', 'सिर्फ़', 'केवल', 'જ', 'ફક્ત', 'માત્ર']);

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

/**
 * A count, and "only" or "out of" ("only two", "3 માંથી 2", "तीन में से दो"): some of the papers. Found anywhere in the
 * sentence, with no limit on its length, so not the same test as onlySome.
 */
export const PAPER_COUNT_PATTERN = /(\d|\bone\b|\btwo\b|\bthree\b|એક|બે|ત્રણ|एक|दो|तीन)/u;
export const PARTIAL_PATTERN = /(out of|માંથી|में से|mathi|\bonly\b|ફક્ત|માત્ર|सिर्फ|सिर्फ़|केवल)/u;

/** "Except", "but", "સિવાય", "बाकी", "अलावा": the sentence leaves some paper out. */
export const SAVE_FOR_PATTERN = /\b(?:except|but|besides|apart from|other than|siway|sivay|siva|sivaay|chhodke|chodke|chhod ke|baki|baaki)\b|સિવાય|બાકી|છોડીને|सिवाय|सिवा|अलावा|छोड़कर|छोड़ के|बाकी/iu;

/**
 * "Yes, I have all of them", "I have all the papers", "હા, બધા છે", "सब हैं": every paper is there. Never with a "not"
 * ("I don't have any of them"), an "only" with a count ("only two of them") or a paper left out ("all except Aadhaar").
 */
export function saysHaveAll(text: string, papers = Infinity): boolean {
  return saysAll(text) && saysHave(text) && !saysNot(text) && !onlySome(text, papers) && !SAVE_FOR_PATTERN.test(text.normalize('NFC'));
}

/* ---- "yes, I have them all", or something had that is not one of the papers ---- */

/** Words that say something is had, not only that it is (है, છે): "I have", "got", "मेरे पास", "મારી પાસે". */
const POSSESS_TOKENS = new Set(['have', 'got', 'having', 'ive', "i've", 'has', 'paas', 'pase', 'पास', 'પાસે']);
/** Numbers that count the papers: "all three are there", "ત્રણેય છે", "तीनों हैं". */
const PAPER_COUNT_TOKENS = new Set([
  'two', 'three', 'four', 'five', 'both', 'teen', 'teeno', 'teenon', 'tino', 'char', 'charo', 'dono', 'donon', 'tran', 'trane', 'traney', 'bane', 'banne',
  'दो', 'तीन', 'चार', 'पांच', 'दोनों', 'दोनो', 'तीनों', 'चारों', 'બે', 'ત્રણ', 'ચાર', 'પાંચ', 'બંને', 'બન્ને', 'ત્રણેય', 'ત્રણે', 'ચારેય',
]);

/** "Document", "કાગળ", "कागज़": a paper in general. */
const PAPER_TERMS = ['document', 'documents', 'paper', 'papers', 'proof', 'kagal', 'kagaz', 'kagad', 'dastavej', 'purava', 'puravo', 'कागज', 'दस्तावेज', 'प्रमाण', 'કાગળ', 'દસ્તાવેજ', 'પુરાવો', 'પુરાવા', 'ડોક્યુમેન્ટ'];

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
export const THEM_TOKENS = new Set(['them', 'these', 'those']);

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

/* ---- done naming papers ---- */

/** "That's all", "all done", "bas", "બસ આટલું", "बस इतना": done naming papers, never "all of them". */
const DONE_SENTENCES = new Set([
  "that's all", 'that is all', 'thats all', 'all done', "that's it", 'thats it', 'that is it',
  'bas', 'bas itna', 'bas itna hi', 'itna hi', 'bas yahi', 'bas aatlu', 'bas atlu', 'bas aatlu j', 'aatlu j',
  'बस', 'बस इतना', 'बस इतना ही', 'इतना ही', 'बस यही', 'બસ', 'બસ આટલું', 'બસ આટલું જ', 'આટલું જ', 'બસ આટલા', 'આટલા જ',
]);
/** A yes before the closer: "yes, bas", "હા, બસ આટલું જ". */
const DONE_LEAD_PATTERN = /^(?:(?:yes|yeah|ok|okay|haan|han|ha|hmm|ji|हाँ|हां|जी|હા|હાં|જી)[\s,]+)+/u;
/** "That's all" or "all done" inside a longer English sentence, not "that's all of them" or "all the papers". */
const DONE_IN_PATTERN = /(?:^|[\s,.!])(?:that'?s all|that is all|all done)(?=$|[\s,.!?])(?!\s+(?:of|the|my|three|two|papers?)\b)/u;
/** A "not" that undoes the closer: "that's not all", "all done nahi". */
const DONE_NOT_PATTERN = /(?:^|\s)(?:not|no|nahi|nahin|nathi|isn'?t|aren'?t)(?=$|[\s,.!?])|नहीं|નથી/u;
/**
 * A thank-you after the closer ("that's all, thanks", "बस, धन्यवाद", "બસ આટલું જ, આભાર"): still a closer. Sibling thank-you
 * lists: YES_NO_FILLER_TOKENS in ./yesno.ts, THANKS in lib/checkin.ts, NAME_FILLERS and THANKS_TAIL in lib/parsers.ts.
 */
const DONE_TAIL_PATTERN = /(?:[\s,]+(?:thanks|thank you|thankyou|thanks a lot|dhanyavad|dhanyavaad|shukriya|aabhar|abhar|धन्यवाद|शुक्रिया|આભાર))+$/u;

/** The whole answer is a closer ("that's all", "yes, bas", "બસ આટલું જ"), perhaps after a yes or before a thank-you: the person is done. */
export function saysDone(text: string): boolean {
  const low = lower(text).replace(/[’‘`]/g, "'").replace(/[.!?।,]+$/u, '').replace(/\s+/g, ' ').trim();
  if (DONE_SENTENCES.has(low.replace(DONE_LEAD_PATTERN, '').replace(DONE_TAIL_PATTERN, '').replace(/[.!?।,]+$/u, '').trim())) return true;
  // Longer English ways of saying it ("thank you, that is all", "that's all, thank you so much"), never with a "not".
  return DONE_IN_PATTERN.test(low) && !DONE_NOT_PATTERN.test(low);
}

/* ---- "what if I don't have it?" ---- */

/** Words that say "if … not" on their own: "न हो तो", "ન હોય તો", "nahi hai to". */
const IF_NOT_TERMS = [
  'na ho to', 'nahi ho to', 'nahi hai to', 'nahin hai to', 'nai hai to', 'na hoy to', 'nathi to', 'nahi hoy to',
  'न हो तो', 'ना हो तो', 'नहीं हो तो', 'नहीं है तो', 'न हुआ तो', 'नहीं हुआ तो', 'न हों तो', 'नहीं हैं तो',
  'ન હોય તો', 'ના હોય તો', 'નહીં હોય તો', 'નહિ હોય તો', 'નથી તો',
];
/** "If": with a "not", a question about lacking a paper. */
const IF_TERMS = ['what if', 'if i', 'if we', 'if there', 'if no', 'in case', 'suppose', 'agar', 'yadi', 'अगर', 'यदि'];
/** "Lost", "missing": "what if I lost it?" asks what to do about a lost paper (its own answer), not what can be brought instead. */
const LOST_TOKENS = new Set(['lost', 'missing', 'खो', 'खोया', 'खोई', 'ખોવાઈ', 'ખોવાય']);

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

/* ---- something brought instead of a paper (docs/papers-sources.md) ---- */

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

/** "Instead", "in place of", "બદલે", "की जगह": something brought in place of a paper (not "any other option?"). */
export function saysInstead(text: string): boolean {
  const low = lower(text);
  return saysAny(low, tokenize(text), INSTEAD_TERMS);
}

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
export function altSaid(skill: Skill, raw: string, ctx: IntentCtx): Interp | null {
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
