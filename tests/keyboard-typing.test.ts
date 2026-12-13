import { describe, expect, it } from 'vitest';
import { sessionAt } from '../scripts/doctor-routing';
import { parseDate } from '../lib/parsers';
import { currentField, step } from '../lib/engine';
import { prepareTurn, type TurnSource } from '../lib/turn';
import type { Lang } from '../lib/types';
import { afterSpeech, dateInputToText, formatDateTyping, inputKindFor, inputKindForField, keyboardAfterSend, keyStopsSpeech, listensNow } from '../lib/typing';
import { keypadEdit, keypadSpec, keypadStroke, KEY_DELETE } from '../lib/keypad';

/**
 * The quiet typing box (components/start/TypingSheet.tsx): the input that suits each question, and the date conversions
 * it relies on.
 */

const PROPERTY = 'property-name-transfer';
const INCOME = 'income-certificate';

describe('inputKindFor', () => {
  it('opens the keypad for a registration number, as the mic does', () => {
    expect(inputKindFor(sessionAt('field:reg_no', 'en'))).toBe('keypad');
  });
  it('opens the keypad for a private number, whatever its type', () => {
    const f = currentField(sessionAt('field:tenement_no', 'en', PROPERTY));
    expect(f).toBeTruthy();
    expect(inputKindForField(f)).toBe('numeric');
    expect(inputKindForField({ ...f!, sensitive: true })).toBe('keypad');
    expect(inputKindForField({ ...f!, type: 'text', input: 'keypad' })).toBe('keypad');
    expect(inputKindForField(null)).toBe('text');
  });
  it('gives dates a date box, digits and amounts the number keyboard, names and free text plain text', () => {
    expect(inputKindFor(sessionAt('field:dob', 'en'))).toBe('date');
    expect(inputKindFor(sessionAt('field:deed_date', 'gu', PROPERTY))).toBe('date');
    expect(inputKindFor(sessionAt('field:tenement_no', 'hi', PROPERTY))).toBe('numeric');
    expect(inputKindFor(sessionAt('field:annual_income', 'en', INCOME))).toBe('numeric');
    expect(inputKindFor(sessionAt('field:correct_name', 'en'))).toBe('text');
    expect(inputKindFor(sessionAt('field:purpose', 'en', INCOME))).toBe('text');
  });
  it('is plain text at every question that is not a value: read-backs, rules, papers, the review', () => {
    for (const at of ['welcome', 'confirm', 'gate', 'blocked', 'docs', 'docs_which', 'docs_alt', 'rb:dob', 'rb:reg_no', 'which:correct_name', 'review'] as const) {
      expect(inputKindFor(sessionAt(at, 'en')), at).toBe('text');
    }
  });
});

describe('formatDateTyping', () => {
  const typeOut = (keys: string): string => [...keys].reduce((v, k) => formatDateTyping(v, v + k), '');
  it('puts the slashes in as digits come, so a phone with no "/" key still gives a date', () => {
    expect(typeOut('15081990')).toBe('15/08/1990');
    expect(typeOut('150')).toBe('15/0');
    expect(typeOut('15')).toBe('15');
    expect(typeOut('150819901234')).toBe('15/08/1990');
  });
  it('keeps "15/08/1990" typed with its own slashes as it is', () => {
    expect(typeOut('15/08/1990')).toBe('15/08/1990');
    expect(typeOut('15/8/1990')).toBe('15/8/1990');
    expect(typeOut('1/8/1990')).toBe('1/8/1990');
  });
  it('carries on after a slash typed only after the day', () => {
    expect(typeOut('15/081990')).toBe('15/08/1990');
  });
  it('leaves words, other separators and deletions alone', () => {
    expect(typeOut('15 August 1990')).toBe('15 August 1990');
    expect(typeOut('15-08-1990')).toBe('15-08-1990');
    expect(typeOut('15.08.1990')).toBe('15.08.1990');
    expect(formatDateTyping('15/08/', '15/08')).toBe('15/08');
    expect(formatDateTyping('15/0', '15/')).toBe('15/');
  });
  it('gives text the date reader parses', () => {
    expect(parseDate(typeOut('15081990'))).toBe('1990-08-15');
    expect(parseDate(typeOut('15/08/1990'))).toBe('1990-08-15');
  });
});

describe('dateInputToText', () => {
  it('turns a date picker value into the day first, as written in India, and the engine reads the same date', () => {
    expect(dateInputToText('1990-08-15')).toBe('15/08/1990');
    expect(parseDate(dateInputToText('1990-08-15'))).toBe(parseDate('1990-08-15'));
    expect(parseDate(dateInputToText('2019-01-02'))).toBe('2019-01-02');
  });
  it('leaves anything else as it is', () => {
    expect(dateInputToText('')).toBe('');
    expect(dateInputToText('15/08/1990')).toBe('15/08/1990');
  });
});

describe('typed answers take the fast path when the offline rules understand them', () => {
  const typed = (at: Parameters<typeof sessionAt>[0], said: string, skill?: string, source: TurnSource = 'typed') => {
    const s = sessionAt(at, 'en', skill);
    return { s, p: prepareTurn(s, said, { source }) };
  };
  it('a date, a digit string, an amount or a registration number typed at its field', () => {
    for (const said of ['15/08/1990', '15/8/1990', '15-08-1990', '15 August 1990', '1990-08-15']) expect(typed('field:dob', said).p.reason, said).toBe('value');
    expect(typed('field:reg_no', 'B 2019 04821').p.fast).toBe(true);
    expect(typed('field:tenement_no', '0614 0712 3456', PROPERTY).p.fast).toBe(true);
    for (const said of ['120000', '1,20,000', '1.2 lakh']) expect(typed('field:annual_income', said, INCOME).p.reason, said).toBe('value');
    // A corrected value typed at its read-back.
    expect(typed('rb:dob', '16/08/1990').p.fast).toBe(true);
  });
  it('a yes or no typed at any yes/no question', () => {
    for (const at of ['confirm', 'gate', 'docs', 'rb:dob', 'rb:correct_name', 'review'] as const) {
      expect(typed(at, 'yes').p.reason, at).toBe('yes_no');
      expect(typed(at, 'no').p.reason, at).toBe('yes_no');
    }
    expect(typed('review', 'send').p.reason).toBe('print');
  });
  it('paper names typed at "which ones don\'t you have?", in each language, decided by the offline rules', () => {
    const cases: [Lang, string][] = [['en', 'Aadhaar card'], ['en', 'aadhaar and PAN'], ['en', 'aadhaar, old certificate'], ['gu', 'આધાર કાર્ડ'], ['hi', 'आधार कार्ड']];
    for (const [lang, said] of cases) {
      const s = sessionAt('docs_which', lang);
      const p = prepareTurn(s, said, { source: 'typed' });
      expect(p.reason, said).toBe('paper_list');
      // The engine decides exactly what it decides for the same offline label: the papers named are the missing ones.
      const out = step(s, p.local);
      expect(out.session.docs.child_aadhaar, said).toBe(false);
    }
  });
  it('keeps the model for paper sentences the offline rules may misread, and for spoken lists', () => {
    expect(typed('docs_which', 'not the aadhaar').p.fast).toBe(false);
    expect(typed('docs_which', 'I have a ration card instead of the aadhaar').p.fast).toBe(false);
    expect(typed('docs_which', "I don't have the aadhaar, what else can I bring?").p.fast).toBe(false);
    expect(typed('docs_which', 'only the aadhaar is with my brother').p.fast).toBe(false);
    // A question mark asks about the paper: never taken as "missing" on the fast path.
    for (const said of ['aadhaar?', 'Aadhaar card ?', 'આધાર?', 'आधार？']) expect(typed('docs_which', said).p.fast, said).toBe(false);
    // Asked "do you have all of them?" or about one paper, a bare name says too little.
    expect(typed('docs', 'Aadhaar card').p.fast).toBe(false);
    // Voice is unchanged: a heard list still goes to the model.
    expect(typed('docs_which', 'Aadhaar card', undefined, 'voice').p.reason).toBe('papers');
  });
  it('keeps the model for names, free text and sentences', () => {
    expect(typed('field:correct_name', 'Aarav Patel').p.fast).toBe(false);
    expect(typed('field:purpose', 'scholarship', INCOME).p.fast).toBe(false);
    expect(typed('review', 'change the name').p.fast).toBe(false);
    expect(typed('field:dob', 'she was born on 15/08/1990, her name is Aarav').p.fast).toBe(false);
  });
  it('taps never wait on the model', () => {
    expect(typed('rb:dob', 'Yes', undefined, 'tap').p.reason).toBe('tap');
    expect(typed('field:dob', dateInputToText('1990-08-15'), undefined, 'tap').p.reason).toBe('tap');
  });
});

describe('keyboard mode and listening', () => {
  it('never listens in keyboard mode, at any step', () => {
    for (const at of ['welcome', 'confirm', 'gate', 'blocked', 'docs', 'docs_which', 'field:reg_no', 'rb:dob', 'field:correct_name', 'review'] as const) {
      const s = sessionAt(at, 'en');
      expect(listensNow(s, true), at).toBe(false);
      expect(afterSpeech(s, true, true), at).toBe('none');
    }
  });
  it('listens after Mitra speaks, at every step, when keyboard mode is off', () => {
    for (const at of ['welcome', 'confirm', 'gate', 'blocked', 'docs', 'docs_which', 'field:reg_no', 'rb:dob', 'field:correct_name', 'review'] as const) {
      const s = sessionAt(at, 'en');
      expect(listensNow(s, false), at).toBe(true);
      expect(afterSpeech(s, true, false), at).toBe('listen');
    }
  });
  it('starts nothing when the lines were cut short', () => {
    expect(afterSpeech(sessionAt('confirm', 'en'), false, false)).toBe('none');
    expect(afterSpeech(sessionAt('confirm', 'en'), false, true)).toBe('none');
  });
});

describe('keyboardAfterSend', () => {
  it('only the typing box keeps keyboard mode on; the keypad, taps and voice leave it as it was', () => {
    expect(keyboardAfterSend('typed', false)).toBe(true);
    expect(keyboardAfterSend('typed', true)).toBe(true);
    for (const src of ['keypad', 'tap', 'voice'] as const) {
      expect(keyboardAfterSend(src, false), src).toBe(false);
      expect(keyboardAfterSend(src, true), src).toBe(true);
    }
  });
});

describe('keyStopsSpeech', () => {
  it('stops a reply or a prompt, but leaves the holding line said while a sent answer is worked on', () => {
    expect(keyStopsSpeech('speaking')).toBe(true);
    expect(keyStopsSpeech('idle')).toBe(true);
    expect(keyStopsSpeech('listening')).toBe(true);
    expect(keyStopsSpeech('processing')).toBe(false);
  });
});

describe("the keypad takes a laptop's keyboard", () => {
  /** Keys pressed on a laptop with the keypad open (components/Keypad.tsx): the text the keypad would send, or null if Enter never sent. */
  const press = (s: ReturnType<typeof sessionAt>, keys: string[]): string | null => {
    const spec = keypadSpec(currentField(s));
    let v = '';
    for (const key of keys) {
      const k = keypadStroke(spec, { key });
      if (k?.kind === 'send') return v || null;
      if (k?.kind === 'insert') v = keypadEdit(spec, v, [v.length, v.length], k.text).value;
      if (k?.kind === 'delete') v = keypadEdit(spec, v, [v.length, v.length], KEY_DELETE).value;
    }
    return null;
  };
  it('a registration number typed and sent with Enter is read back like one tapped on the keys', () => {
    const s = sessionAt('field:reg_no', 'en');
    expect(inputKindFor(s)).toBe('keypad');
    const sent = press(s, [...'b/2019/04822', 'Backspace', '1', 'Enter']);
    expect(sent).toBe('B/2019/04821');
    const p = prepareTurn(s, sent!, { source: 'keypad' });
    expect(p.fast).toBe(true);
    expect(p.reason).toBe('keypad');
    const out = step(s, p.local);
    expect(out.session.awaiting).toBe('confirm');
    expect(out.session.pending).toBe('B/2019/04821');
  });
  it('a private number keeps the number pad: letters, spaces and dashes are refused, and Enter with nothing typed sends nothing', () => {
    const f = currentField(sessionAt('field:tenement_no', 'en', PROPERTY))!;
    // No pack ships a private number today: the tenement number stands in for an Aadhaar or mobile number.
    const spec = keypadSpec({ ...f, sensitive: true, input: 'keypad' });
    expect(spec).toEqual({ letters: false, symbols: [] });
    let v = '';
    for (const key of [...'98x76 5-43210']) {
      const k = keypadStroke(spec, { key });
      if (k?.kind === 'insert') v += k.text;
      else expect(k, key).toEqual({ kind: 'refuse' });
    }
    expect(v).toBe('9876543210');
    expect(press(sessionAt('field:reg_no', 'en'), ['Enter'])).toBeNull();
  });
});
