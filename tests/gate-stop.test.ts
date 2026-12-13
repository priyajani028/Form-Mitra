import { describe, expect, it } from 'vitest';
import { localInterpret, takesBackAnswer } from '../lib/intents';
import { expectsYesNo, failedGate, newSession, skillOf, step } from '../lib/engine';
import { t } from '../lib/i18n';
import { getSkill, SKILLS } from '../lib/skills';
import { prepareTurn } from '../lib/turn';
import { SESSION_KEY } from '../lib/tabStorage';
import { clearGateCountdown, GATE_COUNTDOWN_KEY, GATE_RETURN_MS, loadGateCountdown, resumeFromGate, saveGateCountdown } from '../lib/gatestop';
import type { Interp, Lang, Out, Session, Skill } from '../lib/types';

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const passing = (g: { pass: boolean }) => (g.pass ? 'yes' : 'no');
const failing = (g: { pass: boolean }) => (g.pass ? 'no' : 'yes');

const birth = getSkill('birth-cert-name-correction')!;
const correctedBefore = birth.gates.findIndex((g) => g.id === 'corrected_before');

/** At rule question k of a form (chosen as a tap on the list does), every earlier one answered rightly. */
const atGate = (sk: Skill, k: number, lang: Lang = 'en'): Session =>
  run(step(newSession(lang), { intent: 'service', text: '', value: sk.id }).session, 'yes', ...sk.gates.slice(0, k).map(passing));
/** Stopped at the reference gate: "Was the name corrected before?" answered yes. */
const stopped = (lang: Lang = 'en') => say(atGate(birth, correctedBefore, lang), lang === 'en' ? 'yes' : lang === 'hi' ? 'हाँ' : 'હા').session;

describe('a failed rule check: change my answer, call the helper, start again', () => {
  it('says why, offers the helper and "change my answer", and that the screen goes back to the start by itself', () => {
    const o = say(atGate(birth, correctedBefore), 'yes');
    expect(o.session.blocked).toBe(true);
    expect(keys(o)).toEqual(['gate.corrected_before.fail', 'gate.handoff', 'gate.timer_note']);
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
      expect(t(lang, 'gate.handoff'), lang).toContain(lang === 'en' ? 'change my answer' : lang === 'hi' ? 'जवाब बदलना है' : 'જવાબ બદલવો છે');
      // The phrase Mitra tells the person to say is one the offline rules understand.
      expect(say(stopped(lang), lang === 'en' ? 'change my answer' : lang === 'hi' ? 'जवाब बदलना है' : 'જવાબ બદલવો છે').session.blocked, lang).toBe(false);
    }
    // Said again (repeat, why), the rule and the offer come back, but not "in two minutes": the time left is on screen.
    expect(keys(say(o.session, 'repeat'))).toEqual(['gate.corrected_before.fail', 'gate.handoff']);
    expect(keys(say(o.session, 'why?'))).toEqual(['gate.corrected_before.fail', 'gate.handoff']);
  });

  it('"Change my answer" (the button sends "back") asks that same rule question again, and the right answer then passes', () => {
    const s = stopped();
    const o = step(s, { intent: 'back', text: '' });
    expect(o.session.blocked).toBe(false);
    expect(o.session.step).toBe('GATES');
    expect(o.session.gateIdx).toBe(s.gateIdx);
    expect(keys(o)).toEqual(['gate.again', 'gate.corrected_before']);
    expect(failedGate(o.session)).toBeNull();
    const next = say(o.session, 'no');
    expect(next.session.blocked).toBe(false);
    expect(next.session.step).toBe('DOCS');
    // The same answer again stops again, with the same choices.
    expect(say(o.session, 'yes').session.blocked).toBe(true);
  });

  it('after the helper is called, Mitra says the answer can still be changed, and it can', () => {
    for (const how of ['yes', 'call the helper', 'help'] as const) {
      const helped = say(stopped(), how);
      expect(helped.session.helper, how).toBe(true);
      expect(helped.session.blocked, how).toBe(true);
      expect(keys(helped), how).toEqual(['helper.calling', 'gate.after_helper']);
      expect(failedGate(helped.session)?.id, how).toBe('corrected_before');
      // Nothing else said keeps the person stuck: the options again, or the rule again.
      expect(keys(say(helped.session, 'banana')), how).toEqual(['gate.options']);
      expect(keys(say(helped.session, 'yes')), how).toEqual(['helper.calling', 'gate.after_helper']);
      for (const line of ['change my answer', 'go back', 'I said it wrong', 'no, I said it wrong']) {
        const back = say(helped.session, line);
        expect(back.session.blocked, `${how} / ${line}`).toBe(false);
        expect(back.session.helper, `${how} / ${line}`).toBe(true);
        expect(say(back.session, 'no').session.step, `${how} / ${line}`).toBe('DOCS');
      }
    }
  });

  it('understands "change my answer" and "I said it wrong" in any words, in each language', () => {
    const lines: [Lang, string][] = [
      ['en', 'go back'], ['en', 'change'], ['en', 'change my answer'], ['en', 'I want to change my answer'], ['en', 'change answer'],
      ['en', 'let me answer again'], ['en', 'I said it wrong'], ['en', 'no, I said it wrong'], ['en', 'no I said it wrong'], ['en', 'yes, I said it wrong'],
      ['en', 'wrong'], ['en', 'mistake'], ['en', 'jawab badlo'], ['en', 'galat bola'],
      ['hi', 'वापस जाओ'], ['hi', 'जवाब बदलो'], ['hi', 'जवाब बदलना है'], ['hi', 'मैंने गलत बोला'], ['hi', 'नहीं, मैंने गलत बोला'], ['hi', 'बदलना है'],
      ['gu', 'પાછળ જાઓ'], ['gu', 'જવાબ બદલો'], ['gu', 'જવાબ બદલવો છે'], ['gu', 'મેં ખોટું કહ્યું'], ['gu', 'ના, મેં ખોટું કહ્યું'], ['gu', 'હા, મારે જવાબ બદલવો છે'],
    ];
    for (const [lang, line] of lines) {
      const s = stopped(lang);
      const o = say(s, line);
      expect(o.session.blocked, `${lang}: ${line}`).toBe(false);
      expect(o.session.helper, `${lang}: ${line}`).toBeUndefined();
      expect(o.session.gateIdx, `${lang}: ${line}`).toBe(s.gateIdx);
      expect(keys(o), `${lang}: ${line}`).toEqual(['gate.again', 'gate.corrected_before']);
    }
  });

  it('the words decide whatever label a model gave: "no, I said it wrong" as a no, "change my answer" as a change', () => {
    const s = stopped();
    for (const i of [
      { intent: 'no', text: 'no, I said it wrong' },
      { intent: 'yes', text: 'yes, I said it wrong' },
      { intent: 'change', text: 'change my answer' },
      { intent: 'unknown', text: 'I want to change my answer' },
    ] as Interp[]) {
      const o = step(s, i);
      expect(o.session.blocked, `${i.intent}: ${i.text}`).toBe(false);
      expect(o.session.helper, `${i.intent}: ${i.text}`).toBeUndefined();
    }
    // A plain yes still takes the helper offer; a plain no still gets the options.
    expect(step(s, { intent: 'yes', text: 'yes' }).session.helper).toBe(true);
    expect(keys(step(s, { intent: 'no', text: 'no' }))).toEqual(['gate.options']);
  });

  it('a question about saying it wrong is answered, and changes nothing', () => {
    expect(takesBackAnswer('what if I said it wrong?')).toBe(false);
    expect(takesBackAnswer('I said it wrong, go back')).toBe(true);
    const s = stopped();
    expect(say(s, 'what if I said it wrong?').session.blocked).toBe(true);
  });

  it('"start again" by voice points to the button and changes nothing', () => {
    const s = stopped();
    const o = say(s, 'start again');
    expect(keys(o)).toEqual(['restart.hint']);
    expect(o.session).toEqual(s);
  });

  it('the options line names what works, in each language', () => {
    for (const [lang, change, helper] of [['en', 'change my answer', 'call the helper'], ['hi', 'जवाब बदलना है', 'सहायक को बुलाओ'], ['gu', 'જવાબ બદલવો છે', 'સહાયકને બોલાવો']] as [Lang, string, string][]) {
      expect(t(lang, 'gate.options')).toContain(change);
      expect(t(lang, 'gate.options')).toContain(helper);
      expect(t(lang, 'gate.options')).toContain(t(lang, 'ui.restart'));
    }
  });

  it('works the same at every rule question of every form with rules', () => {
    for (const sk of SKILLS.filter((x) => x.gates.length)) {
      sk.gates.forEach((g, k) => {
        const at = atGate(sk, k);
        expect(at.skillId, `${sk.id}:${g.id}`).toBe(sk.id);
        expect(at.gateIdx, `${sk.id}:${g.id}`).toBe(k);
        const blocked = say(at, failing(g)).session;
        expect(failedGate(blocked)?.id, `${sk.id}:${g.id}`).toBe(g.id);
        const helped = say(blocked, 'call the helper').session;
        for (const s of [blocked, helped]) {
          const again = say(s, 'change my answer');
          expect(again.session.blocked, `${sk.id}:${g.id}`).toBe(false);
          expect(keys(again), `${sk.id}:${g.id}`).toEqual(['gate.again', g.askKey]);
          const on = say(again.session, passing(g)).session;
          expect(on.blocked, `${sk.id}:${g.id}`).toBe(false);
          expect(on.step === 'DOCS' || on.gateIdx === k + 1, `${sk.id}:${g.id}`).toBe(true);
        }
      });
    }
  });

  it('typed "change my answer" at a failed rule takes no model call (fast path)', () => {
    const p = prepareTurn(stopped(), 'go back', { source: 'typed' });
    expect(p.local.intent).toBe('back');
    expect(p.fast).toBe(true);
    expect(prepareTurn(stopped(), 'change my answer', { source: 'typed' }).local.intent).toBe('back');
  });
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
const broken = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => { throw new Error('blocked'); },
};

describe('the countdown on a failed rule check', () => {
  it('lasts two minutes, like the print page', () => {
    expect(GATE_RETURN_MS).toBe(120_000);
  });

  it('is kept under its own key, read back, and removed', () => {
    const st = store();
    saveGateCountdown({ endsAt: 5000, pausedAt: null }, st);
    expect(st.has(GATE_COUNTDOWN_KEY)).toBe(true);
    expect(loadGateCountdown(st)).toEqual({ endsAt: 5000, pausedAt: null });
    clearGateCountdown(st);
    expect(loadGateCountdown(st)).toBeNull();
    for (const bad of ['nope', '{"endsAt":"x","pausedAt":null}', '{"endsAt":1}', 'null']) expect(loadGateCountdown(store({ [GATE_COUNTDOWN_KEY]: bad })), bad).toBeNull();
    // Blocked storage never throws.
    expect(() => saveGateCountdown({ endsAt: 1, pausedAt: null }, broken)).not.toThrow();
    expect(loadGateCountdown(broken)).toBeNull();
    expect(() => clearGateCountdown(broken)).not.toThrow();
  });

  it('after a reload, resumes a failed rule check with the time it had left, and says it again', () => {
    const s = stopped();
    const now = 1_000_000;
    const st = store({ [SESSION_KEY]: JSON.stringify(s), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 45_000, pausedAt: null }) });
    const out = resumeFromGate(st, now);
    expect(out?.session).toEqual(s);
    expect(out?.say.map((x) => x.key)).toEqual(['gate.corrected_before.fail', 'gate.handoff']);
    // The countdown stays as it was: it carries on, not from two minutes again.
    expect(loadGateCountdown(st)).toEqual({ endsAt: now + 45_000, pausedAt: null });
    // After the helper was called too.
    const helped = say(s, 'call the helper').session;
    expect(resumeFromGate(store({ [SESSION_KEY]: JSON.stringify(helped), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 5000, pausedAt: null }) }), now)?.session.helper).toBe(true);
  });

  it('does not resume once the time is up, before it started, or for any other session; the stored countdown goes', () => {
    const now = 1_000_000;
    const s = stopped();
    const cases: Record<string, string>[] = [
      { [SESSION_KEY]: JSON.stringify(s), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now - 1, pausedAt: null }) },
      { [SESSION_KEY]: JSON.stringify(s) },
      { [SESSION_KEY]: JSON.stringify(say(s, 'go back').session), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 5000, pausedAt: null }) },
      { [SESSION_KEY]: JSON.stringify({ ...s, skillId: 'nope' }), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 5000, pausedAt: null }) },
      { [SESSION_KEY]: 'not json', [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 5000, pausedAt: null }) },
      { [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 5000, pausedAt: null }) },
    ];
    for (const init of cases) {
      const st = store(init);
      expect(resumeFromGate(st, now), JSON.stringify(init).slice(0, 80)).toBeNull();
      expect(st.has(GATE_COUNTDOWN_KEY)).toBe(false);
    }
    expect(resumeFromGate(broken, now)).toBeNull();
  });
});

describe('a reload at a failed rule brings back only the stop', () => {
  it('drops what was heard with the request (prefill and pending values)', () => {
    const s = stopped();
    const now = 1_000_000;
    const leaked = { ...s, prefill: { child_name: { value: 'Aarav Patel' } } as unknown as Session['prefill'], pending: 'Aarav Patel', pendingLatin: 'Aarav Patel' };
    const out = resumeFromGate(store({ [SESSION_KEY]: JSON.stringify(leaked), [GATE_COUNTDOWN_KEY]: JSON.stringify({ endsAt: now + 45_000, pausedAt: null }) }), now);
    expect(out?.session.blocked).toBe(true);
    expect(out?.session.prefill).toEqual({});
    expect(out?.session.pending).toBeNull();
    expect(JSON.stringify(out?.session)).not.toContain('Aarav');
  });
});
