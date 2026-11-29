export type Lang = 'gu' | 'hi' | 'en';
export type Step = 'WELCOME' | 'REQUEST' | 'GATES' | 'DOCS' | 'FIELDS' | 'REVIEW' | 'PRINT';
/**
 * Mitra's face. The engine sets the first six; the screen adds the poses (hello, asking, pointing, thumbs)
 * from the session, so the engine never has to know about them (see faceFor in lib/screen.ts).
 */
export type Mood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy' | 'confused' | 'hello' | 'asking' | 'pointing' | 'thumbs';
export type FieldType = 'regno' | 'person_name' | 'date' | 'amount' | 'text' | 'digits';

export interface SkillField {
  id: string;
  type: FieldType;
  labelKey: string;
  askKey: string;
  pattern?: string;
  spell?: boolean;
  /** Optional: the pause (ms) that ends the answer to this field, for answers people say slowly. See SILENCE_MS in lib/thresholds.ts. */
  silenceMs?: number;
  whyKey: string;
  whatKey: string;
  /** "Where do I find this?" Falls back to whatKey when a skill has none. */
  whereKey?: string;
  /** "Show where it is": one of this skill's documents, and a box [left, top, width, height] in percent of its picture. */
  where?: { doc: string; box: [number, number, number, number] };
  allowLongNumbers?: boolean;
  /**
   * A private number (Aadhaar, mobile, bank account). Typed on the keypad only, never spoken or sent to a model,
   * never put in the QR or the URL, and kept nowhere but sessionStorage (D2, D9). A sensitive field must have input 'keypad'.
   */
  sensitive?: boolean;
  /** How the value may be given. Absent means voice, typing, or the keypad where the screen offers one. */
  input?: 'voice' | 'keypad' | 'voice_or_keypad';
  /** Text key of an example value, shown on the keypad (for example "B/2019/04821"). Its letters become keys. */
  exampleKey?: string;
  /** Words people use for this field beyond its label, in every language ("buyer", "ખરીદનાર"): to understand "change the buyer's name". */
  aliases?: string[];
}

export interface SkillDoc {
  id: string;
  labelKey: string;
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
}

/**
 * What a person may ask about a paper: what it is, why this form needs it, where to get it, what to do if it is lost,
 * what is accepted instead, original or photocopy, whether names must match, how recent it must be.
 */
export type KbTopic = 'what' | 'why' | 'where' | 'lost' | 'alt' | 'copy' | 'match' | 'recent';

export interface Skill {
  id: string;
  status: string;
  titleKey: string;
  confirmKey: string;
  triggers: { any: string[]; also: string[] };
  gates: { id: string; type: string; askKey: string; pass: boolean; failKey: string }[];
  documents: SkillDoc[];
  fields: SkillField[];
  print: { titleKey: string; qrFields: string[]; watermark: string };
}

export interface Answer {
  value: string;
  confirmed: boolean;
  skipped?: boolean;
  /** Names only: the English (Latin) spelling. */
  latin?: string;
  /** Names only: the Gujarati spelling. */
  local?: string;
}

/** A value heard earlier than its question (for example a name given along with the date). Asked to confirm when its turn comes. */
export interface Prefill {
  value: string;
  latin?: string;
  local?: string;
}

export interface Session {
  lang: Lang;
  step: Step;
  skillId: string | null;
  /** Forms offered when a request matched several equally ("birth certificate": correction, copy or adding a name). */
  choices?: string[];
  gateIdx: number;
  blocked: boolean;
  docMode: 'all' | 'which' | 'rest' | 'each';
  docIdx: number;
  docs: Record<string, boolean>;
  fieldIdx: number;
  awaiting: 'value' | 'confirm';
  pending: string | null;
  pendingLatin: string | null;
  pendingLocal: string | null;
  prefill: Record<string, Prefill>;
  answers: Record<string, Answer>;
  /** Mitra has already asked, this session, not to say Aadhaar or mobile numbers aloud. */
  privacyWarned?: boolean;
  editing: boolean;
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
}

/** Where the person was when they asked to change another detail: the question or read-back they were on, or the review. */
export interface EditReturn {
  step: 'FIELDS' | 'REVIEW';
  fieldIdx: number;
  awaiting: 'value' | 'confirm';
  pending: string | null;
  pendingLatin: string | null;
  pendingLocal: string | null;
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

export type FaqId =
  | 'docs' | 'eligibility' | 'next' | 'privacy' | 'official' | 'services' | 'capability' | 'how' | 'mistake'
  | 'fees' | 'time' | 'hours' | 'place' | 'status' | 'online' | 'proxy' | 'unknown';

/**
 * The model's acknowledgement, chosen by id from a fixed list (contract C3) and said from i18n `ack.<id>`: never the
 * model's own words, so it can carry no name, value, fee or verdict, and its audio can be cached. See ACK_IDS in lib/llm.ts.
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
  /** For intent 'question': which prepared answer fits. Said when the model wrote no answer, or its answer failed the guards. */
  faq?: FaqId;
  /**
   * For question / why / what / where: the model's short answer, a rewording of prepared texts only (design D7). The server
   * kept it only if every cited text was one it supplied and it passed the guards (lib/adapters/guards.ts).
   */
  answer?: string;
  /** The keys of the prepared texts the answer rewords. */
  sources?: string[];
  /**
   * The model's acknowledgement before the next question, after an understood answer: an AckId (contract C3), said from
   * i18n `ack.<id>`. Typed as a string because it arrives from the network; the engine says it only if isAckId() holds.
   */
  ack?: string;
  /**
   * A question asked in the same sentence as an answer ("my name is Aarav Patel, why do you need it?"; contract C6). The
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
  navigate?: 'print';
}

export interface Health {
  stt: boolean;
  tts: boolean;
  llm: boolean;
  /** How long the server waits for the model. The browser waits a little longer (lib/thresholds.ts clientAbortMs). */
  llmTimeoutMs?: number;
}
