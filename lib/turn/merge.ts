/**
 * Merging the model's reply with the offline rules' label. mergeReply() gives the engine its input: the model's label where
 * labelFits() lets it replace the offline one, with only the values grounded in the sentence; otherwise the offline label.
 * whyReplyUnused() names the reason a reply was not used, for the turn log.
 */
import type { Interp, Session } from '../types';
import { currentField, expectsYesNo, skillOf } from '../engine';
import { asksForForm, asksWithoutYes, docsFromText, formsNamed, hearsYesNo, notAllPapers, plainYesNo, saysDontKnow, saysHaveAll, saysOtherPaper, sendCheck, softYesAsked } from '../intents';
import { ASK_BELOW } from '../thresholds';
import { COUNTER_FAQ, OFF_TOPIC } from '../faq';
import { groundedIn } from '../grounding';
import { isLlmIntent, type ModelReply } from '../modelReply';
import { waitOpener } from '../checkin';
import type { FallbackReason, PreparedTurn } from './route';

/** Intents that name a target: a field id in "value", or a paper in "docs". */
const TARGETED = new Set(['change', 'why', 'what', 'where']);
/** Labels that ask about the field or paper on screen. */
const HELP_LABELS = new Set(['what', 'where', 'why']);
/**
 * Before a form is under way the engine acts only on these; any other label would end in "which form?" again, so there the
 * offline label (which may have routed the request by its words) is kept instead.
 */
const AT_START: Record<string, Set<string>> = {
  WELCOME: new Set(['service', 'question', 'why', 'what', 'where', 'repeat', 'slow']),
  REQUEST: new Set(['service', 'yes', 'no', 'question', 'why', 'what', 'where', 'repeat', 'slow']),
};
const FORM_STEPS = new Set<Session['step']>(['GATES', 'DOCS', 'FIELDS', 'REVIEW']);
/** Labels that answer the question asked: a sentence off the forms by its words is never one. */
const ANSWER_LABELS = new Set(['yes', 'no', 'doc', 'partial', 'value', 'set', 'dont_have', 'skip']);
/** Offline labels a model's "off the forms" may replace: none of them found anything about the form in the words. */
const OFF_TOPIC_OVER = new Set(['question', 'what', 'why', 'where', 'value', 'unknown', 'yes', 'no']);
/** The counter's prepared answers that a question can name by its words ("unknown" names none). */
const COUNTER_TOPICS = new Set<string>(COUNTER_FAQ.filter((x) => x !== 'unknown'));
/** Labels a model may give a sentence the offline rules found asks for another form. */
const SWITCH_LABELS = new Set(['service', 'question', 'why', 'what', 'where', 'human_help', 'repeat', 'slow', 'lang']);
/** Labels that decide nothing, which a model may give "I don't know" where a yes or no is asked. */
const DONT_KNOW_LABELS = new Set(['unknown', 'question', 'why', 'what', 'where', 'human_help', 'repeat', 'slow', 'lang']);
/** Turns where the words are a value for the current field, or a correction of the one read back. */
const VALUE_TURNS = new Set(['value', 'unknown', 'no', 'change']);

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
  // it says one, whatever the model says.
  if (intent === 'yes' && (softYesAsked(p.text).asked || asksWithoutYes(p.text))) return false;
  // "पता नहीं", "ખબર નથી", "I don't know" where a yes or no is asked decides nothing, whatever the model makes of its "no".
  if (expectsYesNo(s) && !s.blocked && saysDontKnow(p.text) && !DONT_KNOW_LABELS.has(intent)) return false;
  // "What is the fee?", "where do I submit it?": the counter's prepared answer, never help with the field on screen.
  if (p.local.intent === 'question' && COUNTER_TOPICS.has(p.local.faq ?? '') && HELP_LABELS.has(intent)) return false;
  // Off the forms by its words ("मुझे आम पसंद है", "I like mangoes", "एक चुटकुला सुनाओ", "What is the weather today?",
  // "ક્રિકેટનો સ્કોર શું છે?"): never a yes, a no, papers or a value, and never help with the question on screen, whatever
  // the model says.
  if (p.local.intent === 'question' && p.local.faq === OFF_TOPIC && (ANSWER_LABELS.has(intent) || HELP_LABELS.has(intent))) return false;
  // "I have the wedding photo" at the papers: something not on the list is had, never a yes to every paper.
  if (s.step === 'DOCS' && (intent === 'doc' ? saysOtherPaper(p.text, skillOf(s)) : (intent === 'yes' || intent === 'partial') && notAllPapers(p.text, skillOf(s)))) return false;
  // Part-way through a form, another form is asked for only in words that ask for one ("I want", "चाहिए", "જોઈએ"), and only
  // where the offline rules found one too, or no form in the words at all (they may miss one the model knows): "I want to
  // bring the birth certificate" at the papers is about a paper. The offline rules' request is not taken as an answer.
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

const nonEmpty = <T>(r: Record<string, T>): Record<string, T> | undefined => (Object.keys(r).length ? r : undefined);

/**
 * The model's values, kept only where they are grounded in the sentence (lib/grounding.ts): the value for the current field,
 * and each value for another field. An invented one is dropped, and the engine parses the sentence itself.
 * For a change, a field named with no value ("change the date") is the field to change: it is kept with an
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
 * The engine's `value`: the form asked for (none when several were offered), nothing when the model named a field, the
 * model's target or value for change / why / what / where, else the value said; the offline value where the model gave none.
 */
function mergedValue(
  model: ModelReply,
  local: Interp,
  named: string | undefined,
  targeted: boolean,
  choices: string[] | undefined,
  said: string,
): string | undefined {
  if (model.intent === 'service') return model.service || (choices ? '' : local.value);
  if (named) return undefined;
  if (targeted) return model.value || local.value;
  return said || local.value;
}

/**
 * The engine's input from the offline label and the model's reply. The model's label wins when it is sure enough
 * (ASK_BELOW); "unknown" or a failed call keeps the offline label.
 *
 * Recognition confidence: Sarvam's REST speech-to-text gives none, so for spoken words with no
 * recogniser confidence, the model's confidence on a value turn stands in for it. A garbled transcript then gets
 * "Did you say …?" (FLAG_BELOW) instead of a plain read-back. Typed text and taps carry no confidence and count as sure.
 */
export function mergeReply(s: Session, prepared: PreparedTurn, reply: ModelReply | null): Interp {
  const local = prepared.local;
  let interp = local;
  // The reply, with a "wait" the sentence does not hold dropped.
  const model = reply && notAWait(s, prepared, reply);
  if (model && isLlmIntent(model.intent) && labelFits(s, prepared, model.intent, model.confidence, model.faq)) {
    const fieldIds = (skillOf(s)?.fields ?? []).map((f) => f.id);
    const targeted = TARGETED.has(model.intent);
    // For change / why / what / where the model names its target: a field id in "value", or a paper in "docs".
    const said = groundedValues(s, prepared, model);
    // A change names its target in "value", or as a field with no value; the first is also kept in `field`.
    const target = model.intent === 'change' ? Object.keys(said.fields).find((id) => said.fields[id] === '') : undefined;
    const named = targeted && fieldIds.includes(model.value) ? model.value : target;
    const paper = targeted && !named ? Object.keys(model.docs)[0] : undefined;
    const choices = model.choices.length >= 2 ? model.choices : undefined;
    interp = {
      ...local,
      intent: model.intent,
      value: mergedValue(model, local, named, targeted, choices, said.value),
      field: targeted ? named ?? (paper ? undefined : local.field) : local.field,
      doc: targeted ? paper ?? (named ? undefined : local.doc) : local.doc,
      fields: nonEmpty(said.fields),
      docs: nonEmpty(model.docs) ?? local.docs,
      alt: model.alt || local.alt,
      faq: model.faq || undefined,
      choices,
      answer: model.answer || undefined,
      sources: model.answer ? model.sources : undefined,
      ack: model.ack || undefined,
      extra: model.extra,
    };
  }
  if (model && prepared.source === 'voice' && prepared.heardConfidence === undefined && s.step === 'FIELDS' && VALUE_TURNS.has(interp.intent)) {
    interp = { ...interp, confidence: model.confidence };
  }
  return interp;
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

/** Why a model reply was not used, or null when its label stands. */
export function whyReplyUnused(s: Session, p: PreparedTurn, j: ModelReply): FallbackReason | null {
  if (!isLlmIntent(j.intent)) return j.intent === 'unknown' ? 'unknown' : 'bad_reply';
  if (j.confidence < ASK_BELOW) return 'unsure';
  return labelFits(s, p, j.intent, j.confidence, j.faq) ? null : 'unfit';
}
