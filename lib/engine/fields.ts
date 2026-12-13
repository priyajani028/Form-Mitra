/**
 * The details step (FIELDS): ask a field, parse what was said, read it back, and keep it only after a yes. Includes the
 * low-confidence ladder ("Did you say …?", "please say it slowly", then typing after TRIES_BEFORE_TYPING tries), name
 * corrections at a read-back ("no, Rudra with two As"), and the way back after a change (endEdit). Entry: fieldsStep.
 */
import type { Interp, NameSpot, Out, Say, Session, Skill, SkillField } from '../types';
import { correctDate, correctName, meansWholeName, type NameCorrection, type NameValue, nameWords, spellWord } from '../corrections';
import { isCheckIn } from '../faq';
import { plainYesNo, saysOnlyNo, stripChangeWords, stripPolarity } from '../intents';
import { nameForms, parseByType, type Parsed } from '../parsers';
import { spellLetters, toGujarati, toLatin } from '../speller';
import { ASK_BELOW, FLAG_BELOW, TRIES_BEFORE_TYPING } from '../thresholds';
import { clearPending, clone, currentField, holdPending, line, pendingName, reply, skillOf } from './core';
import { activeFix, missingFields, offersTyping } from './view';
import { askSay, doubtReadback, fixPrompt, promptFor, readback, retryLine, reviewSays } from './prompts';
import { answered, checkInTurn, questionInValue } from './questions';

/** Remembers values the person gave before their turn (a name and a date in one breath), after checking each with its parser. */
export function absorb(s: Session, sk: Skill, i: Interp): void {
  const skip = s.step === 'FIELDS' && s.awaiting === 'value' ? currentField(s)?.id : undefined;
  const found: Record<string, string> = { ...(i.fields ?? {}) };
  // Dates and registration numbers are recognisable inside a longer sentence, with no model needed.
  if (s.step === 'FIELDS' && s.awaiting === 'value') {
    for (const f of sk.fields) if ((f.type === 'date' || f.type === 'regno') && f.id !== skip && found[f.id] === undefined) found[f.id] = i.text;
  }
  for (const f of sk.fields) {
    const raw = found[f.id];
    if (raw === undefined || f.id === skip || s.answers[f.id]?.confirmed) continue;
    const p = parseByType(f.type, raw);
    if (p && (f.type !== 'text' || i.fields?.[f.id] !== undefined)) s.prefill[f.id] = { value: p.value, latin: p.latin, local: p.local };
  }
}

/** Starts asking the field at s.fieldIdx. A value heard earlier is read back instead of asked again. */
function enterField(s: Session): Say[] {
  const f = currentField(s);
  if (!f) return [];
  const pre = s.prefill[f.id];
  s.retries = 0;
  if (pre && !s.answers[f.id]?.confirmed) {
    delete s.prefill[f.id];
    s.awaiting = 'confirm';
    holdPending(s, pre);
    return [line(s.lang, 'prefill.heard'), ...readback(s, f)];
  }
  s.awaiting = 'value';
  clearPending(s);
  return [askSay(s, f)];
}

/** The details start, at the first field. */
export function startFields(s: Session): Say[] {
  s.step = 'FIELDS';
  s.fieldIdx = 0;
  return enterField(s);
}

/** After a value is kept (or left blank): back to where the person was if it was a change, else on to the next question. */
function afterField(s: Session): Say[] {
  clearPending(s);
  s.fixing = null;
  s.retries = 0;
  if (s.edit) return endEdit(s, 'saved');
  return nextField(s);
}

/** The next question that has no confirmed answer yet (one changed earlier is not asked again), or the review after the last. */
function nextField(s: Session): Say[] {
  const sk = skillOf(s)!;
  let next = s.fieldIdx + 1;
  while (next < sk.fields.length && s.answers[sk.fields[next].id]?.confirmed) next += 1;
  if (next >= sk.fields.length) {
    s.step = 'REVIEW';
    return reviewSays(s);
  }
  s.fieldIdx = next;
  return enterField(s);
}

/**
 * The end of a change: back to exactly where the person was (the question or read-back they were on, or the review), never
 * an early jump to the review. `kept` means it was called off and nothing changed.
 */
export function endEdit(s: Session, how: 'saved' | 'kept'): Say[] {
  const back = s.edit?.back;
  s.edit = null;
  s.retries = 0;
  s.fixing = null;
  if (!back || back.step === 'REVIEW') {
    s.step = 'REVIEW';
    s.awaiting = 'value';
    clearPending(s);
    if (how === 'saved') return reviewSays(s);
    return [line(s.lang, 'change.kept'), line(s.lang, missingFields(s).length ? 'review.missing' : 'review.done')];
  }
  s.step = 'FIELDS';
  s.fieldIdx = back.fieldIdx;
  s.awaiting = back.awaiting;
  s.pending = back.pending;
  s.pendingLatin = back.pendingLatin;
  s.pendingLocal = back.pendingLocal;
  s.fixing = back.fixing ?? null;
  if (back.unsure) s.unsure = back.unsure;
  else if (s.unsure && s.unsure.field !== currentField(s)?.id) delete s.unsure;
  const lead = line(s.lang, how === 'kept' ? 'change.kept' : 'change.back');
  const f = currentField(s);
  // The question they were on has been answered meanwhile: go on from it.
  if (f && s.awaiting === 'value' && s.answers[f.id]?.confirmed) return [lead, ...nextField(s)];
  if (s.awaiting === 'confirm' && !s.pending) s.awaiting = 'value';
  return [lead, ...promptFor(s)];
}

/**
 * A detail's question or its read-back. "I don't know" or "skip" leaves it blank (a confirmed value is kept). At a
 * read-back the answer goes to confirmUnsure; at the question the value is parsed and read back, or Mitra says it did not
 * catch it (offering typing after TRIES_BEFORE_TYPING tries). A question said instead of a value is answered.
 */
export function fieldsStep(s: Session, i0: Interp): Out {
  const lang = s.lang;
  const f = currentField(s)!;
  let i = i0;

  // At a read-back, "नहीं है" or "નથી" turns the value down; it never skips the field.
  if (s.awaiting === 'confirm' && i.intent === 'dont_have') i = { ...i, intent: 'no' };
  if (i.intent === 'dont_have' || i.intent === 'skip') {
    // A value already confirmed (asked again after "go back") is never wiped by "I don't know": it is kept, and the form goes on.
    if (s.answers[f.id]?.confirmed && s.answers[f.id].value) return reply(s, [line(lang, 'change.kept'), ...afterField(s)]);
    s.answers[f.id] = { value: '', confirmed: false, skipped: true };
    const say = afterField(s);
    return reply(s, [line(lang, 'help.dont_have'), ...say]);
  }

  if (s.awaiting === 'confirm') {
    // A question at a read-back ("આ શેના માટે જોઈએ?") is answered, never taken as a corrected value, whatever its label.
    const asked = i.intent === 'value' || i.intent === 'unknown' ? questionInValue(f, i) : null;
    if (asked) return isCheckIn(asked.faq) ? checkInTurn(s, asked) : reply(s, answered(s, asked));
    return confirmUnsure(s, f, i);
  }
  s.fixing = null; // a name correction never outlives its read-back

  // awaiting a value
  if (i.intent === 'value' || i.intent === 'unknown' || i.intent === 'yes' || i.intent === 'no' || i.intent === 'set') {
    const asked = questionInValue(f, i);
    if (asked) return isCheckIn(asked.faq) ? checkInTurn(s, asked) : reply(s, answered(s, asked));
    const parsed = parseValue(f, i);
    if (parsed) {
      s.awaiting = 'confirm';
      holdPending(s, parsed);
      s.retries = 0;
      return reply(s, readbackHeard(s, f, i));
    }
    s.retries += 1;
    // After "please say it slowly", an unclear value is the second failure too.
    if (s.unsure?.field === f.id && s.unsure.misses >= 1) s.unsure.misses += 1;
    const say: Say[] = [line(lang, `invalid.${f.type}`)];
    if (offersTyping(s)) say.push(retryLine(s, f));
    return reply(s, say, 'confused');
  }
  return reply(s, promptFor(s));
}

/** A value for this field from what came in: a field the model tagged, then its value, then the whole sentence. */
function parseValue(f: SkillField, i: Interp): Parsed | null {
  if (i.intent === 'set') {
    const latin = (i.latin ?? '').trim();
    const local = (i.local ?? '').trim();
    if (!latin && !local) return null;
    const value = local || latin;
    return { value, latin: (latin || toLatin(local)).toUpperCase(), local: local || toGujarati(latin) };
  }
  const candidates = [i.fields?.[f.id], i.value, i.text].filter((x): x is string => !!x);
  for (const c of candidates) {
    const p = parseByType(f.type, c);
    if (p) return f.type === 'person_name' ? nameParsed(p) : p;
  }
  return null;
}

/** A parsed name with both spellings: a missing Latin or Gujarati spelling is filled in from the value. */
export function nameParsed(p: Parsed): Parsed {
  return p.latin && p.local ? p : { value: p.value, ...nameForms(p.value) };
}

/** Speech recognition below FLAG_BELOW. A value typed or tapped carries no confidence and counts as sure. */
const heardUnsurely = (i: Interp): boolean => i.intent !== 'set' && i.confidence !== undefined && i.confidence < FLAG_BELOW;

/** Low-confidence ladder, step 1: a value heard unsurely is read back as "Did you say …?". Either way it still needs a yes. */
export function readbackHeard(s: Session, f: SkillField, i: Interp): Say[] {
  const misses = s.unsure?.field === f.id ? s.unsure.misses : 0;
  if (!heardUnsurely(i)) {
    if (s.unsure?.field === f.id) s.unsure.pending = false;
    return readback(s, f);
  }
  s.unsure = { field: f.id, pending: true, misses };
  return doubtReadback(s, f);
}

/**
 * Low-confidence ladder, steps 2 and 3: a plain "no" to a value heard unsurely asks the person to say it slowly;
 * the second time, Mitra offers typing and the desk helper. Everything else is the normal read-back answer.
 */
function confirmUnsure(s: Session, f: SkillField, i: Interp): Out {
  const doubt = s.unsure?.field === f.id ? s.unsure : undefined;
  // "No" with no new value in it ("no", "no, that's wrong") is a miss; "no, it is Aarav" is a correction.
  const plainNo = plainNoTo(s, f, i);
  // A yes or no heard too unsurely to act on (below ASK_BELOW) is asked again; the value keeps waiting.
  if ((i.intent === 'yes' || plainNo) && i.confidence !== undefined && i.confidence < ASK_BELOW) {
    return reply(s, [line(s.lang, 'confirm.unsure'), ...(doubt?.pending ? doubtReadback(s, f) : readback(s, f))], 'confused');
  }
  if (doubt?.pending && plainNo) {
    s.awaiting = 'value';
    clearPending(s);
    s.unsure = { field: f.id, pending: false, misses: doubt.misses + 1 };
    if (s.unsure.misses < TRIES_BEFORE_TYPING) return reply(s, [line(s.lang, 'unsure.slow'), askSay(s, f)], 'speaking', { slow: true });
    return reply(s, [retryLine(s, f)], 'confused');
  }
  // A plain "no" to a sure read-back goes on to confirmStep: for a name of two or more words it asks which part is wrong.
  const beforeIdx = s.fieldIdx;
  const before = s.pending;
  const out = confirmStep(s, f, i);
  const n = out.session;
  // The value was kept, and its doubt with it. A yes to "which part is wrong?" keeps nothing, so the doubt stays.
  if (n.step !== 'FIELDS' || n.fieldIdx !== beforeIdx) {
    if (n.unsure?.field === f.id) delete n.unsure;
    return out;
  }
  if (n.awaiting !== 'confirm') return out;
  if (n.pending !== before) {
    // A spoken correction is judged like any other value: heard unsurely, the ladder carries on from here.
    if (heardUnsurely(i)) n.unsure = { field: f.id, pending: true, misses: doubt?.misses ?? 0 };
    else if (doubt) doubt.pending = false;
  }
  // Whatever is read back while the value is in doubt is asked as "Did you say …?".
  return n.unsure?.field === f.id && n.unsure.pending ? asDoubt(out, f) : out;
}

/** "No" with nothing new in it ("no", "no, that's wrong"). For a name, anything that says nothing about the name. */
function plainNoTo(s: Session, f: SkillField, i: Interp): boolean {
  if (i.intent !== 'no') return false;
  if (f.type === 'person_name') {
    const r = correctName(pendingName(s), i.text || i.value || '');
    return r.kind === 'unclear' && !!r.nothing;
  }
  if (saysOnlyNo(i.text)) return true; // "no, that's wrong" is never a new purpose or place
  const rest = stripPolarity(i.text);
  if (f.type === 'date' && s.pending && correctDate(s.pending, rest)) return false; // "no, the 16th"
  return !parseValue(f, { ...i, intent: 'value', text: rest, value: undefined });
}

/** The same turn with its read-back asked as "Did you say …?", for a value heard unsurely. "Got it" is dropped: it was not sure. */
function asDoubt(out: Out, f: SkillField): Out {
  const isReadback = (x: Say) => x.key.startsWith('readback.') && !x.key.startsWith('readback.unsure');
  if (!out.say.some(isReadback)) return out;
  return { ...out, say: [...out.say.filter((x) => !isReadback(x) && x.key !== 'fix.got'), ...doubtReadback(out.session, f)] };
}

/**
 * The answer at a read-back: a yes keeps the value; a no with a new value, a part of a date or a name correction reads the
 * new value back; a plain no asks for it again; "spell it" spells the name.
 */
function confirmStep(s: Session, f: SkillField, i0: Interp): Out {
  const lang = s.lang;
  // A change aimed at this value is a correction of it, handled like "no, ...".
  const i: Interp = i0.intent === 'change' ? { ...i0, intent: 'no' } : i0;
  if (i.intent === 'spell' && f.type === 'person_name') {
    const latin = s.pendingLatin ?? toLatin(s.pending ?? '');
    const spelled = latin.split(/\s+/).map((w) => spellLetters(w).join(', ')).join(' . ');
    return reply(s, [line(lang, 'name.spell', { spelled }), ...readback(s, f)]);
  }
  // Names: "no, Rudra with two As", "the surname is Shah". The words decide, whatever label the sentence got.
  const named = f.type === 'person_name' && i.intent !== 'set' ? nameStep(s, f, i) : null;
  if (named) return named;
  if (i.intent === 'yes') {
    s.answers[f.id] = { value: s.pending ?? '', confirmed: true, latin: s.pendingLatin ?? undefined, local: s.pendingLocal ?? undefined };
    const say = afterField(s);
    return reply(s, say, (s.step as string) === 'REVIEW' ? 'happy' : 'speaking');
  }
  // "no, it is B 2019 04821", a bare new value, or two typed spellings: all count as a correction, never as a dead end.
  let candidate: Interp = i;
  if (i.intent === 'no') {
    const rest = stripPolarity(i.text);
    // "Change the purpose to school fees" at its read-back: only "school fees" can be the new text.
    candidate = { ...i, intent: 'value', text: f.type === 'text' && i0.intent === 'change' ? stripChangeWords(rest) : rest, value: undefined };
    if (!rest || saysOnlyNo(i.text)) return plainNo(s, f);
  }
  const valueLike = candidate.intent === 'value' || candidate.intent === 'unknown' || candidate.intent === 'set';
  // Yes and no words that decided nothing ("ચાલશે?", "theek hai?", "haan nahi") are never a new value.
  if (candidate.intent === 'unknown' && plainYesNo(candidate.text)) return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
  if (valueLike && (f.type !== 'person_name' || candidate.intent === 'set')) {
    const parsed = parseValue(f, candidate);
    if (parsed) {
      holdPending(s, parsed);
      s.fixing = null;
      return reply(s, readback(s, f));
    }
    // "No, the 16th", "No, September" or "no, sixteenth": only that part of the date changes.
    const date = f.type === 'date' && s.pending ? correctDate(s.pending, candidate.text) : null;
    if (date) {
      s.pending = date;
      return reply(s, readback(s, f));
    }
  }
  // A no with nothing usable after it ("no, wrong number", "change the date") is a plain no: ask for the value again.
  if (i.intent === 'no') return plainNo(s, f);
  return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * A plain no to a read-back ("no", "No, that's wrong", "ના, ખોટું છે", "गलत है"): the value is asked for again. The second
 * time for the same field, Mitra offers the keypad or typing and the desk helper instead (the failure ladder).
 */
function plainNo(s: Session, f: SkillField): Out {
  s.awaiting = 'value';
  clearPending(s);
  s.fixing = null;
  const misses = (s.unsure?.field === f.id ? s.unsure.misses : 0) + 1;
  s.unsure = { field: f.id, pending: false, misses };
  if (misses >= TRIES_BEFORE_TYPING) return reply(s, [retryLine(s, f)], 'confused');
  return reply(s, [askSay(s, f)]);
}

/**
 * A spoken correction of a name at its read-back. It applies to the person's own words whether the sentence was
 * labelled no, value or unknown, and never confirms: the corrected name is read back and still needs a yes.
 * Returns null when this turn is not a correction (a plain yes, a bare no to a one-word name, another intent).
 */
function nameStep(s: Session, f: SkillField, i: Interp): Out | null {
  const lang = s.lang;
  const fix = activeFix(s, f);
  const focus = fix && fix !== 'which' ? fix : undefined;
  const cur = pendingName(s);
  const words = nameWords(cur);
  const text = i.text || i.value || '';
  const rest = stripPolarity(text);
  const ask = (part: 'which' | NameSpot) => {
    s.fixing = { field: f.id, pending: s.pending ?? '', part };
    return fixPrompt(s, part);
  };
  let r: NameCorrection;
  if (i.intent === 'yes') {
    // "Yes, but the surname is Shah" still corrects; a plain yes keeps the value.
    r = rest ? correctName(cur, text, { focus, strict: true, choosing: fix === 'which' }) : { kind: 'unclear' };
    if (r.kind === 'unclear') {
      if (!fix) return null;
      // A yes to "which part is wrong?" is not a yes to the name: read it back again.
      s.fixing = null;
      return reply(s, readback(s, f));
    }
  } else if (i.intent === 'no' || i.intent === 'value' || i.intent === 'unknown') {
    // "The whole name", "both", "આખું", "पूरा": every word is wrong, so the whole name is asked for again.
    if (rest && meansWholeName(rest)) {
      s.retries = 0;
      return plainNo(s, f);
    }
    // "No, that's wrong" and "गलत है" say nothing more than a bare no.
    if (!rest || (i.intent === 'no' && saysOnlyNo(text))) {
      // A bare no: ask which part is wrong, so the rest of the name is not lost. A second bare no asks for the whole name.
      if (fix || words.length < 2) return null;
      s.retries = 0;
      return reply(s, ask('which'));
    }
    const opts = { focus, choosing: fix === 'which' };
    r = correctName(cur, text, opts);
    if (r.kind === 'unclear' && i.value && i.value !== text) r = correctName(cur, i.value, opts);
  } else return null;

  if (r.kind === 'changed') {
    holdPending(s, r.name);
    s.fixing = null;
    s.retries = 0;
    return reply(s, [line(lang, 'fix.got', { spelled: spellChanged(words, r.changed) }), ...readback(s, f, true)]);
  }
  // A reply that says nothing about the name ("next", "go ahead") is not a correction: ask for a yes or no, as at any read-back.
  if (r.kind === 'unclear' && r.nothing && !fix && i.intent !== 'no') return reply(s, [line(lang, 'yesno.unclear'), ...readback(s, f)], 'confused');
  s.retries = r.kind === 'point' ? 0 : s.retries + 1;
  if (r.kind === 'point') return reply(s, ask(r.spot));
  if (words.length < 2) return reply(s, [line(lang, 'invalid.person_name')], 'confused');
  const say = ask(focus ?? 'which');
  if (s.retries >= TRIES_BEFORE_TYPING) say.push(line(lang, 'noheard2'));
  return reply(s, say, 'confused');
}

/**
 * The words of a corrected name that changed, spelled letter by letter for "Got it: …". A change only in the Gujarati or
 * Hindi spelling has no new letters to spell, so that word is said as is.
 */
export function spellChanged(oldWords: NameValue[], changed: NameValue[]): string {
  const old = new Set(oldWords.map((w) => w.latin));
  return changed.map((w) => (old.has(w.latin) ? w.value : spellWord(w.latin) || w.value)).join(', ');
}

/** A tap on one word of the name at its read-back: Mitra asks for that word again. */
export function pickNamePart(s0: Session, idx: number): Out {
  const s = clone(s0);
  const f = currentField(s);
  if (!f || f.type !== 'person_name' || s.step !== 'FIELDS' || s.awaiting !== 'confirm' || !s.pending || !nameWords(pendingName(s))[idx]) return reply(s, promptFor(s));
  s.fixing = { field: f.id, pending: s.pending, part: { at: idx } };
  s.retries = 0;
  return reply(s, fixPrompt(s, { at: idx }));
}
