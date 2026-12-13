import { describe, expect, it } from 'vitest';
import type { Session } from '../lib/types';
import { reopenReview, step } from '../lib/engine';
import { t } from '../lib/i18n';
import { PRINT_RETURN_MS } from '../lib/thresholds';
import {
  clockText, countdownUp, crossedMark, nextCountdown, remainingMs, restoreCountdown, secondsLeft, startCountdown, type Countdown,
} from '../lib/countdown';
import {
  COUNTDOWN_KEY, loadCountdown, markResume, RESUME_KEY, resumeFromPrint, saveCountdown, SESSION_KEY, takeResume, wipeStored,
} from '../lib/tabStorage';
import { paperNoteKey } from '../lib/submit/papers';

const opts = { totalMs: PRINT_RETURN_MS, maxPauseMs: PRINT_RETURN_MS };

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

describe('print page countdown', () => {
  it('is two minutes long', () => {
    expect(PRINT_RETURN_MS).toBe(120_000);
  });

  it('counts down from the full time on the wall clock and stops at zero', () => {
    const c = startCountdown(PRINT_RETURN_MS, 1_000);
    expect(remainingMs(c, 1_000)).toBe(120_000);
    expect(remainingMs(c, 61_000)).toBe(60_000);
    expect(remainingMs(c, 121_000)).toBe(0);
    expect(remainingMs(c, 500_000)).toBe(0);
  });

  it('pauses while the print dialog is open: the time left stays put however long it takes', () => {
    let c: Countdown = startCountdown(PRINT_RETURN_MS, 0);
    c = nextCountdown(c, 'beforeprint', 30_000, opts);
    expect(remainingMs(c, 30_000)).toBe(90_000);
    expect(remainingMs(c, 200_000)).toBe(90_000);
    // A second beforeprint (Ctrl+P while open, say) does not move the pause.
    expect(nextCountdown(c, 'beforeprint', 100_000, opts)).toBe(c);
    // Ticks while paused change nothing until the pause has lasted the countdown's own length.
    expect(nextCountdown(c, 'tick', 30_000 + PRINT_RETURN_MS - 1, opts)).toBe(c);
  });

  it('starts again from the full two minutes when the dialog closes, printed or cancelled', () => {
    let c: Countdown = startCountdown(PRINT_RETURN_MS, 0);
    c = nextCountdown(c, 'tick', 100_000, opts);
    c = nextCountdown(c, 'beforeprint', 100_000, opts);
    c = nextCountdown(c, 'afterprint', 160_000, opts);
    expect(c.pausedAt).toBeNull();
    expect(remainingMs(c, 160_000)).toBe(120_000);
    // afterprint without a beforeprint (some browsers) also restarts.
    const d = nextCountdown(startCountdown(PRINT_RETURN_MS, 0), 'afterprint', 50_000, opts);
    expect(remainingMs(d, 50_000)).toBe(120_000);
  });

  it('a tap on the page ends a pause the browser never reported, and is ignored while running', () => {
    const running = startCountdown(PRINT_RETURN_MS, 0);
    expect(nextCountdown(running, 'touch', 10_000, opts)).toBe(running);
    const paused = nextCountdown(running, 'beforeprint', 10_000, opts);
    const after = nextCountdown(paused, 'touch', 40_000, opts);
    expect(after.pausedAt).toBeNull();
    expect(remainingMs(after, 40_000)).toBe(120_000);
  });

  it('never leaves the sheet up for good: a pause the browser never ends is capped at two minutes', () => {
    const paused = nextCountdown(startCountdown(PRINT_RETURN_MS, 0), 'beforeprint', 0, opts);
    const c = nextCountdown(paused, 'tick', PRINT_RETURN_MS, opts);
    expect(c.pausedAt).toBeNull();
    // Worst case from the moment the dialog opens: two minutes paused, then two minutes counting down.
    expect(remainingMs(c, 2 * PRINT_RETURN_MS - 1)).toBeGreaterThan(0);
    expect(remainingMs(c, 2 * PRINT_RETURN_MS)).toBe(0);
  });

  it('pauses while the page is hidden and carries on with the time left when it is shown', () => {
    let c: Countdown = startCountdown(PRINT_RETURN_MS, 0);
    c = nextCountdown(c, 'hide', 20_000, opts);
    expect(remainingMs(c, 80_000)).toBe(100_000);
    c = nextCountdown(c, 'show', 80_000, opts);
    expect(c.pausedAt).toBeNull();
    expect(remainingMs(c, 80_000)).toBe(100_000);
    // shown while running: nothing changes
    expect(nextCountdown(c, 'show', 90_000, opts)).toBe(c);
  });

  it('Android: print() returns at once, then its print screen hides the page; the full time is still there on return', () => {
    let c: Countdown = startCountdown(PRINT_RETURN_MS, 0);
    c = nextCountdown(c, 'beforeprint', 50_000, opts);
    c = nextCountdown(c, 'afterprint', 50_100, opts);
    c = nextCountdown(c, 'hide', 50_200, opts);
    c = nextCountdown(c, 'show', 110_000, opts);
    expect(remainingMs(c, 110_000)).toBe(PRINT_RETURN_MS - 100);
  });

  it('a hidden page is capped like a print dialog, even if no timer ran while it was hidden', () => {
    const hidden = nextCountdown(startCountdown(PRINT_RETURN_MS, 0), 'hide', 0, opts);
    // A late tick (throttled or frozen timers) restarts from when the cap ran out, not from when the tick came.
    const late = nextCountdown(hidden, 'tick', PRINT_RETURN_MS + 60_000, opts);
    expect(remainingMs(late, PRINT_RETURN_MS + 60_000)).toBe(PRINT_RETURN_MS - 60_000);
    // Shown again long after: the sheet is already due to go.
    expect(countdownUp(nextCountdown(hidden, 'show', 10 * 60_000, opts), 10 * 60_000)).toBe(true);
    // A print dialog left open is capped the same way.
    const printing = nextCountdown(startCountdown(PRINT_RETURN_MS, 0), 'beforeprint', 0, opts);
    expect(countdownUp(nextCountdown(printing, 'tick', 2 * PRINT_RETURN_MS, opts), 2 * PRINT_RETURN_MS)).toBe(true);
  });

  it('shows whole seconds rounded up, as mm:ss', () => {
    expect(secondsLeft(120_000)).toBe(120);
    expect(secondsLeft(119_001)).toBe(120);
    expect(secondsLeft(119_000)).toBe(119);
    expect(secondsLeft(1)).toBe(1);
    expect(secondsLeft(0)).toBe(0);
    expect(secondsLeft(-50)).toBe(0);
    expect(clockText(120)).toBe('02:00');
    expect(clockText(65)).toBe('01:05');
    expect(clockText(9)).toBe('00:09');
    expect(clockText(0)).toBe('00:00');
    expect(clockText(-3)).toBe('00:00');
  });

  it('announces at 60, 30 and 10 seconds only, the lowest when a slow timer skips several', () => {
    expect(crossedMark(61, 60)).toBe(60);
    expect(crossedMark(60, 59)).toBeNull();
    expect(crossedMark(31, 29)).toBe(30);
    expect(crossedMark(11, 10)).toBe(10);
    expect(crossedMark(61, 9)).toBe(10);
    expect(crossedMark(45, 44)).toBeNull();
    // A restart after printing goes up: nothing to say. Zero is the end, not an announcement.
    expect(crossedMark(25, 120)).toBeNull();
    expect(crossedMark(5, 0)).toBeNull();
    // Every second from 2:00 to 0:00 announces exactly three times.
    let n = 0;
    for (let s = 119; s >= 0; s--) if (crossedMark(s + 1, s) !== null) n++;
    expect(n).toBe(3);
  });
});

describe('print countdown across a reload', () => {
  it('is stored next to the session and read back as it was, running or paused', () => {
    const st = store();
    const running = startCountdown(PRINT_RETURN_MS, 5_000);
    saveCountdown(running, st);
    expect(loadCountdown(st)).toEqual(running);
    const paused = nextCountdown(running, 'beforeprint', 20_000, opts);
    saveCountdown(paused, st);
    expect(loadCountdown(st)).toEqual(paused);
  });

  it('reads nothing back from a missing, garbled or foreign value, or from blocked storage', () => {
    expect(loadCountdown(store())).toBeNull();
    for (const raw of ['{oops', 'null', '42', '{"endsAt":"soon","pausedAt":null}', '{"endsAt":1000}', '{"endsAt":1000,"pausedAt":"x"}']) {
      expect(loadCountdown(store({ [COUNTDOWN_KEY]: raw })), raw).toBeNull();
    }
    expect(loadCountdown(blocked)).toBeNull();
    expect(() => saveCountdown(startCountdown(PRINT_RETURN_MS, 0), blocked)).not.toThrow();
  });

  it('a reload carries on with the time that was left, instead of starting again', () => {
    const saved = startCountdown(PRINT_RETURN_MS, 0);
    const c = restoreCountdown(saved, 75_000, PRINT_RETURN_MS);
    expect(remainingMs(c, 75_000)).toBe(45_000);
    // nothing stored: a new countdown
    expect(remainingMs(restoreCountdown(null, 75_000, PRINT_RETURN_MS), 75_000)).toBe(PRINT_RETURN_MS);
  });

  it('a reload while paused resumes with the time left, since no print dialog survives a reload', () => {
    const paused = nextCountdown(startCountdown(PRINT_RETURN_MS, 0), 'beforeprint', 30_000, opts);
    const c = restoreCountdown(paused, 100_000, PRINT_RETURN_MS);
    expect(c.pausedAt).toBeNull();
    expect(remainingMs(c, 100_000)).toBe(90_000);
    // A pause stored long ago (a phone reloading a tab it dropped) ended at the cap: the time is up by now.
    expect(countdownUp(restoreCountdown(paused, 500_000, PRINT_RETURN_MS), 500_000)).toBe(true);
  });

  it('a reload after the time ran out finds it up, so the page wipes the session and goes home', () => {
    const saved = startCountdown(PRINT_RETURN_MS, 0);
    expect(countdownUp(saved, PRINT_RETURN_MS - 1)).toBe(false);
    expect(countdownUp(saved, PRINT_RETURN_MS)).toBe(true);
    expect(countdownUp(restoreCountdown(saved, 999_000, PRINT_RETURN_MS), 999_000)).toBe(true);
    // a pause is never up
    expect(countdownUp(nextCountdown(saved, 'beforeprint', 10_000, opts), 999_000)).toBe(false);
  });

  it('the mount check sees a pause stored long ago as up, so the sheet is wiped before it is shown', () => {
    // As the print page checks on mount: the stored value as it would be restored, not as it was stored.
    const mountUp = (saved: Countdown, now: number) => countdownUp(restoreCountdown(saved, now, PRINT_RETURN_MS), now);
    const tenMinAgo = { endsAt: 60_000 + 90_000, pausedAt: 60_000 };
    const now = 60_000 + 10 * 60_000;
    expect(countdownUp(tenMinAgo, now)).toBe(false);
    expect(mountUp(tenMinAgo, now)).toBe(true);
    // a recent pause still resumes
    expect(mountUp(tenMinAgo, 60_000 + 30_000)).toBe(false);
  });

  it('never gives more than the full time: values from a clock set back start afresh', () => {
    const future = { endsAt: 10_000_000, pausedAt: null };
    expect(remainingMs(restoreCountdown(future, 0, PRINT_RETURN_MS), 0)).toBe(PRINT_RETURN_MS);
    const pausedLater = { endsAt: 200_000, pausedAt: 150_000 };
    expect(remainingMs(restoreCountdown(pausedLater, 100_000, PRINT_RETURN_MS), 100_000)).toBe(PRINT_RETURN_MS);
  });

  it('is removed by every wipe and when the review comes back, so the next print starts a new one', () => {
    const wiped = store({ [SESSION_KEY]: JSON.stringify(printed()), [COUNTDOWN_KEY]: '{"endsAt":1,"pausedAt":null}' });
    wipeStored(wiped);
    expect(wiped.has(COUNTDOWN_KEY)).toBe(false);
    const edited = store({ [SESSION_KEY]: JSON.stringify(printed()), [RESUME_KEY]: '1', [COUNTDOWN_KEY]: '{"endsAt":1,"pausedAt":null}' });
    expect(resumeFromPrint(edited)?.session.step).toBe('REVIEW');
    expect(edited.has(COUNTDOWN_KEY)).toBe(false);
    // no flag (a reload of the welcome screen, or Back): it goes too
    const back = store({ [COUNTDOWN_KEY]: '{"endsAt":1,"pausedAt":null}' });
    expect(takeResume(back)).toBeNull();
    expect(back.has(COUNTDOWN_KEY)).toBe(false);
  });
});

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

  it('drops any edit in progress from before the print, so a stale return cannot survive into the review', () => {
    const stale: Session = {
      ...printed(),
      editing: true,
      edit: { field: 'dob', back: { step: 'REVIEW', fieldIdx: 0, awaiting: 'value', pending: null, pendingLatin: null, pendingLocal: null } },
    };
    const out = reopenReview(stale);
    expect(out.session.step).toBe('REVIEW');
    expect(out.session.editing).toBe(false);
    expect('edit' in out.session).toBe(false);
    // the original is untouched
    expect((stale as Session & { edit?: unknown }).edit).toBeDefined();
  });

  it('from the reopened review, a change and printing again work as before', () => {
    const back = reopenReview(printed()).session;
    const change = step(back, { intent: 'change', text: '', field: 'dob' });
    expect(change.session.step).toBe('FIELDS');
    const again = step(back, { intent: 'print', text: '' });
    expect(again.session.step).toBe('PRINT');
    expect(again.navigate).toBe('submit');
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
