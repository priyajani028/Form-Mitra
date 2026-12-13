import type { Session, SkillField } from './types';
import type { TurnSource } from './turn';
import { currentField, expectsInput } from './engine';
import { keypadOnly } from './privacy';

/**
 * The quiet typing box (app/start/page.tsx): which input suits what Mitra is asking, and the small conversions that keep a typed
 * or picked value in a shape the engine already parses. Nothing here decides anything; the engine still reads every value.
 */

/**
 * Whether Mitra listens for an answer now. Never in keyboard mode: the typing box is open, the person types or taps, and
 * only the mic brings voice back. Otherwise whenever an answer is expected, as always.
 */
export function listensNow(s: Session, keyboard: boolean): boolean {
  return !keyboard && expectsInput(s);
}

/**
 * What follows once Mitra has said her lines: the keypad for a private number (typed, never listened for), listening for
 * the answer, or nothing. Nothing when the lines were cut short (a tap, a keystroke or a new turn took over), nothing after
 * "wait a moment" (`paused`: Out.pause; the mic brings her back), and no listening in keyboard mode.
 */
export function afterSpeech(s: Session, done: boolean, keyboard: boolean, paused = false): 'keypad' | 'listen' | 'none' {
  if (!done || paused) return 'none';
  if (s.step === 'FIELDS' && s.awaiting === 'value' && keypadOnly(currentField(s))) return 'keypad';
  return listensNow(s, keyboard) ? 'listen' : 'none';
}

/**
 * Keyboard mode after an answer is sent. Only the typing box turns it on (it is open, so it is already on); a keypad entry,
 * a tap or a spoken answer leaves it as it was. A voice user who taps in a registration number on the keypad keeps
 * listening as before.
 */
export function keyboardAfterSend(source: TurnSource, keyboard: boolean): boolean {
  return source === 'typed' || keyboard;
}

/**
 * Whether a keystroke in the typing box stops Mitra's speech: yes for a reply or a prompt ("I didn't hear you" is said while
 * the mic is idle), but not while a sent answer is being worked on ('processing'), when the only speech is the holding line
 * ("Okay…"): cutting it would let the reply open with a second acknowledgement.
 */
export function keyStopsSpeech(phase: 'idle' | 'listening' | 'processing' | 'speaking'): boolean {
  return phase !== 'processing';
}

/** What the typing box shows: the number keypad, a date, a number, or plain words. */
export type InputKind = 'keypad' | 'date' | 'numeric' | 'text';

/** The field whose value is being asked right now, or null (a yes/no question, a rule, the papers, the review). */
function askedField(s: Session): SkillField | null {
  return s.step === 'FIELDS' && s.awaiting === 'value' && !s.blocked ? currentField(s) : null;
}

/**
 * The input for this moment: the keypad for a private number or a registration number (as the mic already does), a date
 * box for dates, the number keyboard for digits and amounts, plain text for names, free text and every other question.
 */
export function inputKindFor(s: Session): InputKind {
  return inputKindForField(askedField(s));
}

/** The input for a field whose value is asked (null: any other question). */
export function inputKindForField(f: SkillField | null | undefined): InputKind {
  if (!f) return 'text';
  if (f.type === 'regno' || keypadOnly(f)) return 'keypad';
  if (f.type === 'date') return 'date';
  if (f.type === 'digits' || f.type === 'amount') return 'numeric';
  return 'text';
}

/**
 * A date typed on the number keyboard: slashes go in as the digits come ("15081990" shows as "15/08/1990"), so a phone
 * with no "/" key still gives text the date reader parses. Anything with a letter in it ("15 August 1990") is left as it
 * is, and so is a deletion, so backspace over a slash works.
 */
export function formatDateTyping(prev: string, next: string): string {
  if (next.length < prev.length) return next;
  // A whole date already: more digits after the year are not taken.
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(prev) && /^\d+$/.test(next.slice(prev.length)) && next.startsWith(prev)) return prev;
  // Only digits so far: "150" shows as "15/0", "15081990" as "15/08/1990".
  if (/^\d+$/.test(next)) {
    const d = next.slice(0, 8);
    if (d.length <= 2) return d;
    if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
    return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  }
  // The day typed with its own slash, then the month runs on: "15/081" shows as "15/08/1".
  const m = /^(\d{1,2})\/(\d{2})(\d)$/.exec(next);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  // Anything else ("15/8/1990", "15-08-1990", "15 August 1990") is kept as typed.
  return next;
}

/** A native date picker's value ("1990-08-15") as the person would write it ("15/08/1990"); anything else as it is. */
export function dateInputToText(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}
