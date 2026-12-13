/**
 * What the screens read from a session, changing nothing: how a value is shown and said, what is missing, the progress bar,
 * whether a yes or no is expected, the stops (a failed rule, a paper the form cannot do without), the name being corrected,
 * the change chips, the papers checklist and the QR code.
 */
import type { Answer, NameSpot, Session, Skill, SkillDoc, SkillField } from '../types';
import { nameWords } from '../corrections';
import { t } from '../i18n';
import { altsOf, mustHave, paperStates, type PaperState } from '../papers';
import { formatDate, groupIndian, nameForms } from '../parsers';
import { TRIES_BEFORE_TYPING } from '../thresholds';
import { currentField, docOf, isFilled, optionalDoc, pendingName, skillOf } from './core';

/** The progress bar has one stage per rule question and per field, plus one for the papers step and one for the review. */
const PAPERS_STAGE = 1;
const REVIEW_STAGE = 1;

/** Every QR code says the form is a sample, as the printout's watermark does. */
const QR_SAMPLE_MARK = 'true';

/** What the screen and the voice show for a stored value. */
export interface ValueView {
  display: string;
  spoken: string;
  parts: string[];
  /** Names: the Gujarati and English spellings, shown on two lines. */
  names?: { local: string; latin: string };
}

type ValueLike = Pick<Answer, 'value'> & { latin?: string | null; local?: string | null };

/** How a value is shown on screen and said aloud, by its field's type. */
export function describeValue(s: Session, field: SkillField, v: ValueLike): ValueView {
  const lang = s.lang;
  const value = v.value;
  // A private number never goes into what Mitra says (Say.text may be sent to a voice service): only its last four digits.
  if (field.sensitive) {
    const tail = value.replace(/\D/g, '').slice(-4).split('').join(' ');
    return { display: value, spoken: t(lang, 'privacy.ending', { digits: tail }), parts: [value] };
  }
  switch (field.type) {
    case 'regno': {
      const [letter, year, serial] = value.split('/');
      return { display: value, spoken: `${letter}, ${year}, ${Array.from(serial ?? '').join(' ')}`, parts: [letter, year, serial].filter(Boolean) as string[] };
    }
    case 'date': {
      const d = formatDate(value, lang);
      return { display: d, spoken: d, parts: [] };
    }
    case 'amount': {
      const g = groupIndian(value);
      return { display: `₹ ${g}`, spoken: `${g} ${t(lang, 'unit.rupees')}`, parts: [`₹ ${g}`] };
    }
    case 'text': {
      // A free text typed or heard in lower case ("scholarship", "birth") starts with a capital, as the other values do.
      const shown = /^[a-z]/.test(value) ? value.charAt(0).toUpperCase() + value.slice(1) : value;
      return { display: shown, spoken: shown, parts: [shown] };
    }
    case 'digits': {
      // Read in groups of four, digit by digit, so a long number is easy to check by ear and by eye.
      const groups = value.match(/.{1,4}/g) ?? [value];
      return { display: groups.join(' '), spoken: groups.map((g) => Array.from(g).join(' ')).join(', '), parts: groups };
    }
    case 'person_name':
    default: {
      // A name (and any type a pack might add): both spellings, from the stored ones or made from the value.
      const forms = v.latin && v.local ? { latin: v.latin, local: v.local } : nameForms(value);
      const same = forms.latin.toLowerCase() === forms.local.toLowerCase();
      return { display: same ? forms.local : `${forms.local}\n${forms.latin}`, spoken: value, parts: [], names: forms };
    }
  }
}

/** What Mitra says for a stored value, in the review's rows: empty when the field was skipped or has no value. */
export function spokenValue(s: Session, field: SkillField): string {
  const a = s.answers[field.id];
  if (!a || a.skipped || !a.value) return '';
  return describeValue(s, field, a).spoken;
}

/** Compact on-screen text for a stored value (summary list). Names show both spellings. */
export function rowDisplay(s: Session, field: SkillField): string {
  const a = s.answers[field.id];
  if (!a || a.skipped || !a.value) return '';
  return describeValue(s, field, a).display.replace(/\n/g, ' · ');
}

/** The papers the form needs that the person said they do not have. An optional paper is never missing. */
export function missingDocs(s: Session): string[] {
  const sk = skillOf(s);
  return sk ? sk.documents.filter((d) => s.docs[d.id] === false && !optionalDoc(d)).map((d) => d.id) : [];
}

/** The form's fields with no confirmed answer, skipped ones included. */
export function missingFields(s: Session): string[] {
  const sk = skillOf(s);
  if (!sk) return [];
  return sk.fields.filter((f) => !s.answers[f.id] || !s.answers[f.id].confirmed).map((f) => f.id);
}

/** Total and current position for the progress bar. */
export function progress(s: Session): { n: number; total: number } {
  const sk = skillOf(s);
  const gates = sk?.gates.length ?? 0;
  const fields = sk?.fields.length ?? 0;
  const total = gates + PAPERS_STAGE + fields + REVIEW_STAGE;
  let n = 0;
  if (s.step === 'WELCOME' || s.step === 'REQUEST') n = 0;
  else if (s.step === 'GATES') n = s.gateIdx;
  else if (s.step === 'DOCS') n = gates;
  else if (s.step === 'FIELDS') n = gates + PAPERS_STAGE + s.fieldIdx;
  else n = total;
  return { n, total };
}

/** Mitra is waiting for a yes or no: the offline rules read the answer that way, and the screen offers yes and no buttons. */
export function expectsYesNo(s: Session): boolean {
  // Stopped at a failed rule check, Mitra has just offered the desk helper: a "yes" takes the offer.
  if (s.blocked) return true;
  // Mitra has offered to switch to another form.
  if (s.switchTo) return true;
  if (s.step === 'REQUEST' || s.step === 'GATES' || s.step === 'DOCS' || s.step === 'REVIEW') return true;
  if (s.step === 'FIELDS' && s.awaiting === 'confirm') return true;
  return false;
}

/** Mitra keeps listening after a failed rule check too, so "go back", "why" or "help" can be said. */
export function expectsInput(s: Session): boolean {
  return s.step !== 'PRINT';
}

/** After a second failed try at a field (unclear, or an unsure value turned down twice), the screen offers typing and the desk helper. */
export function offersTyping(s: Session): boolean {
  const f = currentField(s);
  if (s.step !== 'FIELDS' || !f || s.awaiting !== 'value') return false;
  return s.retries >= TRIES_BEFORE_TYPING || (s.unsure?.field === f.id && s.unsure.misses >= TRIES_BEFORE_TYPING);
}

/** The rule question the person did not pass, while they are stopped at it. */
export function failedGate(s: Session): Skill['gates'][number] | null {
  return s.blocked && s.step === 'GATES' ? skillOf(s)?.gates[s.gateIdx] ?? null : null;
}

/**
 * The paper the form is stopped at, while it is: a paper the form cannot be done without (lib/papers.ts mustHave), said to be
 * missing, with nothing brought in its place (none listed, or every one listed said to be missing too). Its questions are
 * never asked and its picture never shown: the form ends here as at a failed rule check, with the desk helper offered, a way
 * back ("I have it after all") and the countdown to the start.
 */
export function paperStop(s: Session): SkillDoc | null {
  if (!s.blocked || s.step !== 'DOCS') return null;
  const sk = skillOf(s);
  const miss = sk?.documents.filter((d) => s.docs[d.id] === false && mustHave(sk, d)) ?? [];
  return miss.find((d) => !altsOf(d).length) ?? miss[0] ?? null;
}

/** The paper the person is being asked about right now at the papers step: the one whose alternatives are offered, or the one asked by name. */
export function contextDoc(s: Session): SkillDoc | null {
  const sk = skillOf(s);
  const stopped = paperStop(s);
  if (stopped) return stopped;
  if (s.altAsk) return docOf(sk, s.altAsk.doc);
  return s.step === 'DOCS' && s.docMode === 'each' ? sk?.documents[s.docIdx] ?? null : null;
}

/** The name correction in progress, if it still belongs to this field and this pending value. */
export function activeFix(s: Session, f: SkillField): 'which' | NameSpot | null {
  const x = s.fixing;
  if (!x || f.type !== 'person_name' || s.step !== 'FIELDS' || s.awaiting !== 'confirm' || x.field !== f.id || x.pending !== s.pending) return null;
  return x.part;
}

/** While a name is being corrected: its words as tap targets, and the one being asked about. Null otherwise. */
export function nameFix(s: Session): { words: { local: string; latin: string }[]; chosen: number | null } | null {
  const f = currentField(s);
  const fix = f ? activeFix(s, f) : null;
  if (!fix) return null;
  return { words: nameWords(pendingName(s)).map((w) => ({ local: w.local, latin: w.latin })), chosen: fix === 'which' || fix.insert ? null : fix.at };
}

/** While "Which detail do you want to change?" waits: the filled fields to offer as chips, with their values. Empty otherwise. */
export function changeChoices(s: Session): { id: string; label: string; value: string }[] {
  const sk = skillOf(s);
  if (!sk || s.step !== 'FIELDS' || !s.edit || s.edit.field !== null) return [];
  const ids = s.edit.offer?.length ? s.edit.offer : sk.fields.filter((f) => isFilled(s, f.id)).map((f) => f.id);
  return sk.fields.filter((f) => ids.includes(f.id)).map((f) => ({ id: f.id, label: t(s.lang, f.labelKey), value: rowDisplay(s, f) }));
}

/**
 * The papers to bring, for the print page and the review card. `optional` marks a paper needed only if the person has it;
 * `alt` the kind of paper they bring in its place ("Ration card (instead of Address proof)").
 */
export function checklist(s: Session): { id: string; labelKey: string; have: boolean; optional?: boolean; alt?: string }[] {
  const sk = skillOf(s);
  if (!sk) return [];
  return paperStates(sk, s).map((p, n) => {
    const d = sk.documents[n];
    return { id: d.id, labelKey: d.labelKey, have: p.status === 'have' || p.status === 'alt', ...(optionalDoc(d) ? { optional: true } : {}), ...(p.alt ? { alt: p.alt } : {}) };
  });
}

/**
 * Where each of the form's papers stands: there, covered by something brought instead (`alt`, a kind id from
 * skills/papers.json), missing, or not answered yet. In the form's order. For anything that records the outcome.
 */
export function paperStatus(s: Session): { id: string; status: PaperState; alt?: string }[] {
  return paperStates(skillOf(s), s);
}

/** The QR code's text: the form's id and the values its pack lists (names in Latin letters), never a private number. */
export function qrPayload(s: Session, sk: Skill | null = skillOf(s)): string {
  if (!sk) return '';
  const data: Record<string, string> = {};
  for (const key of sk.print.qrFields) {
    if (key === 'service') data.service = sk.id;
    // A private number never goes in the QR, even when a pack lists it there.
    else if (sk.fields.find((f) => f.id === key)?.sensitive) continue;
    else {
      const a = s.answers[key];
      if (a && a.value) data[key] = a.latin ?? a.value;
    }
  }
  data.sample = QR_SAMPLE_MARK;
  return JSON.stringify(data);
}
