/**
 * Routing one turn: hides private numbers, labels the sentence with the offline rules (lib/intents.ts), and decides whether
 * code answers it at once (the fast path, routeTurn) or the model is needed, with a reason code for the turn log.
 * Entry points: prepareTurn() for each sentence, stepCode() for where the conversation is.
 */
import type { Interp, Session } from '../types';
import { currentField, expectsYesNo, skillOf } from '../engine';
import { localInterpret, plainYesNo, pureCommand, sendCheck } from '../intents';
import { monthFromToken, normalizeDigits, parseByType, WORD_DIGITS } from '../parsers';
import { keypadOnly, maskPrivateNumbers } from '../privacy';
import { isCheckIn } from '../faq';
import { isNumberWord } from '../numwords';
import { notUnderstood } from '../checkin';

/** Where the words came from. Keypad and taps (yes/no buttons, the date picker, the print button) never need a model. */
export type TurnSource = 'voice' | 'typed' | 'keypad' | 'tap';

export interface PreparedTurn {
  /** The sentence after private numbers were hidden: what is shown, sent and kept. */
  text: string;
  masked: boolean;
  /** A private number typed on the keypad for a keypad-only field: never shown, sent or masked. */
  privateEntry: boolean;
  source: TurnSource;
  /** How sure the speech recogniser was, when it said (browser recognition does; Sarvam's REST answer does not). */
  heardConfidence?: number;
  /** The offline rules' label: used on the fast path, and whenever the model is off, slow, failing or unsure. */
  local: Interp;
  /** True when code answers this turn with no model call. */
  fast: boolean;
  /** Which fast-path rule answered, or why the model is needed (a code, never text). */
  reason: FastReason | ModelReason;
}

/**
 * Why a turn was answered the way it was, kept in the turn log with `via`. Codes only, never text.
 * - fast: the fast-path rule that answered, with no model call
 * - llm: why the model was asked (its label was used)
 * - local: why the offline rules decided a turn the model was needed for
 */
export type FastReason = 'tap' | 'keypad' | 'yes_no' | 'lang' | 'other_lang' | 'helper' | 'repeat' | 'slow' | 'back' | 'restart' | 'print' | 'value' | 'paper_list' | 'checkin';
export type ModelReason =
  | 'request' | 'name' | 'free_text' | 'amount' | 'value_plus' | 'yes_no_plus' | 'not_yes_no' | 'question' | 'papers'
  | 'change' | 'dont_have' | 'command_plus' | 'lang_plus' | 'print_plus' | 'unclear';
export type FallbackReason = 'no_model' | 'masked' | 'timeout' | 'error' | 'http' | 'bad_reply' | 'unknown' | 'unsure' | 'unfit' | 'skipped';
export type TurnReason = FastReason | ModelReason | FallbackReason;

export interface Route {
  fast: boolean;
  reason: FastReason | ModelReason;
}

const tokensOf = (text: string): string[] => text.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);

/** Field types whose values code recognises outright: registration numbers, digit strings and dates (amounts: see bareAmount). */
const BARE_TYPES = new Set(['regno', 'digits', 'date']);
const LETTER_WORDS = new Set(['bi', 'bee', 'બી', 'बी']);
const NUMBER_HELPERS = new Set(['st', 'nd', 'rd', 'th', 'double', 'triple', 'ડબલ', 'ટ્રિપલ', 'डबल', 'ट्रिपल']);
/**
 * Words that may stand beside a clean value without adding anything to it: "my number is …", "date of birth 15 August 2019",
 * "૧૫ ઓગસ્ટ ૨૦૧૯ છે". Any other word ("…, and his name is Aarav", "not the 15th") sends the sentence to the model.
 */
const VALUE_FILLER = new Set([
  'my', 'the', 'is', 'it', 'its', "it's", 'this', 'number', 'date', 'of', 'birth', 'born', 'on', 'was', 'registration', 'reg', 'tenement', 'deed', 'dob',
  'his', 'her', 'he', 'she', 'sir', 'madam', 'please', 'ji', 'mera', 'meri', 'hai', 'tha', 'thi', 'ki', 'ka', 'ko', 'che', 'chhe', 'maro', 'mari', 'tarikh', 'janam',
  'મારો', 'મારી', 'મારું', 'નંબર', 'તારીખ', 'જન્મ', 'જન્મતારીખ', 'છે', 'હતો', 'હતી', 'હતું', 'નોંધણી', 'જી', 'તેનો', 'તેની', 'એનો', 'એની', 'ની', 'નો', 'નું',
  'मेरा', 'मेरी', 'नंबर', 'तारीख', 'जन्म', 'है', 'था', 'थी', 'को', 'की', 'का', 'के', 'पंजीकरण', 'जी', 'उसका', 'उसकी', 'इसका', 'यह',
]);
/** For amounts, also: rupees and the words of the question ("my yearly income is ₹ 1,20,000"). */
const AMOUNT_FILLER = new Set([
  'rs', 'rupees', 'rupee', 'rupaye', 'rupiya', 'rupiye', 'inr', 'income', 'yearly', 'annual', 'per', 'year', 'salary', 'total', 'salana', 'saal', 'aavak',
  'રૂપિયા', 'રૂ', 'આવક', 'વાર્ષિક', 'વર્ષની', 'रुपये', 'रुपए', 'रुपया', 'रु', 'आय', 'सालाना', 'वार्षिक', 'कमाई',
]);
const AMOUNT_UNITS = new Set(['lakh', 'lakhs', 'lac', 'lacs', 'thousand', 'hazar', 'hazaar', 'crore', 'લાખ', 'હજાર', 'કરોડ', 'लाख', 'हजार', 'हज़ार', 'करोड़']);

/** The words of the sentence that are not part of a number (in digits or words), a date or a registration number. */
function wordsBesideValue(text: string): string[] {
  const toks = normalizeDigits(text)
    .replace(/(\p{L})(?=\d)/gu, '$1 ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .split(/[^\p{L}\p{N}\p{M}']+/u)
    .filter(Boolean);
  return toks.filter((tk) => {
    const low = tk.toLowerCase();
    if (/^\d+$/.test(tk) || /^[a-z]$/i.test(tk)) return false;
    if (WORD_DIGITS[low] !== undefined || WORD_DIGITS[tk] !== undefined || LETTER_WORDS.has(low) || NUMBER_HELPERS.has(low) || isNumberWord(tk)) return false;
    return monthFromToken(tk) === 0;
  }).map((tk) => tk.toLowerCase());
}

/**
 * An amount written in digits, perhaps with lakh or thousand after a number and the word rupees: "1,20,000", "₹ 1.2 lakh",
 * "1 lakh 20 thousand". Amounts said in words ("સાડા ત્રણ લાખ", "पच्चीस हजार") and two numbers side by side go to the model:
 * the offline amount reader gets those wrong.
 */
function bareAmount(text: string): boolean {
  const toks = normalizeDigits(text).toLowerCase().replace(/(\d),(?=\d)/g, '$1').split(/[^\p{L}\p{N}\p{M}.']+/u).map((tk) => tk.replace(/^\.+|\.+$/g, '')).filter(Boolean);
  let digits = 0;
  let prev: 'num' | 'unit' | 'word' | '' = '';
  for (const tk of toks) {
    if (/^\d+(\.\d+)?$/.test(tk)) {
      if (prev === 'num') return false;
      digits++;
      prev = 'num';
    } else if (AMOUNT_UNITS.has(tk)) {
      if (prev !== 'num') return false;
      prev = 'unit';
    } else if (AMOUNT_FILLER.has(tk) || VALUE_FILLER.has(tk)) prev = 'word';
    else return false;
  }
  return digits > 0;
}

/**
 * A clean value for the current field that its parser accepts as it is, with nothing else said: a registration number,
 * digit string or date ("B 2019 04821", "15 August 2019", "૧૫/૦૮/૨૦૧૯ છે"), or an amount in digits. A sentence with any
 * other word in it ("she was born on the 15th, her name is Aarav") goes to the model, which also hears the other values.
 */
function bareValue(s: Session, text: string): boolean {
  const f = currentField(s);
  if (s.step !== 'FIELDS' || s.blocked || !f || !parseByType(f.type, text)) return false;
  if (f.type === 'amount') return bareAmount(text);
  return BARE_TYPES.has(f.type) && wordsBesideValue(text).every((w) => VALUE_FILLER.has(w));
}

/** Words that may stand beside paper names typed as a list: "Aadhaar card and PAN", "આધાર કાર્ડ". */
const PAPER_LIST_FILLER = new Set(['and', 'the', 'card', 'cards', 'aur', 'ane', 'और', 'અને', 'કાર્ડ', 'कार्ड']);

/**
 * Paper names typed and nothing else, asked which papers are missing ("Aadhaar card", "aadhaar, pan"): the offline rules
 * read a bare list the way the model does, so it is answered at once. Only typed (a heard list may be cut short or misheard,
 * and stays with the model), only at "which ones don't you have?", and never with "not", "instead", a "?" or any other word.
 */
function barePapers(s: Session, text: string, local: Interp): boolean {
  const sk = skillOf(s);
  if (!sk || s.step !== 'DOCS' || s.docMode !== 'which' || s.altAsk || s.blocked) return false;
  if (local.intent !== 'doc' || local.alt || local.extra || !local.docs || !Object.values(local.docs).every(Boolean)) return false;
  // "aadhaar?" asks about the paper; it does not say it is missing.
  if (/[?？]/.test(text)) return false;
  let rest = text.toLowerCase().normalize('NFC');
  for (const d of sk.documents) for (const a of [...d.aliases].sort((x, y) => y.length - x.length)) rest = rest.split(a.toLowerCase()).join(' ');
  return tokensOf(rest).every((tk) => PAPER_LIST_FILLER.has(tk));
}

/** Words that may go with a language name: "Hindi mein bolo", "ગુજરાતીમાં", "speak in English please". */
const LANG_COMPANIONS = new Set([
  'in', 'speak', 'talk', 'please', 'language', 'switch', 'to', 'mein', 'me', 'main', 'ma', 'maa', 'bolo', 'boliye', 'baat', 'karo', 'kijiye', 'ji', 'bhasha', 'chalega',
  'में', 'बोलो', 'बोलिए', 'बात', 'करो', 'कीजिए', 'करें', 'भाषा', 'जी', 'માં', 'બોલો', 'વાત', 'કરો', 'ભાષા', 'જી',
]);
/** Only a language name, perhaps with "in" or "speak": a sentence that mentions one ("English medium school") is not a switch. */
const bareLanguage = (text: string): boolean => tokensOf(text).filter((tk) => !LANG_COMPANIONS.has(tk)).length === 1;

/** Why a value or an unplaceable sentence needs the model, by what is being asked. */
function valueReason(s: Session): ModelReason {
  if (s.step === 'WELCOME' || s.step === 'REQUEST') return 'request';
  const f = s.step === 'FIELDS' ? currentField(s) : null;
  if (!f) return 'unclear';
  if (f.type === 'person_name') return 'name';
  if (f.type === 'text') return 'free_text';
  if (f.type === 'amount') return 'amount';
  return 'value_plus';
}

/**
 * The fast path: turns code answers at once, with no model call, and the reason; everything else goes to the
 * model when one is set, with the reason it is needed. Fast:
 * - keypad entries and taps (yes/no buttons, date picker, print button); the name boxes, chips and tiles call the engine directly
 * - a plain yes or no where one is expected ("haan ji", "ના", "no, that's wrong"; not "no, it is Aarav")
 * - a bare language name ("Hindi", "ગુજરાતીમાં"), a language Mitra does not speak, a request for the desk helper
 * - a command and nothing else: repeat, slowly, back ("please say it again", "ધીમે બોલો"; not "ધીરેન પટેલ"), start again;
 *   "I didn't understand" ("samajh nahi aaya", "સમજાયું નહીં") is a repeat
 * - send (or print) at the review, said plainly and nothing else ("send it", "done", "no changes, submit"; not "done?",
 *   "don't send it yet" or "send me a copy")
 * - a registration number, digit string, date or amount in digits that the field's parser accepts, with nothing else said
 * - typed only: paper names and nothing else, asked which papers are missing (see barePapers)
 * - a check-in and nothing else, at any step: "can you hear me?", "are you there?", "thank you", "ek minute" (lib/checkin.ts)
 */
export function routeTurn(s: Session, text: string, local: Interp, source: TurnSource): Route {
  const fast = (reason: FastReason): Route => ({ fast: true, reason });
  const model = (reason: ModelReason): Route => ({ fast: false, reason });
  if (source === 'keypad') return fast('keypad');
  if (source === 'tap') return fast('tap');
  switch (local.intent) {
    case 'unsupported_lang':
      return fast('other_lang');
    case 'human_help':
      return fast('helper');
    case 'lang':
      return bareLanguage(text) ? fast('lang') : model('lang_plus');
    case 'repeat':
    case 'slow':
    case 'back':
      // "Samajh nahi aaya" ("I didn't understand") is a repeat too (lib/checkin.ts).
      return pureCommand(text) === local.intent || (local.intent === 'repeat' && notUnderstood(text)) ? fast(local.intent) : model('command_plus');
    case 'restart':
      return tokensOf(text).length <= 6 ? fast('restart') : model('command_plus');
    case 'print':
      return s.step === 'REVIEW' && sendCheck(text).plain ? fast('print') : model('print_plus');
    case 'yes':
    case 'no':
      if (!expectsYesNo(s)) return model(s.step === 'FIELDS' ? valueReason(s) : 'not_yes_no');
      return plainYesNo(text, s.step === 'DOCS') ? fast('yes_no') : model('yes_no_plus');
    case 'value':
    case 'unknown':
      return bareValue(s, text) ? fast('value') : model(valueReason(s));
    case 'service':
      return model('request');
    case 'question':
      // A check-in and nothing else ("can you hear me?", "ek minute"): its prepared line, at once.
      return isCheckIn(local.faq) && !local.extra ? fast('checkin') : model('question');
    case 'why':
    case 'what':
    case 'where':
      return model('question');
    case 'doc':
      return source === 'typed' && barePapers(s, text, local) ? fast('paper_list') : model('papers');
    case 'partial':
      return model('papers');
    case 'change':
    case 'spell':
      return model('change');
    case 'dont_have':
    case 'skip':
      return model('dont_have');
    default:
      return model('unclear');
  }
}

/**
 * A short code for where the conversation is, for the turn log and the routing report: welcome, confirm, gate, blocked,
 * docs (docs_which, docs_rest, docs_each, docs_alt while alternatives are offered), a field's type while its value is asked
 * (regno, name, date, amount, text, digits), rb_<type> at its read-back, which_part and fix_word while a name is corrected,
 * review. Never a value.
 */
export function stepCode(s: Session): string {
  if (s.switchTo) return 'switch';
  if (s.blocked) return 'blocked';
  switch (s.step) {
    case 'WELCOME':
      return 'welcome';
    case 'REQUEST':
      return 'confirm';
    case 'GATES':
      return 'gate';
    case 'DOCS':
      if (s.altAsk) return 'docs_alt';
      return s.docMode === 'all' ? 'docs' : `docs_${s.docMode}`;
    case 'FIELDS': {
      const type = currentField(s)?.type ?? 'field';
      const short = type === 'person_name' ? 'name' : type;
      if (s.awaiting === 'value') return short;
      if (s.fixing && s.fixing.pending === s.pending) return s.fixing.part === 'which' ? 'which_part' : 'fix_word';
      return `rb_${short}`;
    }
    default:
      return s.step.toLowerCase();
  }
}

/** Hides private numbers, labels the sentence with the offline rules, and decides whether the model is needed. */
export function prepareTurn(s: Session, raw: string, opts: { source: TurnSource; confidence?: number }): PreparedTurn {
  const field = currentField(s);
  // Aadhaar- or mobile-shaped numbers are hidden before they are shown, sent or kept. Only the keypad on a keypad-only field skips this.
  const privateEntry = opts.source === 'keypad' && keypadOnly(field);
  const allowLong = s.step === 'FIELDS' && s.awaiting === 'value' && !!field?.allowLongNumbers;
  const hidden = privateEntry ? { text: raw, masked: false } : maskPrivateNumbers(raw, { allowLong });
  let local: Interp = localInterpret(hidden.text, {
    step: s.step,
    expectYesNo: expectsYesNo(s),
    inField: s.step === 'FIELDS' && s.awaiting === 'value' && !s.switchTo,
    skill: skillOf(s),
    nameField: s.step === 'FIELDS' && field?.type === 'person_name' && !s.switchTo,
  });
  if (hidden.masked) local = { ...local, masked: true };
  // How sure the recogniser was (unknown for typed text and server speech). The engine decides what it means.
  if (opts.confidence !== undefined) local.confidence = opts.confidence;
  const route = routeTurn(s, hidden.text, local, opts.source);
  return {
    text: hidden.text,
    masked: hidden.masked,
    privateEntry,
    source: opts.source,
    heardConfidence: opts.confidence,
    local,
    fast: route.fast,
    reason: route.reason,
  };
}

