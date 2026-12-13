/**
 * Changing a detail at any time during the fields or at the review: "change the surname to Shah", "the date is wrong",
 * "which detail?". Finds the field, goes to it remembering where the person was, and reads back the new value, which needs a
 * yes like any other. Coming back afterwards is endEdit in fields.ts. Entry: changeStep.
 */
import type { EditReturn, Interp, Out, Say, Session, Skill, SkillField } from '../types';
import { correctDate, correctName, meansWholeName, type NameValue, nameWords } from '../corrections';
import { groundedIn } from '../grounding';
import { t } from '../i18n';
import { changeCue, keepsAsIs, matchField, saysOnlyNo, stripChangeWords } from '../intents';
import { parseByType } from '../parsers';
import { toGujarati, toLatin } from '../speller';
import { clearPending, currentField, holdPending, isFilled, line, reply } from './core';
import { askSay, fixPrompt, promptFor, readback } from './prompts';
import { endEdit, nameParsed, readbackHeard, spellChanged } from './fields';

/** A free-text answer with this many words left, once the change words are gone, is an answer, not a change. */
const LONG_ANSWER_WORDS = 4;

/** The field a change is about (changeTarget), with what else it could be. */
interface Target {
  id?: string;
  /** Fields that fit equally well, to offer as chips. */
  candidates: string[];
  /** The words that named the field, dropped before reading the new value. */
  used: string[];
  /** Named by the sentence itself (its words, a tap, or the model), not guessed from where the person is. */
  sure: boolean;
}

/**
 * A change to another detail, or to this one, at any time during the fields or at the review: "change the surname to Shah",
 * "surname galat hai, Shah hai", "અટક બદલો, શાહ કરો", "the registration number is wrong", "change the buyer's name".
 * Returns the reply, or the same turn to be read as an answer to the current question, or null when the turn is not a change.
 * A new value is validated and read back like any other, and needs a yes; afterwards Mitra goes back to where the person was.
 */
export function changeStep(s: Session, sk: Skill, i: Interp): { out: Out } | { as: Interp } | null {
  const lang = s.lang;
  const cur = s.step === 'FIELDS' ? currentField(s) : null;
  const edit = s.edit ?? null;
  const choosing = !!edit && edit.field === null;
  // While a change is under way, "leave it", "never mind" or "back" goes back with nothing changed. At the question of the
  // detail being changed (or "Which detail?"), so do "keep it", "it's fine", a yes, a plain no, "I don't know" and "skip":
  // a confirmed value is never wiped by them.
  if (edit) {
    const atQuestion = choosing || (s.awaiting === 'value' && cur?.id === edit.field);
    // A plain "no" there is "no, don't change it", not a value.
    const keep = i.intent === 'yes' || i.intent === 'no' || i.intent === 'dont_have' || i.intent === 'skip' || saysOnlyNo(i.text) || keepsAsIs(i.text, true);
    if (i.intent === 'back' || i.intent === 'skip' || keepsAsIs(i.text) || (atQuestion && keep)) return { out: reply(s, endEdit(s, 'kept')) };
  }
  const target = changeTarget(s, sk, i);
  // A free-text answer ("for my name change at school", "the income on my old certificate was wrong, I need it for a loan")
  // may name another detail: at a text field's question it is the answer, not a change.
  const textAnswer = !choosing && s.awaiting === 'value' && cur?.type === 'text';
  const asked = i.intent === 'change' && !(textAnswer && target.id !== cur?.id && longAnswer(i.text, target.used));
  // A detail named without "change": at the review ("the name", "નામ"), in answer to "Which detail?", or, while another
  // value is asked or read back, with words that ask for a change or say it is wrong ("no, the date is wrong").
  const loose = i.intent === 'no' || i.intent === 'unknown' || i.intent === 'value';
  const named = !!target.id && loose && (s.step === 'REVIEW' || choosing || (!textAnswer && target.sure && target.id !== cur?.id && changeCue(i.text)));
  if (i.intent === 'change' && !asked) return { as: { ...i, intent: 'value', field: undefined, value: undefined, fields: undefined } };
  if (!asked && !named) {
    // At the question of a confirmed name (being changed, or asked again after "go back"), "the surname is Mehta" or
    // "Rudra with two As" still corrects that name rather than becoming a whole new one.
    if (cur?.type === 'person_name' && s.awaiting === 'value' && !choosing && loose && isFilled(s, cur.id)) {
      const old = s.answers[cur.id];
      const r = correctName({ value: old.value, latin: old.latin ?? toLatin(old.value), local: old.local ?? toGujarati(old.value) }, i.text);
      if (r.kind === 'changed' || r.kind === 'point') return { out: reply(s, applyChange(s, sk, cur, i, [])) };
    }
    if (choosing) {
      // Not an answer to "Which detail?": a plain no calls it off; anything else is read as usual.
      if (i.intent === 'no' || saysOnlyNo(i.text)) return { out: reply(s, endEdit(s, 'kept')) };
      s.edit = edit.from ? { field: edit.from, back: edit.back } : null;
    }
    return null;
  }
  if (!target.id) {
    // "Change it" while a value is read back corrects that value.
    if (cur && s.awaiting === 'confirm' && !choosing && (!target.candidates.length || target.candidates.includes(cur.id))) return null;
    if (s.step === 'REVIEW') return { out: reply(s, [line(lang, 'review.change')]) };
    const filled = sk.fields.filter((f) => isFilled(s, f.id)).map((f) => f.id);
    const offer = target.candidates.filter((id) => filled.includes(id));
    if (!filled.length) return { out: reply(s, [line(lang, 'change.none'), ...promptFor({ ...s, edit: null })]) };
    s.edit = { field: null, back: edit?.back ?? snapshot(s), offer: offer.length ? offer : filled, ...(edit?.field ? { from: edit.field } : edit?.from ? { from: edit.from } : {}) };
    return { out: reply(s, [line(lang, 'change.which')]) };
  }
  const idx = sk.fields.findIndex((f) => f.id === target.id);
  const f = sk.fields[idx];
  if (cur && f.id === cur.id) {
    if (choosing) {
      // "Which detail?" answered with the one already on screen: carry on with it.
      s.edit = edit.from ? { field: edit.from, back: edit.back } : null;
      return { out: reply(s, promptFor(s)) };
    }
    // The value read back now: a correction of it (confirmStep reads "change" as "no, ...").
    if (s.awaiting === 'confirm') return null;
    // The question on screen: a confirmed value is changed in place ("change the surname to Shah" after "go back"); otherwise
    // the words are the answer ("the correct name is Aarav Patel", "change it to 16 August 2019").
    if (isFilled(s, f.id) || edit?.field === f.id) return { out: reply(s, applyChange(s, sk, f, i, target.used)) };
    const said = stripChangeWords(i.text, target.used);
    if (!said && !modelChangeValue(sk, f, i)) return { out: reply(s, promptFor(s)) };
    return { as: { ...i, intent: 'value', text: said, field: undefined } };
  }
  return { out: reply(s, startEdit(s, sk, idx, i, target.used)) };
}

/**
 * Which field a change is about. A field's own words (its label or the pack's words for it: "buyer", "tenement") come first;
 * then a tap or the model's target (`field`, or the field id it put in `fields`); then the kind of field ("the
 * name", "the surname"), which picks the value being read back or changed now, or the only filled field of that kind.
 */
function changeTarget(s: Session, sk: Skill, i: Interp): Target {
  const ids = sk.fields.map((f) => f.id);
  const m = matchField(sk, i.text);
  const base = { candidates: m.candidates, used: m.used };
  if (m.id && !m.byType) return { ...base, id: m.id, sure: true };
  // Only a change carries its own target: on any other label, `field` may be the offline rules' guess left by the merge.
  if (i.intent === 'change' && i.field && ids.includes(i.field)) return { ...base, id: i.field, sure: true };
  const tagged = i.intent === 'change' ? Object.keys(i.fields ?? {}).filter((id) => ids.includes(id)) : [];
  const cur = s.step === 'FIELDS' ? currentField(s) : null;
  if (tagged.length) return { ...base, id: tagged.find((id) => id !== cur?.id) ?? tagged[0], sure: true };
  if (m.id) return { ...base, id: m.id, sure: true };
  if (cur && m.candidates.includes(cur.id) && (s.awaiting === 'confirm' || s.edit?.field === cur.id || isFilled(s, cur.id))) return { ...base, id: cur.id, sure: false };
  const filled = m.candidates.filter((id) => isFilled(s, id));
  return { ...base, ...(filled.length === 1 ? { id: filled[0] } : {}), sure: false };
}

/** The new value the model copied out for a change (`fields[id]`, or `value`), only if it is in what was said. */
function modelChangeValue(sk: Skill, f: SkillField, i: Interp): string {
  const v = i.fields?.[f.id] ?? (i.value && !sk.fields.some((x) => x.id === i.value) ? i.value : '');
  return v && (!i.text || groundedIn(f.type, v, i.text)) ? v : '';
}

/** LONG_ANSWER_WORDS or more words left once the change words and the detail's words are gone: a sentence of its own, not a change. */
function longAnswer(text: string, used: string[]): boolean {
  return stripChangeWords(text, used).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= LONG_ANSWER_WORDS;
}

/** Where the person is now, to come back to once a change is kept or called off. */
function snapshot(s: Session): EditReturn {
  return {
    step: s.step === 'REVIEW' ? 'REVIEW' : 'FIELDS',
    fieldIdx: s.fieldIdx,
    awaiting: s.awaiting,
    pending: s.pending,
    pendingLatin: s.pendingLatin,
    pendingLocal: s.pendingLocal,
    fixing: s.fixing ?? null,
    ...(s.unsure ? { unsure: { ...s.unsure } } : {}),
  };
}

/** Goes to another field to change it, remembering where the person was. Says which detail it is, then reads back or asks. */
function startEdit(s: Session, sk: Skill, idx: number, i: Interp, used: string[]): Say[] {
  const f = sk.fields[idx];
  s.edit = { field: f.id, back: s.edit?.back ?? snapshot(s) };
  s.step = 'FIELDS';
  s.fieldIdx = idx;
  s.awaiting = 'value';
  clearPending(s);
  s.fixing = null;
  s.retries = 0;
  if (s.unsure && s.unsure.field !== f.id) delete s.unsure;
  delete s.prefill[f.id];
  return [line(s.lang, 'change.start', { field: t(s.lang, f.labelKey).replace(/[.।]+$/u, '') }), ...applyChange(s, sk, f, i, used)];
}

/**
 * The new value for a field being changed, from what was said: a part of a confirmed name ("the surname is Shah",
 * lib/corrections.ts), a part of a confirmed date ("the 16th"), or a whole new value; each is validated and read back.
 * With nothing new said, the field's question is asked, and the confirmed value stays until a new one is confirmed.
 */
function applyChange(s: Session, sk: Skill, f: SkillField, i: Interp, used: string[]): Say[] {
  const lang = s.lang;
  const old = isFilled(s, f.id) ? s.answers[f.id] : null;
  const said = stripChangeWords(i.text, used);
  const fromModel = modelChangeValue(sk, f, i);
  // Only the words that named the field are dropped for a name: "surname", "first name" and "father's name" stay for corrections.
  const nameSaid = i.text
    .split(/\s+/)
    .filter((w) => !used.includes(w.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}']+/gu, '')))
    .join(' ');
  const hold = (v: { value: string; latin?: string | null; local?: string | null }) => {
    s.awaiting = 'confirm';
    holdPending(s, v);
    s.fixing = null;
  };
  const ask = (): Say[] => {
    s.awaiting = 'value';
    clearPending(s);
    s.fixing = null;
    return [askSay(s, f)];
  };
  if (f.type === 'person_name') {
    if (old) {
      const was: NameValue = { value: old.value, latin: old.latin ?? toLatin(old.value), local: old.local ?? toGujarati(old.value) };
      if (meansWholeName(said) || meansWholeName(nameSaid)) return ask();
      let r = correctName(was, nameSaid);
      if (r.kind === 'unclear' && fromModel) r = correctName(was, fromModel);
      if (r.kind === 'changed') {
        hold(r.name);
        const spelled = spellChanged(nameWords(was), r.changed);
        // Heard unsurely, the new name is asked as "Did you say …?", with no "Got it".
        const heard = readbackHeard(s, f, i);
        return s.unsure?.field === f.id && s.unsure.pending ? heard : [line(lang, 'fix.got', { spelled }), ...readback(s, f, true)];
      }
      if (r.kind === 'point' || (r.kind === 'unclear' && !r.nothing)) {
        // "Change the surname": the confirmed name is read back part by part. "What should Patel be?"
        hold(was);
        const part = r.kind === 'point' ? r.spot : 'which';
        s.fixing = { field: f.id, pending: was.value, part };
        return fixPrompt(s, part);
      }
    }
    const p = (fromModel && parseByType('person_name', fromModel)) || (said ? parseByType('person_name', said) : null);
    if (p) {
      hold(nameParsed(p));
      return readbackHeard(s, f, i);
    }
    return ask();
  }
  for (const c of [fromModel, f.type === 'text' ? said : i.text]) {
    const p = c ? parseByType(f.type, c) : null;
    if (p) {
      hold(p);
      return readbackHeard(s, f, i);
    }
  }
  // "Change the date to the 16th": only that part of the confirmed date changes.
  const date = f.type === 'date' && old ? correctDate(old.value, i.text) ?? (fromModel ? correctDate(old.value, fromModel) : null) : null;
  if (date) {
    hold({ value: date });
    return readbackHeard(s, f, i);
  }
  return ask();
}
