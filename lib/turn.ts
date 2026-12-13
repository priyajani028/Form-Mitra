import type { FaqId, Interp, Say, Session } from './types';
import { currentField, expectsYesNo, skillOf } from './engine';
import { asksForForm, asksWithoutYes, docsFromText, formsNamed, hearsYesNo, localInterpret, notAllPapers, plainYesNo, pureCommand, saysDontKnow, saysHaveAll, saysOtherPaper, sendCheck, softYesAsked } from './intents';
import { monthFromToken, normalizeDigits, parseByType, WORD_DIGITS } from './parsers';
import { keypadOnly, maskPrivateNumbers } from './privacy';
import { ASK_BELOW, isLlmIntent } from './thresholds';
import { COUNTER_FAQ, isCheckIn, isFaqId, OFF_TOPIC } from './faq';
import { groundedIn } from './grounding';
import { isNumberWord } from './numwords';
import type { TurnVia } from './turnlog';
import { readExtra } from './llm';
import { notUnderstood, waitOpener } from './checkin';
import type { Breaker } from './breaker';

/**
 * One turn, from the words that came in to the label the engine acts on (design §2, D1; debate log 29 Nov "LLM-first").
 *
 * Every sentence goes to the language model, which picks the form, copies out values and answers questions from prepared
 * texts, except the fast path below, which code answers at once with no call (design §7). With no model, a timeout, an
 * error, a refusal, or a label below ASK_BELOW, the offline rules decide, as they always did. Either way the engine
 * (lib/engine.ts) validates, reads back and waits for a yes: a label never changes state by itself.
 */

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
 * Why a turn was answered the way it was (contract C4: `via` and `reason`, kept in the turn log). Codes only, never text.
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

/**
 * How long a model turn may run before Mitra says a short holding line ("Okay…") once (audit Tier 1 #12). A warm call often
 * answers in under a second; holding off until 800 ms keeps "Okay…" from delaying a reply that was nearly there, and still
 * breaks the silence about 1.3 to 1.6 s after the person stopped (speech to text comes first).
 */
export const HOLD_AFTER_MS = 800;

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
 * the offline amount reader gets those wrong (audit Tier 1 #16).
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
 * The fast path (design §7): turns code answers at once, with no model call, and the reason; everything else goes to the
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

/** True when code answers this turn with no model call (see routeTurn). */
export function isFastPath(s: Session, text: string, local: Interp, source: TurnSource): boolean {
  return routeTurn(s, text, local, source).fast;
}

/** After the holding line ("Okay…") was said this turn, the reply does not open with another acknowledgement ("Got it."). */
export function afterHold<T extends { say: Say[] }>(out: T, held: boolean): T {
  return held && out.say[0]?.key.startsWith('ack.') ? { ...out, say: out.say.slice(1) } : out;
}

/** True when this turn will be sent to the model: not fast, nothing hidden, and a model is set. */
export const asksModel = (p: PreparedTurn, enabled: boolean): boolean => enabled && !p.fast && !p.masked && !p.privateEntry;

/**
 * A short code for where the conversation is, for the turn log and the routing report: welcome, confirm, gate, blocked,
 * docs (docs_which, docs_rest, docs_each, docs_alt while alternatives are offered), a field's type while its value is asked (regno, name, date, amount, text, digits),
 * rb_<type> at its read-back, which_part and fix_word while a name is corrected, review. Never a value.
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

/** What the browser tells the server about the moment: ids, and the value read back (never a keypad-only one). */
export function modelContext(s: Session): Record<string, unknown> {
  const f = currentField(s);
  const sk = skillOf(s);
  const confirming = s.step === 'FIELDS' && s.awaiting === 'confirm' && !!s.pending && !keypadOnly(f);
  return {
    lang: s.lang,
    step: s.step,
    awaiting: s.awaiting,
    skillId: s.skillId,
    fieldId: f?.id ?? null,
    gateId: s.step === 'GATES' ? sk?.gates[s.gateIdx]?.id ?? null : null,
    ...(confirming ? { readback: maskPrivateNumbers(s.pending ?? '', { allowLong: !!f?.allowLongNumbers }).text } : {}),
    ...(s.step === 'WELCOME' && s.choices?.length ? { choices: s.choices } : {}),
    ...(s.step === 'DOCS' && s.altAsk ? { altFor: s.altAsk.doc } : {}),
  };
}

/** The server's answer, re-checked for shape: it is the model's output, already sanitized, but still untrusted here. */
export interface ModelReply {
  intent: string;
  value: string;
  fields: Record<string, string>;
  docs: Record<string, boolean>;
  /** A kind of paper brought instead (skills/papers.json), or "any" with a question. Checked again by the engine. */
  alt?: string;
  service: string;
  choices: string[];
  faq: FaqId | '';
  answer: string;
  sources: string[];
  ack: string;
  /** A question asked in the same sentence as an answer (contract C6), already guarded by the server. */
  extra?: Interp['extra'];
  confidence: number;
}

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 6) : []);
function record<T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> {
  const out: Record<string, T> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x;
  return out;
}

export function readReply(raw: unknown): ModelReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw as Record<string, unknown>;
  const c = Number(j.confidence);
  const sources = strings(j.sources);
  const answer = str(j.answer, 400);
  return {
    intent: str(j.intent, 20),
    value: str(j.value, 80),
    fields: record(j.fields, (x): x is string => typeof x === 'string'),
    docs: record(j.docs, (x): x is boolean => typeof x === 'boolean'),
    ...(str(j.alt, 40) ? { alt: str(j.alt, 40) } : {}),
    service: str(j.service, 60),
    choices: strings(j.choices).slice(0, 3),
    faq: isFaqId(j.faq) ? j.faq : '',
    // An answer without its sources is not one the server kept.
    answer: sources.length ? answer : '',
    sources: answer ? sources : [],
    ack: str(j.ack, 40),
    extra: readExtra(j.extra),
    confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
  };
}

/** Intents that name a target: a field id in "value", or a paper in "docs". */
const TARGETED = new Set(['change', 'why', 'what', 'where']);
/**
 * Before a form is under way the engine acts only on these; any other label would end in "which form?" again, so there the
 * offline label (which may have routed the request by its words) is kept instead.
 */
const AT_START: Record<string, Set<string>> = {
  WELCOME: new Set(['service', 'question', 'why', 'what', 'where', 'repeat', 'slow']),
  REQUEST: new Set(['service', 'yes', 'no', 'question', 'why', 'what', 'where', 'repeat', 'slow']),
};
/**
 * Whether the model's label may replace the offline one: sure enough (ASK_BELOW), something the engine acts on before a
 * form is under way, and at a rule question a yes or no only if the sentence holds a yes or no word (the offline rules then
 * say "I didn't catch a yes or no" and ask again). The rule's outcome itself is always decided by the pack.
 */
export function labelFits(s: Session, p: PreparedTurn, intent: string, confidence: number, faq = ''): boolean {
  if (confidence < ASK_BELOW) return false;
  // "Off the forms" never replaces what the offline rules found the sentence says about the form: a paper, a form, a
  // change, a command, a prepared answer, a yes or no said plainly.
  if (intent === 'question' && faq === OFF_TOPIC && !offTopicFits(s, p)) return false;
  if (AT_START[s.step] && !AT_START[s.step].has(intent)) return false;
  if (s.step === 'GATES' && (intent === 'yes' || intent === 'no') && !hearsYesNo(p.text)) return false;
  // "ઝેરોક્ષ ચાલશે?", "photocopy chalega", "theek hai?", "will a photocopy do?": a sentence that asks is never a yes unless
  // it says one, whatever the model says (QA-04).
  if (intent === 'yes' && (softYesAsked(p.text).asked || asksWithoutYes(p.text))) return false;
  // "पता नहीं", "ખબર નથી", "I don't know" where a yes or no is asked decides nothing, whatever the model makes of its "no" (QA-05).
  if (expectsYesNo(s) && !s.blocked && saysDontKnow(p.text) && !DONT_KNOW_LABELS.has(intent)) return false;
  // "What is the fee?", "where do I submit it?": the counter's prepared answer, never help with the field on screen (QA-13).
  if (p.local.intent === 'question' && COUNTER_TOPICS.has(p.local.faq ?? '') && (intent === 'what' || intent === 'where' || intent === 'why')) return false;
  // "मुझे आम पसंद है", "I like mangoes", "एक चुटकुला सुनाओ": off the forms by their words, never a yes, a no, papers or a value.
  if (p.local.intent === 'question' && p.local.faq === OFF_TOPIC && ANSWER_LABELS.has(intent)) return false;
  // "I have the wedding photo" at the papers: something not on the list is had, never a yes to every paper.
  if (s.step === 'DOCS' && (intent === 'doc' ? saysOtherPaper(p.text, skillOf(s)) : (intent === 'yes' || intent === 'partial') && notAllPapers(p.text, skillOf(s)))) return false;
  // "What is the weather today?", "ક્રિકેટનો સ્કોર શું છે?": about something else by its words, never help with the question on
  // screen, whatever the model says.
  if (p.local.intent === 'question' && p.local.faq === OFF_TOPIC && (intent === 'what' || intent === 'where' || intent === 'why')) return false;
  // Part-way through a form, another form is asked for only in words that ask for one ("I want", "चाहिए", "જોઈએ"), and only
  // where the offline rules found one too, or no form in the words at all (they may miss one the model knows): "I want to
  // bring the birth certificate" at the papers is about a paper. The offline rules' request is not taken as an answer (QA-03).
  if (FORM_STEPS.has(s.step)) {
    if (intent === 'service' && p.local.intent !== 'service' && !(asksForForm(p.text) && !formsNamed(p.text).length)) return false;
    if (p.local.intent === 'service' && !SWITCH_LABELS.has(intent)) return false;
  }
  // At the review a yes sends the form, which cannot be taken back: not when the words hold it back ("ok, read it again
  // first", "let me check, then send", "done?", "send me a copy"), whatever the model says.
  if (s.step === 'REVIEW' && (intent === 'yes' || intent === 'print')) {
    const c = sendCheck(p.text);
    if (c.holdsYes || c.held) return false;
  }
  return true;
}

const FORM_STEPS = new Set<Session['step']>(['GATES', 'DOCS', 'FIELDS', 'REVIEW']);
/** Labels that answer the question asked: a sentence off the forms by its words is never one. */
const ANSWER_LABELS = new Set(['yes', 'no', 'doc', 'partial', 'value', 'set', 'dont_have', 'skip']);
/** Offline labels a model's "off the forms" may replace: none of them found anything about the form in the words. */
const OFF_TOPIC_OVER = new Set(['question', 'what', 'why', 'where', 'value', 'unknown', 'yes', 'no']);

/**
 * Whether a model's "off the forms" may stand: only where the offline rules found nothing about the form in the sentence. Not
 * over a form named, a paper or a kind of paper, a field or a change, a command, a check-in or a prepared answer named by its
 * words, or a yes or no said plainly ("yes, I have all of them").
 */
function offTopicFits(s: Session, p: PreparedTurn): boolean {
  const l = p.local;
  if (!OFF_TOPIC_OVER.has(l.intent)) return false;
  if (l.intent === 'question' && l.faq && l.faq !== 'unknown' && l.faq !== OFF_TOPIC) return false;
  if (l.field || l.doc || l.alt || Object.keys(l.docs ?? {}).length || l.extra) return false;
  if ((l.intent === 'yes' || l.intent === 'no') && (plainYesNo(p.text, s.step === 'DOCS') || hearsYesNo(p.text) || saysHaveAll(p.text))) return false;
  const sk = skillOf(s);
  return !formsNamed(p.text).length && !(sk && Object.keys(docsFromText(sk, p.text)).length);
}
/** The counter's prepared answers that a question can name by its words ("unknown" names none). */
const COUNTER_TOPICS = new Set<string>(COUNTER_FAQ.filter((x) => x !== 'unknown'));
/** Labels a model may give a sentence the offline rules found asks for another form. */
const SWITCH_LABELS = new Set(['service', 'question', 'why', 'what', 'where', 'human_help', 'repeat', 'slow', 'lang']);

/** Labels that decide nothing, which a model may give "I don't know" where a yes or no is asked. */
const DONT_KNOW_LABELS = new Set(['unknown', 'question', 'why', 'what', 'where', 'human_help', 'repeat', 'slow', 'lang']);

/** Turns where the words are a value for the current field, or a correction of the one read back. */
const VALUE_TURNS = new Set(['value', 'unknown', 'no', 'change']);
const nonEmpty = <T>(r: Record<string, T>): Record<string, T> | undefined => (Object.keys(r).length ? r : undefined);

/**
 * The model's values, kept only where they are grounded in the sentence (lib/grounding.ts): the value for the current field,
 * and each value for another field. An invented one is dropped, and the engine parses the sentence itself.
 * For a change (contract C1), a field named with no value ("change the date") is the field to change: it is kept with an
 * empty value as a target. Only a value that is there must be grounded.
 */
function groundedValues(s: Session, p: PreparedTurn, j: ModelReply): { value: string; fields: Record<string, string> } {
  const fieldsOf = skillOf(s)?.fields ?? [];
  const f = currentField(s);
  const value = f && s.step === 'FIELDS' && j.value && groundedIn(f.type, j.value, p.text) ? j.value : '';
  const fields: Record<string, string> = {};
  for (const [id, v] of Object.entries(j.fields)) {
    const def = fieldsOf.find((x) => x.id === id);
    if (!def) continue;
    if (!v.trim()) {
      if (j.intent === 'change') fields[id] = '';
    } else if (groundedIn(def.type, v, p.text)) fields[id] = v;
  }
  return { value, fields };
}

/**
 * The engine's input from the offline label and the model's reply. The model's label wins when it is sure enough
 * (ASK_BELOW); "unknown" or a failed call keeps the offline label.
 *
 * Recognition confidence (design §6, check 1): Sarvam's REST speech-to-text gives none, so for spoken words with no
 * recogniser confidence, the model's confidence on a value turn stands in for it. A garbled transcript then gets
 * "Did you say …?" (FLAG_BELOW) instead of a plain read-back. Typed text and taps carry no confidence and count as sure.
 */
export function mergeReply(s: Session, p: PreparedTurn, j0: ModelReply | null): Interp {
  let i = p.local;
  const j = j0 && notAWait(s, p, j0);
  if (j && isLlmIntent(j.intent) && labelFits(s, p, j.intent, j.confidence, j.faq)) {
    const fieldIds = (skillOf(s)?.fields ?? []).map((f) => f.id);
    const ask = TARGETED.has(j.intent);
    // For change / why / what / where the model names its target: a field id in "value", or a paper in "docs".
    const said = groundedValues(s, p, j);
    // A change names its target in "value", or as a field with no value (contract C1); the first is also kept in `field`.
    const target = j.intent === 'change' ? Object.keys(said.fields).find((id) => said.fields[id] === '') : undefined;
    const named = ask && fieldIds.includes(j.value) ? j.value : target;
    const paper = ask && !named ? Object.keys(j.docs)[0] : undefined;
    const choices = j.choices.length >= 2 ? j.choices : undefined;
    i = {
      ...i,
      intent: j.intent,
      value: j.intent === 'service' ? j.service || (choices ? '' : i.value) : named ? undefined : ask ? j.value || i.value : said.value || i.value,
      field: ask ? named ?? (paper ? undefined : i.field) : i.field,
      doc: ask ? paper ?? (named ? undefined : i.doc) : i.doc,
      fields: nonEmpty(said.fields),
      docs: nonEmpty(j.docs) ?? i.docs,
      alt: j.alt || i.alt,
      faq: j.faq || undefined,
      choices,
      answer: j.answer || undefined,
      sources: j.answer ? j.sources : undefined,
      ack: j.ack || undefined,
      extra: j.extra,
    };
  }
  if (j && p.source === 'voice' && p.heardConfidence === undefined && s.step === 'FIELDS' && VALUE_TURNS.has(i.intent)) i = { ...i, confidence: j.confidence };
  return i;
}

/**
 * A model's "wait" where the sentence is not one (lib/checkin.ts): a wait or a call to Mitra that opens a longer sentence
 * ("wait, change the name") is how it begins, so a wait label or a wait beside the answer is dropped and the offline
 * reading of the rest stands; "no wait" where a value is read back, or at the review, is the no the offline rules found.
 */
function notAWait(s: Session, p: PreparedTurn, j: ModelReply): ModelReply | null {
  const nameField = s.step === 'FIELDS' && currentField(s)?.type === 'person_name';
  const opener = !!waitOpener(p.text, { nameField });
  const noHere = s.step === 'REVIEW' || (s.step === 'FIELDS' && s.awaiting === 'confirm');
  const waits = (intent: string, faq?: string) => intent === 'question' && (faq === 'wait' || (opener && faq === 'are_you_there'));
  if (waits(j.intent, j.faq) && (opener || (noHere && p.local.intent === 'no'))) return null;
  return j.extra && waits(j.extra.intent, j.extra.faq) && (opener || (noHere && j.intent === 'no')) ? { ...j, extra: undefined } : j;
}

export interface ModelDeps {
  /** A model is set on the server (/api/health). */
  enabled: boolean;
  /** How long to wait for /api/interpret before using the offline label. */
  timeoutMs: number;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Skips the model for a while after it hung or failed twice in a row (lib/breaker.ts): the turn reports 'skipped'. */
  breaker?: Breaker;
}

export interface TurnResult {
  interp: Interp;
  /** fast: code answered with no call; llm: the model's label was used; local: the offline rules decided a turn the model was needed for. */
  via: TurnVia;
  /** The fast-path rule, why the model was asked, or why its answer was not used (see TurnReason). */
  reason: TurnReason;
}

/** Why a model reply was not used, or null when its label stands. */
function unused(s: Session, p: PreparedTurn, j: ModelReply): FallbackReason | null {
  if (!isLlmIntent(j.intent)) return j.intent === 'unknown' ? 'unknown' : 'bad_reply';
  if (j.confidence < ASK_BELOW) return 'unsure';
  return labelFits(s, p, j.intent, j.confidence, j.faq) ? null : 'unfit';
}

/**
 * The label for one turn: the fast path with no call, else the model's, with the offline label as fallback. `via` is 'llm'
 * only when the model's label was used; a failed, refused, timed-out or unsure call, no model, or a hidden number reports
 * 'local', with the reason.
 */
export async function interpretTurn(s: Session, p: PreparedTurn, deps: ModelDeps): Promise<TurnResult> {
  // A hidden number means nothing in the sentence is used, so nothing is sent (D9).
  if (p.masked) return { interp: p.local, via: 'local', reason: 'masked' };
  if (p.fast) return { interp: p.local, via: 'fast', reason: p.reason };
  if (p.privateEntry) return { interp: p.local, via: 'local', reason: 'masked' };
  if (!deps.enabled) return { interp: p.local, via: 'local', reason: 'no_model' };
  if (deps.breaker && !deps.breaker.allow()) return { interp: p.local, via: 'local', reason: 'skipped' };
  let reply: ModelReply | null = null;
  let fail: FallbackReason | null = null;
  let status = 0;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs);
  try {
    const r = await deps.fetch('/api/interpret', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: p.text, ctx: modelContext(s) }),
    });
    status = r.status;
    if (r.ok) reply = readReply(await r.json());
    else fail = 'http';
    if (!reply && !fail) fail = 'bad_reply';
  } catch {
    // Timeout or network: the offline label stands.
    fail = ctl.signal.aborted ? 'timeout' : 'error';
  } finally {
    clearTimeout(timer);
  }
  // No answer in time, no connection or a server error counts against the model; any reply, used or not, is an answer.
  deps.breaker?.report(!(fail === 'timeout' || status === 0 || status >= 500));
  fail ??= reply ? unused(s, p, reply) : 'bad_reply';
  return { interp: mergeReply(s, p, reply), via: fail ? 'local' : 'llm', reason: fail ?? p.reason };
}
