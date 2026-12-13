import type { Lang } from '../types';
import { asksInWords } from '../asking';
import { lower, tokenize, has, wordHit, saysAny, phraseToks, holdsPhrase } from './text';
import { askKind } from './questions';
import { CHANGE_PHRASES, CHANGE_TOKENS } from './fields';

/*
 * Commands and handoffs: repeat, slowly, back, skip, spell, start again, a language asked for, the desk helper, "I said
 * it wrong" at a rule question, and a language Mitra does not speak. pureCommand is a fast path in lib/turn/route.ts: a sentence
 * that is only a command needs no model call.
 */

/*
 * Repeat, slowly and back. As commands (commandIn) they are matched as whole words in a row (holdsPhrase, unlike other
 * _PHRASES lists), never inside a word: ધીરેન, धीरेंद्र and ફરીદા are names, not "slowly" or "again", and "Backer" is not
 * "back". commandWords and takesBackAnswer find them anywhere in the sentence.
 */
const REPEAT_PHRASES = ['repeat', 'again', 'once more', 'phir se', 'fir se', 'phirse', 'firse', 'dobara', 'dubara', 'fari', 'farithi', 'दोबारा', 'दुबारा', 'फिर से', 'फ़िर से', 'फिरसे', 'ફરી', 'ફરીથી', 'ફરીવાર'];
const SLOW_PHRASES = ['slow', 'slowly', 'slower', 'dheere', 'dhire', 'dheeme', 'dhime', 'धीरे', 'ધીમે', 'ધીમેથી', 'ધીરે', 'ધીરેથી'];
const BACK_PHRASES = ['go back', 'previous', 'back', 'peeche', 'piche', 'pichhe', 'peechhe', 'wapas', 'vapas', 'pachal', 'pachhal', 'paachal', 'पीछे', 'वापस', 'પાછળ', 'પાછા'];
/** Words that go with a command without adding anything to it: "please say it again", "થોડું ધીમે બોલો", "पीछे जाओ". */
const COMMAND_COMPANION_TOKENS = new Set([
  'please', 'pls', 'say', 'speak', 'tell', 'it', 'that', 'the', 'question', 'once', 'more', 'go', 'one', 'step', 'can', 'could', 'you', 'a', 'bit', 'little', 'sir', 'madam', 'ji',
  'bolo', 'boliye', 'bolie', 'kaho', 'kahiye', 'batao', 'bataiye', 'jao', 'jaiye', 'chalo', 'thoda', 'zara', 'jara', 'karo', 'kijiye', 'se', 'ek', 'baar', 'bar', 'vaar', 'var',
  'बोलो', 'बोलिए', 'बोलिये', 'बोलें', 'कहो', 'कहिए', 'कहिये', 'बताओ', 'बताइए', 'जाओ', 'जाइए', 'चलो', 'थोड़ा', 'ज़रा', 'जरा', 'प्लीज', 'जी', 'सवाल', 'से', 'करो', 'कीजिए', 'एक', 'बार',
  'બોલો', 'બોલશો', 'બોલજો', 'કહો', 'કહેશો', 'કહેજો', 'જાઓ', 'જાવ', 'ચાલો', 'થોડું', 'થોડા', 'જરા', 'પ્લીઝ', 'જી', 'સવાલ', 'પ્રશ્ન', 'કરો', 'એક', 'વાર', 'વખત',
]);

/** Each command, its words as runs of whole words, and the most words a sentence giving it may have. */
const COMMANDS: { intent: 'repeat' | 'slow' | 'back'; phrases: string[][]; max: number }[] = [
  { intent: 'repeat', phrases: phraseToks(REPEAT_PHRASES), max: 4 },
  { intent: 'slow', phrases: phraseToks(SLOW_PHRASES), max: 5 },
  { intent: 'back', phrases: phraseToks(BACK_PHRASES), max: 4 },
];
/** Every word of the three commands. */
const COMMAND_TOKENS = new Set(COMMANDS.flatMap((c) => c.phrases.flat()));

/** True when every word is a command word or a word that goes with one. */
export const onlyCommandWords = (toks: string[]): boolean => toks.length > 0 && toks.every((tk) => COMMAND_TOKENS.has(tk) || COMMAND_COMPANION_TOKENS.has(tk));

/**
 * Which command a short sentence gives (repeat, slowly or back), matched as whole words, within each command's word limit.
 * Where a name is asked for or read back, a command word beside any other word ("ધીરે Patel") may be part of the name, so it
 * counts only when the rest are words that go with a command ("ધીમે બોલો", "please repeat").
 */
export function commandIn(toks: string[], nameField = false): 'repeat' | 'slow' | 'back' | null {
  const c = COMMANDS.find((x) => toks.length <= x.max && holdsPhrase(toks, x.phrases));
  if (!c) return null;
  return nameField && !onlyCommandWords(toks) ? null : c.intent;
}

/**
 * The command the sentence gives when it holds nothing but a command and the words that go with one: "repeat", "please say
 * it again", "थोड़ा धीरे बोलिए", "પાછળ જાઓ". Null for anything with other content ("ધીરેન પટેલ", "go back to the name").
 * These are the commands the app answers with no model call (lib/turn/route.ts).
 */
export function pureCommand(text: string): 'repeat' | 'slow' | 'back' | null {
  const toks = tokenize(text);
  return onlyCommandWords(toks) ? commandIn(toks) : null;
}

/** "Skip", found anywhere in the sentence. */
export const SKIP_PHRASES = ['skip', 'छोड़', 'छोड़ो', 'છોડો', 'છોડી દો'];

/** "Spell", "letters": spelling a value out, found anywhere in the sentence. */
export const SPELL_PHRASES = ['spell', 'spelling', 'letters', 'स्पेल', 'स्पेलिंग', 'अक्षर', 'સ્પેલ', 'સ્પેલિંગ', 'અક્ષર'];
/** "Print", found anywhere in the sentence. */
const PRINT_PHRASES = ['print', 'प्रिंट', 'पिंट', 'છાપો', 'છાપ'];

/** "Start again": never a "repeat", though both say "again" (फिर से, ફરી). */
export const RESTART_PHRASES = [
  'start again', 'start over', 'restart', 'new applicant', 'from the beginning', 'fir se shuru', 'phir se shuru', 'firse shuru', 'shuru se', 'fari sharu',
  'फिर से शुरू', 'फिरसे शुरू', 'शुरू से', 'नए सिरे', 'ફરી શરૂ', 'ફરીથી શરૂ', 'શરૂઆતથી', 'નવેસરથી',
];

/** Requests that may be put as questions: "can you repeat?", "can I change the name?", "could you go back?". */
export function commandWords(low: string, toks: string[]): boolean {
  return [CHANGE_PHRASES, BACK_PHRASES, PRINT_PHRASES, SPELL_PHRASES, SKIP_PHRASES, REPEAT_PHRASES, SLOW_PHRASES].some((w) => has(low, w)) || toks.some((tk) => CHANGE_TOKENS.includes(tk));
}

/** Each language's name in all three scripts and as typed in Latin letters ("गुजराती में बोलो", "અંગ્રેજીમાં", "Gujarati mein"). */
const LANG_NAME_PHRASES: Record<Lang, string[]> = {
  gu: ['gujarati', 'gujrati', 'gujarathi', 'gujraati', 'गुजराती', 'गुजराथी', 'गुजरती', 'ગુજરાતી', 'ગુજરાતિ'],
  hi: ['hindi', 'hindee', 'हिन्दी', 'हिंदी', 'હિન્દી', 'હિંદી'],
  en: ['english', 'inglish', 'angrezi', 'angreji', 'angrezee', 'अंग्रेजी', 'अंग्रेज़ी', 'इंग्लिश', 'इंगलिश', 'અંગ્રેજી', 'ઇંગ્લિશ', 'ઈંગ્લિશ', 'ઇંગ્લીશ'],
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
export function langAsked(low: string, toks: string[]): Lang | null {
  const l = (['gu', 'hi', 'en'] as Lang[]).find((x) => LANG_NAME_PHRASES[x].some((w) => low.includes(w)));
  if (!l) return null;
  return toks.length <= 4 || (toks.length <= 9 && saysAny(low, toks, LANG_TALK_TERMS)) ? l : null;
}

/* ---- handoffs: the desk helper, "I said it wrong", languages Mitra does not speak ---- */

/** Words for a person (helper, employee): asking for one is always a request for the desk helper. */
const HELPER_TERMS = {
  latin: ['helper', 'employee', 'clerk', 'human', 'karmachari', 'sahayak'],
  indic: ['सहायक', 'कर्मचारी', 'हेल्पर', 'સહાયક', 'કર્મચારી', 'હેલ્પર'],
};
/** Plain "help": a request for the desk helper unless the sentence is a question about the form ("help, what is this?"). */
export const HELP_TERMS = {
  latin: ['help', 'madad', 'madat', 'assist', 'assistance'],
  indic: ['मदद', 'सहायता', 'મદદ', 'સહાય'],
};
/** Explicit requests for a person, found anywhere in the sentence. */
const HELP_PHRASES = ['talk to someone', 'call someone', 'real person', 'koi aao', 'koi bulao'];
/** "Call" words: with a helper word they make an explicit request, even where an answer is expected. */
export const CALL_TERMS = { latin: ['call', 'bulao', 'bulaiye', 'bulana', 'bolavo', 'bolavi', 'bolao'], indic: ['बुला', 'બોલાવ'] };
/** Help words, as whole words. */
const HELP_TOKENS = new Set(['help', 'madad', 'madat', 'assist', 'assistance', 'helper', 'मदद', 'सहायता', 'हेल्पर', 'મદદ', 'સહાય', 'હેલ્પર']);
/** Words that carry no answer beside a help word: "please", "I need", "karo", "chahiye". */
const HELP_FILLER_TOKENS = new Set([
  'please', 'pls', 'plz', 'i', 'need', 'want', 'me', 'some', 'now', 'sir', 'madam', 'ji', 'mujhe', 'muje', 'mane', 'karo', 'kariye', 'kijiye',
  'chahiye', 'chaiye', 'joie', 'joiye', 'koi', 'karjo', 'jarur', 'zarurat',
  'मुझे', 'करो', 'कीजिए', 'करें', 'चाहिए', 'कोई', 'है', 'जी', 'ज़रूरत', 'जरूरत', 'प्लीज',
  'મને', 'કરો', 'કરજો', 'જોઈએ', 'છે', 'કોઈ', 'જરૂર', 'પ્લીઝ',
]);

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

/** "I said it wrong" at a rule question: go back to that question. A bare "wrong" stays a "no". */
const SAID_WRONG_PHRASES = [
  'said it wrong', 'said wrong', 'wrong answer', 'mistake', 'galat bola', 'galat bol', 'galat kaha', 'galti', 'khotu bolyo', 'khotu kahyu',
  'गलत बोल', 'गलत कहा', 'गलती', 'भूल से',
  'ખોટું બોલ', 'ખોટુ બોલ', 'ખોટું કહ', 'ખોટુ કહ', 'ભૂલ',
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

/** A letter of a script Mitra speaks: Gujarati, Devanagari or Latin. */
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
