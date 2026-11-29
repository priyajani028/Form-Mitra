import { describe, expect, it } from 'vitest';
import type { Session } from '../lib/types';
import { reopenReview, step } from '../lib/engine';
import { t } from '../lib/i18n';
import {
  markResume, paperNoteKey, RESUME_KEY, resumeFromPrint, SESSION_KEY, takeResume, wipeStored,
} from '../lib/printpage';

/** A finished correction form, as the print page finds it in sessionStorage. Dummy values. */
const printed = (lang: Session['lang'] = 'en'): Session => ({
  lang,
  step: 'PRINT',
  skillId: 'birth-cert-name-correction',
  gateIdx: 3,
  blocked: false,
  docMode: 'all',
  docIdx: 0,
  docs: { old_certificate: true, child_aadhaar: true, parent_id: false },
  fieldIdx: 2,
  awaiting: 'value',
  pending: null,
  pendingLatin: null,
  pendingLocal: null,
  prefill: {},
  answers: {
    reg_no: { value: 'B/2019/04821', confirmed: true },
    correct_name: { value: 'Aarav Patel', latin: 'Aarav Patel', local: 'આરવ પટેલ', confirmed: true },
    dob: { value: '2019-08-15', confirmed: true },
  },
  editing: false,
  retries: 0,
});

/** sessionStorage stand-in. */
function store(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    has: (k: string) => m.has(k),
  };
}
const blocked = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => { throw new Error('blocked'); },
};

describe('go back to edit', () => {
  it('keeps the session for one return to the review, in the same language and with the same answers', () => {
    const st = store({ [SESSION_KEY]: JSON.stringify(printed('gu')) });
    markResume(st);
    expect(st.getItem(RESUME_KEY)).toBe('1');
    const out = resumeFromPrint(st);
    expect(out?.session.step).toBe('REVIEW');
    expect(out?.session.lang).toBe('gu');
    expect(out?.session.answers).toEqual(printed().answers);
    expect(out?.say.map((x) => x.key)).toEqual(['review.change']);
    // One time only: the flag is gone, so a reload or Back after that starts fresh.
    expect(st.has(RESUME_KEY)).toBe(false);
    expect(resumeFromPrint(st)).toBeNull();
  });

  it('resumes nothing without the flag, and leaves storage for the welcome screen to wipe', () => {
    const st = store({ [SESSION_KEY]: JSON.stringify(printed()) });
    expect(takeResume(st)).toBeNull();
    expect(st.has(SESSION_KEY)).toBe(true);
  });

  it('ignores a flag with no printed session, a session not at the print step, or broken storage, and drops the flag', () => {
    const none = store({ [RESUME_KEY]: '1' });
    expect(takeResume(none)).toBeNull();
    expect(none.has(RESUME_KEY)).toBe(false);
    const midway = store({ [RESUME_KEY]: '1', [SESSION_KEY]: JSON.stringify({ ...printed(), step: 'FIELDS' }) });
    expect(takeResume(midway)).toBeNull();
    expect(midway.has(RESUME_KEY)).toBe(false);
    const garbled = store({ [RESUME_KEY]: '1', [SESSION_KEY]: '{not json' });
    expect(takeResume(garbled)).toBeNull();
    const unknownForm = store({ [RESUME_KEY]: '1', [SESSION_KEY]: JSON.stringify({ ...printed(), skillId: 'no-such-form' }) });
    expect(resumeFromPrint(unknownForm)).toBeNull();
    expect(takeResume(blocked)).toBeNull();
    expect(() => markResume(blocked)).not.toThrow();
    expect(() => wipeStored(blocked)).not.toThrow();
  });

  it('Start now and the end of the countdown remove the session and any flag', () => {
    const st = store({ [SESSION_KEY]: JSON.stringify(printed()), [RESUME_KEY]: '1' });
    wipeStored(st);
    expect(st.has(SESSION_KEY)).toBe(false);
    expect(st.has(RESUME_KEY)).toBe(false);
  });

  it('the engine moves only a printed session back to the review, without touching the original', () => {
    const p = printed();
    const out = reopenReview(p);
    expect(out.session.step).toBe('REVIEW');
    expect(p.step).toBe('PRINT');
    const midway: Session = { ...printed(), step: 'FIELDS' };
    const same = reopenReview(midway);
    expect(same.session.step).toBe('FIELDS');
    expect(same.say).toEqual([]);
  });

  it('from the reopened review, a change and printing again work as before', () => {
    const back = reopenReview(printed()).session;
    const change = step(back, { intent: 'change', text: '', field: 'dob' });
    expect(change.session.step).toBe('FIELDS');
    const again = step(back, { intent: 'print', text: '' });
    expect(again.session.step).toBe('PRINT');
    expect(again.navigate).toBe('print');
  });
});

describe('printed checklist', () => {
  it('says nothing for a paper the person has, "if you have it" for an optional one, "missing" otherwise', () => {
    expect(paperNoteKey({ have: true })).toBeNull();
    expect(paperNoteKey({ have: true, optional: true })).toBeNull();
    expect(paperNoteKey({ have: false })).toBe('print.missing');
    expect(paperNoteKey({ have: false, optional: false })).toBe('print.missing');
    expect(paperNoteKey({ have: false, optional: true })).toBe('print.optional');
    expect(t('en', 'print.optional')).toBe('if you have it');
    expect(t('gu', 'print.optional')).not.toBe('print.optional');
    expect(t('hi', 'print.optional')).not.toBe('print.optional');
  });
});
