/**
 * The shared types: a form pack (Skill, from skills/*.json), the conversation state (Session), a sentence's label (Interp)
 * and the engine's reply to it (Out, a list of Say lines). Everything that crosses a module boundary is typed here.
 */
import type { CHECKIN_FAQ, FAQ_IDS } from './faq';

export type Lang = 'gu' | 'hi' | 'en';
export type Step = 'WELCOME' | 'REQUEST' | 'GATES' | 'DOCS' | 'FIELDS' | 'REVIEW' | 'PRINT';
/**
 * Mitra's face. The engine sets the first six; the screen adds the poses (hello, asking, pointing, thumbs)
 * from the session, so the engine never has to know about them (see faceFor in lib/screen.ts).
 */
export type Mood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy' | 'confused' | 'hello' | 'asking' | 'pointing' | 'thumbs';
/** What the conversation is doing right now: waiting, listening, working out what was said, or speaking. */
export type Phase = 'idle' | 'listening' | 'processing' | 'speaking';
export type FieldType = 'regno' | 'person_name' | 'date' | 'amount' | 'text' | 'digits';

export interface SkillField {
  id: string;
  type: FieldType;
  labelKey: string;
  askKey: string;
  pattern?: string;
  /** Optional: the pause (ms) that ends the answer to this field, for answers people say slowly. See SILENCE_MS in lib/thresholds.ts. */
  silenceMs?: number;
  whyKey: string;
  whatKey: string;
  /** "Where do I find this?" Falls back to whatKey when a skill has none. */
  whereKey?: string;
  /** "Show where it is": one of this skill's documents, and a box [left, top, width, height] in percent of its picture. */
  where?: FieldWhere;
  allowLongNumbers?: boolean;
  /**
   * A private number (Aadhaar, mobile, bank account). Typed on the keypad only, never spoken or sent to a model,
   * never put in the QR or the URL, and kept nowhere but sessionStorage. A sensitive field must have input 'keypad'.
   */
  sensitive?: boolean;
  /** How the value may be given. Absent means voice, typing, or the keypad where the screen offers one. */
  input?: 'voice' | 'keypad' | 'voice_or_keypad';
  /** Text key of an example value, shown in the keypad's empty display (for example "B/2019/04821"). One that starts with a letter opens the keypad on its letters. */
  exampleKey?: string;
  /** Words people use for this field beyond its label, in every language ("buyer", "ખરીદનાર"): to understand "change the buyer's name". */
  aliases?: string[];
}

/** [left, top, width, height], in percent of a picture. */
export type WhereBox = [number, number, number, number];

/**
 * Where a field's value is read: the paper (one of the skill's documents) and its spot on that paper's picture. A question
 * that reads from a paper needs that paper, or one brought in its place that shows the same value: `alts` gives the spot
 * on each kind of paper the document lists as an alternative (a box in percent of that kind's picture), and `askAltKey` the
 * question asked when the value is read from such a paper ({paper} is its name). Every alternative of the document has a
 * box here (tests/content/where.test.ts): a kind that does not show the value is not offered for that form. The one exception is a
 * value that is the person's own choice rather than a fact the paper proves (which period of tax to pay): `choice` is then
 * the question asked, with no picture, when that kind is brought. Each such entry is listed in docs/papers-sources.md.
 */
export interface FieldWhere {
  doc: string;
  box: WhereBox;
  askAltKey?: string;
  alts?: Record<string, { box: WhereBox; choice?: undefined } | { choice: string; box?: undefined }>;
}

export interface SkillDoc {
  id: string;
  labelKey: string;
  /**
   * The one-sentence reason this form asks for the paper, naming the requirement it meets ("The electricity bill is asked
   * for as proof of your address."). Said before what can be brought in its place, or that nothing is listed, so the person knows
   * what the alternatives must show. Papers that meet the same requirement in the same words share a key (need.aadhaar).
   */
  needKey: string;
  /**
   * What the paper proves, as a phrase inside a sentence ("proof of the marriage"): for a paper the form cannot be done
   * without (lib/papers.ts mustHave), said when the form stops for want of it ("This form needs proof of the marriage: ...")
   * and on its tag in the papers list. Every such paper has one (tests/papers/proof-alternatives.test.ts).
   */
  proveKey?: string;
  required: boolean;
  /** Words people use for this paper, in every language. Used to understand "I don't have the Aadhaar". */
  aliases: string[];
  /** Picture id in public/docs/index.json. Defaults to the document id, so papers can share one picture. */
  picture?: string;
  /**
   * Knowledge-base texts this form says differently from the paper's usual ones, by topic: the old certificate is needed for
   * a different reason when a name is corrected than when one is added. See lib/kb.ts.
   */
  kb?: Partial<Record<KbTopic, string>>;
  /**
   * Kinds of paper (ids in skills/papers.json) the counter may take in this paper's place, only where a source lists one
   * (docs/papers-sources.md). Absent or empty: nothing else is listed, and Mitra says so.
   */
  alternatives?: string[];
}

/**
 * A kind of paper a person may bring in place of one of a form's own (skills/papers.json): a voter ID, a ration card, an
 * index copy. Shared by every form. Its picture id in public/docs/index.json is its own id.
 */
export interface PaperKind {
  id: string;
  labelKey: string;
  picture: string;
  /** What it is, and where it is obtained in Gujarat: said when asked, and offered to the model to reword. */
  whatKey: string;
  whereKey: string;
  /** Words people use for it: Gujarati and Devanagari script, romanised Hindi and Gujarati, and English, in lower case. */
  aliases: string[];
}

/**
 * What a person may ask about a paper: what it is, why this form needs it, where to get it, what to do if it is lost,
 * what is accepted instead, original or photocopy, whether names must match, how recent it must be.
 */
export type KbTopic = 'what' | 'why' | 'where' | 'lost' | 'alt' | 'copy' | 'match' | 'recent';

/** Whether Mitra fills a form ('ready', its pack is in skills/) or only names the office that handles it ('planned'). */
export type FormStatus = 'ready' | 'planned';

/**
 * A rule question asked before the papers ("Was the birth registered in this city?"). The answer that matches `pass`
 * (yes = true) goes on; the other stops the form with the failKey text, which explains the rule and ends with "the counter
 * decides".
 */
export interface SkillGate {
  id: string;
  askKey: string;
  pass: boolean;
  failKey: string;
}

export interface Skill {
  id: string;
  status: FormStatus;
  titleKey: string;
  confirmKey: string;
  triggers: { any: string[]; also: string[] };
  gates: SkillGate[];
  documents: SkillDoc[];
  fields: SkillField[];
  print: { titleKey: string; qrFields: string[]; watermark: string };
}

/**
 * A value as said, and for a name its English (Latin) and Gujarati spellings. A kept answer leaves a missing spelling out;
 * a value taken from the session's pending fields may have null there (SpelledValue<null>).
 */
export interface SpelledValue<Missing = never> {
  value: string;
  /** Names only: the English (Latin) spelling. */
  latin?: string | Missing;
  /** Names only: the Gujarati spelling. */
  local?: string | Missing;
}

/** A field's answer. Kept only once confirmed; `skipped` when the person did not know it (the employee fills it in). */
export interface Answer extends SpelledValue {
  confirmed: boolean;
  skipped?: boolean;
}

/** A value heard earlier than its question (for example a name given along with the date). Asked to confirm when its turn comes. */
export type Prefill = SpelledValue;

/** The value waiting for a yes, kept flat in the session: the three spellings of a SpelledValue, null when there is none. */
export interface PendingValue {
  pending: string | null;
  pendingLatin: string | null;
  pendingLocal: string | null;
}

/** The conversation's state, kept in sessionStorage. Only the engine (lib/engine) changes it, on a copy each turn. */
export interface Session extends PendingValue {
  lang: Lang;
  step: Step;
  skillId: string | null;
  /** Forms offered when a request matched several equally ("birth certificate": correction, copy or adding a name). */
  choices?: string[];
  gateIdx: number;
  /**
   * Stopped: at a failed rule question (step GATES, failedGate) or at a paper the form cannot be done without, missing with
   * nothing in its place (step DOCS, paperStop). Mitra offers the desk helper and the screen counts down to the start.
   */
  blocked: boolean;
  /**
   * How the papers question is asked: 'all' ("do you have all of these?"), 'which' ("which ones don't you have?"), 'rest'
   * ("and the other papers?") or 'each' (one paper at a time, the one at docIdx).
   */
  docMode: 'all' | 'which' | 'rest' | 'each';
  docIdx: number;
  docs: Record<string, boolean>;
  fieldIdx: number;
  /** At a field: 'value' while its question waits for an answer, 'confirm' while the value heard (pending) is read back. */
  awaiting: 'value' | 'confirm';
  prefill: Record<string, Prefill>;
  answers: Record<string, Answer>;
  /** Mitra has already asked, this session, not to say Aadhaar or mobile numbers aloud. */
  privacyWarned?: boolean;
  /**
   * Failed tries at the current field (an answer that did not parse, a name correction that was not understood). Reset when
   * the field changes; at TRIES_BEFORE_TYPING (lib/thresholds.ts) the screen offers typing and the desk helper.
   */
  retries: number;
  /** The "Helper needed" state: the person asked for the desk helper. Cleared by the helper on screen or a new applicant. */
  helper?: boolean;
  /** The low-confidence ladder for one field: whether the value read back was heard unsurely, and how many tries failed after that. */
  unsure?: { field: string; pending: boolean; misses: number };
  /**
   * Names only, while a read-back is being corrected: "which part is wrong?" was asked, or one word is being asked again.
   * It belongs to one field and one pending value, and means nothing once either changes.
   */
  fixing?: { field: string; pending: string; part: 'which' | NameSpot } | null;
  /**
   * A change to another detail, asked at any time during the fields or at the review: the field being changed (null while
   * "Which detail?" waits for an answer, with the fields offered as chips, and `from` the change it interrupted) and where to
   * go back to once it is kept or left.
   */
  edit?: { field: string | null; back: EditReturn; offer?: string[]; from?: string } | null;
  /** Papers the person has something else for: paper id -> the kind of paper they bring instead (skills/papers.json). */
  alts?: Record<string, string>;
  /**
   * At the papers step, "Do you have one of these?" waits about this paper's alternatives (`which`: "Which one?" after a
   * plain yes; `hint`: the kind they asked about, taken by a plain yes; `also`: the hint is a kind they already bring for
   * another paper, and the question is whether it serves this one too).
   */
  altAsk?: { doc: string; which?: boolean; hint?: string; also?: boolean } | null;
  /** Papers already said to be missing at this papers step (offered, noted or named): the closing line does not name them again. */
  altSeen?: string[];
  /** "It goes on your checklist" was said at this papers step: it is said once. */
  listSaid?: boolean;
  /**
   * The paper whose reason (its needKey) the last reply gave, kept through replies that change nothing (a question answered).
   * The next reply about that paper does not give it again ("what else can I bring?" straight after the offer); a repeat, a
   * slower repeat or a change of language says it in full. Cleared once the conversation moves on.
   */
  reasonSaid?: string;
  /**
   * Another form asked for part-way through this one ("actually I want a death certificate copy"): Mitra has offered to
   * switch and waits for a yes or no. One form id, or the forms it fits (empty: any other form, chosen at the start).
   */
  switchTo?: string[] | null;
}

/** Where the person was when they asked to change another detail: the question or read-back they were on, or the review. */
export interface EditReturn extends PendingValue {
  step: 'FIELDS' | 'REVIEW';
  fieldIdx: number;
  awaiting: 'value' | 'confirm';
  fixing?: Session['fixing'];
  unsure?: Session['unsure'];
}

/** One word of a name: an existing word ("at"), or a new word to put in at that position (a missing surname, say). */
export interface NameSpot {
  at: number;
  insert?: boolean;
  part?: 'first' | 'middle' | 'last';
}

export type IntentName =
  | 'yes' | 'no' | 'repeat' | 'slow' | 'back' | 'why' | 'what' | 'where'
  | 'human_help' | 'unsupported_lang' | 'restart'
  | 'dont_have' | 'skip' | 'change' | 'lang' | 'service' | 'print'
  | 'question' | 'doc' | 'partial' | 'spell' | 'set'
  | 'value' | 'unknown';

/**
 * Check-ins said to Mitra herself at any moment (lib/checkin.ts): can you hear me, I can't hear you, are you there, a
 * greeting, did you understand, thanks, your name, how are you, wait a moment.
 */
export type CheckInId = (typeof CHECKIN_FAQ)[number];

/** A prepared answer's id (faq.<id> in i18n/): the list is FAQ_IDS in lib/faq.ts. */
export type FaqId = (typeof FAQ_IDS)[number];

/**
 * The model's acknowledgement, chosen by id from a fixed list and said from i18n `ack.<id>`: never the
 * model's own words, so it can carry no name, value, fee or verdict, and its audio can be cached. See ACK_IDS in lib/modelReply.ts.
 */
export type AckId = 'ok' | 'thanks' | 'got_it' | 'noted' | 'good';

export interface Interp {
  intent: IntentName;
  text: string;
  /** A number shaped like an Aadhaar or mobile was hidden from `text` (lib/privacy.ts). Nothing in this sentence is used. */
  masked?: boolean;
  value?: string;
  field?: string;
  lang?: Lang;
  /** Values for other fields, heard in the same sentence. Each is checked by the parsers before use. */
  fields?: Record<string, string>;
  /** Papers the person said they have (true) or do not have (false). */
  docs?: Record<string, boolean>;
  /** For why / what / where: the paper the question is about, when it names one. */
  doc?: string;
  /**
   * A kind of paper from skills/papers.json the person says they have in place of one of the form's papers ("I have a ration
   * card instead", "yes, the ration card"), or asks about with a question ("will a ration card do?"). "any" with a question:
   * they ask what can be brought instead at all ("is there any other option?").
   */
  alt?: string;
  /** For intent 'question': which prepared answer fits. Said when the model wrote no answer, or its answer failed the guards. */
  faq?: FaqId;
  /**
   * For question / why / what / where: the model's short answer, a rewording of prepared texts only. The server
   * kept it only if every cited text was one it supplied and it passed the guards (lib/adapters/guards.ts).
   */
  answer?: string;
  /** The keys of the prepared texts the answer rewords. */
  sources?: string[];
  /**
   * The model's acknowledgement before the next question, after an understood answer: an AckId, said from
   * i18n `ack.<id>`. Typed as a string because it arrives from the network; the engine says it only if isAckId() holds.
   */
  ack?: string;
  /**
   * A question asked in the same sentence as an answer ("my name is Aarav Patel, why do you need it?"). The
   * answer is the primary intent; this is the question, with the model's answer and its sources when they passed the same
   * guards as a question's (lib/adapters/guards.ts), and the prepared answer's id.
   */
  extra?: { intent: 'question' | 'why' | 'what' | 'where'; faq?: FaqId; sources?: string[]; answer?: string };
  /** For intent 'service': two or three forms the request fits equally, to ask which one. Catalogue ids. */
  choices?: string[];
  /** For intent 'set': a name typed in the two edit boxes. */
  latin?: string;
  local?: string;
  confidence?: number;
}

export interface Say {
  key: string;
  text: string;
  fixed: boolean;
  focus?: string;
  lang?: Lang;
}

export interface Out {
  session: Session;
  say: Say[];
  mood: Mood;
  slow?: boolean;
  /**
   * The form is confirmed. 'submit': the screen goes to the token page, which sends it to the counter (app/token).
   * 'print': answers are missing, so it goes to the print sheet for an employee instead (app/print).
   */
  navigate?: 'submit' | 'print';
  /** The paper this turn was about (a question about it, or its alternatives offered): the screen opens its panel. */
  paper?: string;
  /** The paper whose alternatives this reply offers or says: the screen brings them into view in that paper's panel. */
  alts?: string;
  /**
   * The person asked Mitra to wait ("ek minute", "ruko"): she does not listen after these lines. The mic (or typing, or a
   * tap) brings her back, and the question that was waiting is asked again then (askedAgain).
   */
  pause?: boolean;
}

export interface Health {
  stt: boolean;
  tts: boolean;
  llm: boolean;
  /** How long the server waits for the model. The browser waits a little longer (lib/thresholds.ts clientAbortMs). */
  llmTimeoutMs?: number;
}
