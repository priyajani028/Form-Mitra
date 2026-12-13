'use client';
/**
 * The conversation's turn loop on /start: listen → handleText → apply, and round again.
 *
 * - `listen()` opens the microphone and hands what was heard to `handleText()`.
 * - `handleText()` hides private numbers, asks the model when the offline rules cannot decide (lib/turn), and lets the
 *   engine take the turn; typed text and taps start here too.
 * - `apply()` shows and says the engine's reply, then listens again, opens the keypad or waits (lib/typing.ts afterSpeech).
 *
 * `runId` is a cancel token: every turn, tap or wipe bumps it, and async work that finds it changed stops there. The refs
 * (sRef, phRef, kbRef) mirror state for that async code, which must read the latest value, not the one of its render.
 */
import { useCallback, useRef, useState } from 'react';
import type { useRouter } from 'next/navigation';
import type { Interp, Mood, Out, Phase, Say, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { clientAbortMs, silenceMsFor } from '@/lib/thresholds';
import { turnLog } from '@/lib/turnlog';
import { afterHold, asksModel, HOLD_AFTER_MS, interpretTurn, prepareTurn, stepCode, warmModel, type TurnSource } from '@/lib/turn';
import { askedAgain, currentField, expectsInput, expectsYesNo, newSession, step } from '@/lib/engine';
import { clearSpeechCache, getHealth, listen as listenOnce, prefetchSpeech, speakAll, speakHold, stopListening, stopSpeaking, type ListenResult } from '@/lib/voice';
import { MASK, keypadOnly, maskPrivateNumbers } from '@/lib/privacy';
import { afterSpeech, listensNow } from '@/lib/typing';
import { SESSION_KEY, wipeStored } from '@/lib/tabStorage';
import { markService } from '@/lib/status';
import { breakers } from '@/lib/breaker';
import { viewTransition } from '@/components/Motion';
import { asksAlts, paperAfterTurn, type PaperOpen } from '@/components/PaperPanel';
import { ackLines, holdLine } from './lines';

/** What was heard stays on screen this long once Mitra starts her reply. */
const HEARD_CLEAR_MS = 1800;
/**
 * Silences in a row: after the first Mitra says she did not hear and listens again; after the second she says it again,
 * offers the desk helper and waits for the mic; from the third on she says nothing.
 */
const SECOND_SILENCE = 2;
const QUIET_FROM_SILENCE = 3;

interface TurnLoopDeps {
  router: ReturnType<typeof useRouter>;
  /** The paper panel follows the turns (a turn about a paper opens it, the next one about something else closes it). */
  setPaper: (update: (cur: PaperOpen | null) => PaperOpen | null) => void;
  /** The screen's notice (an i18n key): the microphone was refused, or there is no voice input at all. */
  setNotice: (update: string | ((cur: string) => string)) => void;
}

export function useTurnLoop({ router, setPaper, setNotice }: TurnLoopDeps) {
  const [s, setS] = useState<Session>(() => newSession('gu'));
  const sRef = useRef(s);
  const [say, setSay] = useState<Say[]>([]);
  const [mood, setMood] = useState<Mood>('idle');
  const [phase, setPhaseState] = useState<Phase>('idle');
  const phRef = useRef<Phase>('idle');
  const [heard, setHeard] = useState('');
  // The keypad opened without keyboard mode: by its button at a registration number, or by itself for a private number.
  // It closes after the turn.
  const [pad, setPad] = useState(false);
  // Keyboard mode: the typing box is open, Mitra does not listen by herself, and a keystroke stops her speech
  // (components/start/useKeyboardMode.ts). Kept here, never in the session (it goes to the server and to storage).
  const [kb, setKbState] = useState(false);
  const kbRef = useRef(false);
  const setKb = useCallback((v: boolean) => {
    kbRef.current = v;
    setKbState(v);
  }, []);
  // The line being spoken right now (review rows carry the field they read in `focus`).
  const [reading, setReading] = useState<Say | null>(null);
  const silent = useRef(0);
  // The person asked Mitra to wait ("ek minute", Out.pause): she listens again only once the mic is tapped, and asks the
  // waiting question again first. Typing or a tap goes on as usual.
  const waiting = useRef(false);
  const [paused, setPaused] = useState(false);
  const runId = useRef(0);
  // Demo mode (lib/demo.ts): Mitra never opens the mic or the keypad by herself, and the offline rules label every line,
  // so a story goes the same way each time. Set by /start once it reads ?demo= from the address.
  const demoRef = useRef(false);

  const setPhase = (p: Phase) => {
    phRef.current = p;
    setPhaseState(p);
  };

  const commit = useCallback((n: Session) => {
    sRef.current = n;
    setS(n);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(n));
    } catch {
      /* storage may be blocked; the demo still works in memory */
    }
  }, []);

  async function listen(): Promise<void> {
    // Never in keyboard mode (lib/typing.ts): only the mic brings voice back.
    if (kbRef.current) return;
    const my = ++runId.current;
    const cur = sRef.current;
    if (!expectsInput(cur)) return;
    setPhase('listening');
    setMood('listening');
    setHeard('');
    // While a field that takes long numbers waits for its value, only Aadhaar- and mobile-shaped numbers are hidden.
    const asked = cur.step === 'FIELDS' && cur.awaiting === 'value' && cur.skillId ? { skillId: cur.skillId, fieldId: currentField(cur)?.id ?? '' } : undefined;
    const allowLong = !!currentField(cur)?.allowLongNumbers && !!asked;
    // While the person answers, the likely replies are made ready: both answers to a yes/no question first, then the holding
    // line and the acknowledgements (already in memory after the first time).
    // (At the review the "yes" reply says nothing: it opens the token page at once.)
    const likely = expectsYesNo(cur) ? (['yes', 'no'] as const).map((intent) => step(cur, { intent, text: '' })) : [];
    // At the review, the token page's first line too ("Saving your form…"), so it plays at once there.
    const toToken = cur.step === 'REVIEW' ? [{ say: [{ key: 'token.saving', text: t(cur.lang, 'token.saving'), fixed: true }], lang: cur.lang }] : [];
    prefetchSpeech([...likely.map((o) => ({ say: o.say.slice(0, 2), lang: o.session.lang, slow: o.slow })), { say: [holdLine(cur.lang), ...ackLines(cur.lang)], lang: cur.lang }, ...toToken]);
    const r = await listenOnce(cur.lang, {
      silenceMs: silenceMsFor(cur, currentField(cur)),
      onPartial: (p) => setHeard(maskPrivateNumbers(p, { allowLong }).text),
      field: asked,
      // Mitra shows it is working as soon as the person stops, not only once the words are back.
      onEnd: () => my === runId.current && (setPhase('processing'), setMood('thinking')),
      onListen: () => my === runId.current && (setPhase('listening'), setMood('listening')),
    });
    if (my !== runId.current) return;
    // The typing box was opened while Mitra listened: what was heard (perhaps only the room) is not an answer.
    if (kbRef.current) {
      setPhase('idle');
      setMood('idle');
      return;
    }
    if (r.error === 'unsupported' || r.error === 'denied') {
      setPhase('idle');
      setMood('idle');
      setNotice(r.error === 'denied' ? 'status.mic_denied' : 'ui.no_voice');
      return;
    }
    // The microphone works again: its note goes.
    setNotice((n) => (n === 'status.mic_denied' ? '' : n));
    if (!r.text) {
      silent.current += 1;
      setPhase('idle');
      setMood('confused');
      if (silent.current < QUIET_FROM_SILENCE) {
        const k = silent.current >= SECOND_SILENCE ? 'noheard2' : 'noheard';
        // The desk helper is offered only if it has not been called already.
        const line: Say[] = [{ key: k, text: t(cur.lang, k), fixed: true }, ...(k === 'noheard2' && !cur.helper ? [{ key: 'helper.offer', text: t(cur.lang, 'helper.offer'), fixed: true }] : [])];
        setSay(line);
        await speakAll(line, cur.lang);
        if (my === runId.current && silent.current < SECOND_SILENCE && listensNow(sRef.current, kbRef.current)) void listen();
        else setMood('idle');
      } else setMood('idle');
      return;
    }
    silent.current = 0;
    void handleText(r.text, { heard: r });
  }

  async function apply(out: Out, opts: { askedAlts?: boolean; keepPaper?: boolean } = {}): Promise<void> {
    const before = sRef.current;
    commit(out.session);
    // A form just chosen, or a new language: the model's instruction for it is loaded into its cache before the next sentence.
    const n = out.session;
    if (getHealth().llm && ((n.step === 'REQUEST' && n.skillId !== before.skillId) || n.lang !== before.lang)) void warmModel(n.skillId, n.lang);
    setSay(out.say);
    setMood(out.mood);
    // A turn about a paper opens its panel; the next turn that is not about it closes it.
    setPaper((cur) => (opts.keepPaper ? cur : paperAfterTurn(cur, out, opts.askedAlts, before)));
    setPhase('speaking');
    setTimeout(() => {
      if (phRef.current !== 'listening') setHeard('');
    }, HEARD_CLEAR_MS);
    const my = ++runId.current;
    if (out.navigate) {
      // The form is confirmed: the next screen opens at once, waiting for no speech. To the token page, which sends the
      // form to the counter and shows the token number; or, with answers missing, to the print sheet, which marks them
      // for the employee.
      stopSpeaking();
      setPhase('idle');
      setMood('idle');
      if (out.navigate === 'submit') viewTransition(() => router.push('/token'), () => !!document.querySelector('.tokenpage'));
      else viewTransition(() => router.push('/print'), () => !!document.querySelector('.sheet'));
      return;
    }
    waiting.current = !!out.pause;
    setPaused(!!out.pause);
    const done = await speakAll(out.say, out.session.lang, { slow: out.slow, onItem: (_i, it) => my === runId.current && setReading(it) });
    if (my !== runId.current) return;
    setPhase('idle');
    setMood('idle');
    // A private number is typed, never listened for: the keypad opens instead of the microphone. In keyboard mode Mitra
    // does not start listening by herself, nor after "wait a moment" (lib/typing.ts).
    const next = afterSpeech(out.session, done, kbRef.current, out.pause);
    if (demoRef.current) return;
    if (next === 'keypad') setPad(true);
    else if (next === 'listen') void listen();
  }

  async function handleText(raw: string, opts: { source?: TurnSource; heard?: ListenResult } = {}): Promise<void> {
    stopSpeaking();
    stopListening();
    waiting.current = false;
    setPaused(false);
    const my = ++runId.current;
    // The keypad opened without keyboard mode closes after the turn; the typing box (keyboard mode) stays open.
    setPad(false);
    const cur = sRef.current;
    const turn = turnLog.begin(opts.heard?.timing, stepCode(cur));
    // Private numbers are hidden first; then the offline rules label the sentence and decide whether the model is needed (lib/turn).
    const p = prepareTurn(cur, raw, { source: opts.source ?? (opts.heard ? 'voice' : 'typed'), confidence: opts.heard?.confidence });
    setPhase('processing');
    setMood('thinking');
    setHeard(p.privateEntry ? MASK : p.text);
    // Every sentence but the fast path goes to the model when one is set; it only labels, and the engine decides.
    const h = demoRef.current ? { ...getHealth(), llm: false } : getHealth();
    let hold: Promise<boolean> | undefined;
    let holdTimer: number | undefined;
    const replyReady = new AbortController();
    if (asksModel(p, h.llm)) {
      // While the model works: the reply the offline rules expect is made ready (it is usually the same), and after a
      // moment a short holding line is said once, so the wait is not silent.
      const guess = step(cur, p.local);
      prefetchSpeech([{ say: guess.say.slice(0, 2), lang: guess.session.lang, slow: guess.slow }]);
      holdTimer = window.setTimeout(() => {
        if (my === runId.current) hold = speakHold(holdLine(cur.lang), cur.lang, replyReady.signal);
      }, HOLD_AFTER_MS);
    }
    // A model that hung or failed twice in a row is skipped for a while, and the offline rules answer at once (lib/breaker.ts).
    const { interp, via, reason } = await interpretTurn(cur, p, { enabled: h.llm, timeoutMs: clientAbortMs(h.llmTimeoutMs), fetch: (u, init) => fetch(u, init), breaker: breakers.llm });
    window.clearTimeout(holdTimer);
    replyReady.abort();
    turnLog.markInterpret(turn, via, reason);
    // The model answered, or could not be reached (its note shows until it answers again).
    if (via === 'llm') markService('llm', true);
    else if (reason === 'http' || reason === 'error' || reason === 'timeout') markService('llm', false);
    // A holding line already sounding is short: the reply starts when it ends, never over it.
    const held = hold ? await hold : false;
    // Anything since (a wipe, a tap, a new turn) wins: a late model answer must not bring back an old session.
    if (my !== runId.current) return;
    // "Okay…" was just said: the reply does not open with another acknowledgement ("Okay… Got it.").
    await apply(afterHold(step(cur, interp), held), { askedAlts: asksAlts(interp) });
  }

  /** Mitra stops speaking and listening. */
  function interrupt(): void {
    stopSpeaking();
    stopListening();
  }

  /** Mitra stops, and whatever turn was under way is dropped. */
  function cancel(): void {
    interrupt();
    runId.current++;
    setPhase('idle');
  }

  /** Mitra stops and goes quiet, for a sheet or a question on top of the conversation (voice settings, "start again?"). */
  function hush(): void {
    cancel();
    setMood('idle');
  }

  /**
   * A tap (or a pick) that the engine takes like a spoken turn: Mitra stops, and the reply is said. `input` is what the
   * tap means, or the engine call that takes it (pickAlt, pickNamePart).
   */
  function tap(input: Interp | ((cur: Session) => Out)): void {
    interrupt();
    void apply(typeof input === 'function' ? input(sRef.current) : step(sRef.current, input));
  }

  /** A tap that changes the session with nothing to say (a paper tile): Mitra stops, and neither speaks nor listens. */
  function quietTap(change: (cur: Session) => Session): void {
    cancel();
    commit(change(sRef.current));
  }

  /** The mic, once the conversation is on: it ends keyboard mode, and listens (or stops listening, or asks again after a wait). */
  function mic(): void {
    // The mic ends keyboard mode: the box closes and the voice flow goes on.
    if (kbRef.current) {
      setKb(false);
      setPad(false);
    }
    if (phase === 'listening') return stopListening();
    stopSpeaking();
    const cur = sRef.current;
    // Back after "wait a moment": the question that was waiting, then listening (or the keypad) as after any question.
    if (waiting.current) {
      waiting.current = false;
      setPaused(false);
      silent.current = 0;
      return void apply({ session: cur, say: askedAgain(cur), mood: 'speaking' }, { keepPaper: true });
    }
    // A private number is typed, never spoken: on a keypad-only field the mic opens the keypad.
    if (cur.step === 'FIELDS' && cur.awaiting === 'value' && keypadOnly(currentField(cur))) return setPad(true);
    silent.current = 0;
    void listen();
  }

  /** The conversation's part of "start again": a new session in the same language, and nothing of the last applicant's. */
  function restart(): void {
    interrupt();
    // The previous applicant's read-backs (names, numbers) must not stay in memory.
    clearSpeechCache();
    runId.current++;
    // The session, and the submission id with its token: a new applicant's form must never update this one's record.
    wipeStored();
    commit(newSession(sRef.current.lang));
    setSay([]);
    setMood('idle');
    setPhase('idle');
    setHeard('');
    setPad(false);
    setKb(false);
    setReading(null);
    silent.current = 0;
    waiting.current = false;
    setPaused(false);
  }

  return {
    s, sRef, commit, say, mood, phase, phRef, heard, reading, paused, pad, setPad, kb, kbRef, setKb,
    handleText, apply, hush, tap, quietTap, mic, restart, demoRef,
  };
}

export type TurnLoop = ReturnType<typeof useTurnLoop>;
