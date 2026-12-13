'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Health, Lang, Mood, Out, Say, Session } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { clientAbortMs, silenceMsFor } from '@/lib/thresholds';
import { turnLog } from '@/lib/turnlog';
import { afterHold, asksModel, HOLD_AFTER_MS, interpretTurn, prepareTurn, stepCode, type TurnSource } from '@/lib/turn';
import { askedAgain, changeChoices, checklist, currentField, describeValue, expectsInput, expectsYesNo, failedGate, missingFields, nameFix, newSession, paperStop, pickAlt, pickNamePart, rowDisplay, skillOf, step, toggleDoc } from '@/lib/engine';
import { insteadLabel } from '@/lib/papers';
import { browserVoiceAvailable, clearSpeechCache, getHealth, listen, loadHealth, prefetchSpeech, speakAll, speakHold, stopListening, stopSpeaking, type ListenResult } from '@/lib/voice';
import { MASK, hasPersonalData, keypadOnly, maskPrivateNumbers } from '@/lib/privacy';
import { ACK_IDS, warmModel } from '@/lib/llm';
import { faceFor, reviewLine, sceneKey } from '@/lib/screen';
import { afterSpeech, dateInputToText, formatDateTyping, inputKindFor, keyboardAfterSend, keyStopsSpeech, listensNow } from '@/lib/typing';
import { langFromSearch } from '@/lib/landing';
import { resumeFromPrint, wipeStored } from '@/lib/printpage';
import { markService } from '@/lib/status';
import { breakers } from '@/lib/breaker';
import ServiceNotes from '@/components/ServiceNotes';
import { resumeFromGate } from '@/lib/gatestop';
import Mitra from '@/components/Mitra';
import { reducedMotion, Scene, viewTransition } from '@/components/Motion';
import { useIdleWipe } from '@/components/hooks/useIdleWipe';
import { useGateCountdown } from '@/components/hooks/useGateCountdown';
import ConfirmWipe from '@/components/ConfirmWipe';
import Catalogue from '@/components/Catalogue';
import NameParts from '@/components/NameParts';
import ChangePicker from '@/components/ChangePicker';
import Waveform from '@/components/Waveform';
import ProgressDots from '@/components/ProgressDots';
import FormStrip from '@/components/FormStrip';
import TurnTimings from '@/components/TurnTimings';
import VoiceSheet, { VoiceButton } from '@/components/VoiceSheet';
import { Card, Chip, PillButton, RoundButton } from '@/components/ui';
import { LangChips } from '@/components/LangChips';
import { PaperTiles } from '@/components/PaperTiles';
import { FieldVisual } from '@/components/FieldVisual';
import { FieldBox, NameEdit } from '@/components/FieldBox';
import { Keypad } from '@/components/Keypad';
import { HandoffBar, Handoffs, type HandoffAct } from '@/components/Handoffs';
import PaperPanel, { asksAlts, openPaper, paperAfterTurn, type PaperOpen } from '@/components/PaperPanel';
import {
  BackIcon, CalendarIcon, CheckIcon, ChevronDownIcon, DocIcon, GridIcon, HashIcon, KeyboardIcon, MicIcon, PersonIcon,
  PrintIcon, QrIcon, RestartIcon, SendIcon, SpeakerIcon, XIcon,
} from '@/components/Icons';

type Phase = 'idle' | 'listening' | 'processing' | 'speaking';
const KEY = 'formmitra.session';
const FORMS_ID = 'forms';
const greetLine = (l: Lang): Say => ({ key: 'greet', text: t(l, 'greet'), fixed: true });
/** Said once while the model is still working on a turn (lib/turn.ts HOLD_AFTER_MS). */
const holdLine = (l: Lang): Say => ({ key: 'hold.ok', text: t(l, 'hold.ok'), fixed: true });
/** The acknowledgements a model may pick (lib/llm.ts ACK_IDS): fixed lines, so they are made ready like the greeting. */
const ackLines = (l: Lang): Say[] => ACK_IDS.map((id) => ({ key: `ack.${id}`, text: t(l, `ack.${id}`), fixed: true }));

export default function Home() {
  const router = useRouter();
  const [s, setS] = useState<Session>(() => newSession('gu'));
  const sRef = useRef(s);
  const [say, setSay] = useState<Say[]>([]);
  const [mood, setMood] = useState<Mood>('idle');
  const [phase, setPhaseState] = useState<Phase>('idle');
  const phRef = useRef<Phase>('idle');
  const [heard, setHeard] = useState('');
  const [typed, setTyped] = useState('');
  const [started, setStarted] = useState(false);
  // An i18n key, so the notice follows the language picked after it showed.
  const [notice, setNotice] = useState('');
  // What /api/health said (null until it answers): which services have their keys set, for the notes on this screen.
  const [health, setHealth] = useState<Health | null>(null);
  // The keypad opened without keyboard mode: by its button at a registration number, or by itself for a private number.
  // It closes after the turn, as before.
  const [pad, setPad] = useState(false);
  // Keyboard mode, which is the same as the typing box being open: from the moment the quiet keyboard icon (or "Type")
  // opens it, listening stops and Mitra does not listen by herself after she speaks; a keystroke stops her speech.
  // The box stays open from question to question (the keypad at a registration or private number) until it is closed
  // (the icon again, Escape) or the mic is tapped. Kept here, never in the session (it goes to the server and to storage).
  const [kb, setKbState] = useState(false);
  const kbRef = useRef(false);
  const setKb = useCallback((v: boolean) => {
    kbRef.current = v;
    setKbState(v);
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [helloIdx, setHelloIdx] = useState(0);
  // The line being spoken right now (review rows carry the field they read in `focus`).
  const [reading, setReading] = useState<Say | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // The paper whose "What is this?" panel is open: from the "?" on its tile, or from a turn about it (Out.paper).
  const [paper, setPaper] = useState<PaperOpen | null>(null);
  const silent = useRef(0);
  // The person asked Mitra to wait ("ek minute", Out.pause): she does not listen until the mic is tapped, and then asks the
  // waiting question again before she listens. Typing or a tap goes on as usual.
  const waiting = useRef(false);
  const [paused, setPaused] = useState(false);
  const runId = useRef(0);

  const setPhase = (p: Phase) => {
    phRef.current = p;
    setPhaseState(p);
  };

  const commit = useCallback((n: Session) => {
    sRef.current = n;
    setS(n);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(n));
    } catch {
      /* storage may be blocked; the demo still works in memory */
    }
  }, []);

  const resumed = useRef<Out | null>(null);
  useEffect(() => {
    // "Go back to edit" on the print page leaves a one-time flag: those answers return to the review (kept in a ref, so
    // React's second mount in development resumes too). A failed rule check whose countdown is running is resumed with the
    // time it had left (lib/gatestop.ts). Nothing else is ever resumed.
    resumed.current ??= resumeFromPrint() ?? resumeFromGate();
    let live = true;
    if (resumed.current) {
      // The review shows at once; Mitra speaks once the voice settings are known (below), so the line is in the chosen voice.
      setStarted(true);
      commit(resumed.current.session);
    } else {
      // Whatever a reload or Back from /print left in storage (the session, the print countdown) is wiped now.
      wipeStored();
      // Audio kept from an earlier applicant (who may have left via the print page) goes too.
      clearSpeechCache();
      // The landing page hands over the chosen language; a resumed session keeps its own.
      const l = langFromSearch(window.location.search);
      if (l && l !== sRef.current.lang) commit(newSession(l));
    }
    void loadHealth().then((h) => {
      setHealth(h);
      // The greeting, the holding line and the acknowledgements are ready before the first tap, and the model's instruction
      // for the welcome screen is loaded into its cache.
      const l = sRef.current.lang;
      prefetchSpeech([{ say: [greetLine(l), holdLine(l), ...ackLines(l)], lang: l }]);
      if (h.llm) void warmModel(resumed.current?.session.skillId ?? null, l);
      // Unless the person has already moved on (a tap on a row, say): then that turn has spoken.
      if (live && resumed.current && sRef.current === resumed.current.session) void apply(resumed.current);
      if (!h.stt && !browserVoiceAvailable(sRef.current.lang) && typeof window !== 'undefined') {
        const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
        if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setNotice('ui.no_voice');
      }
    });
    return () => {
      live = false;
      stopSpeaking();
      stopListening();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Have the token page and the print sheet ready, so the move after the yes does not wait.
  useEffect(() => {
    if (s.step !== 'REVIEW') return;
    router.prefetch('/token');
    router.prefetch('/print');
  }, [s.step, router]);

  // Welcome: Mitra says hello in Gujarati, Hindi and English in turn.
  useEffect(() => {
    if (started) return;
    const id = window.setInterval(() => setHelloIdx((x) => x + 1), 2200);
    return () => window.clearInterval(id);
  }, [started]);

  // Welcome on a laptop: the forms sit below the first screenful, and the hint that points to them fades once they are in view.
  const [formsInView, setFormsInView] = useState(false);
  useEffect(() => {
    const el = started ? null : document.getElementById(FORMS_ID);
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setFormsInView(e.isIntersecting), { rootMargin: '0px 0px -15% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [started]);
  const toForms = () => document.getElementById(FORMS_ID)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });

  // Review: keep the row being read aloud in view.
  const readingField = phase === 'speaking' ? reading?.focus : undefined;
  useEffect(() => {
    if (!readingField) return;
    const row = rowsRef.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(readingField)}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [readingField]);

  const doListen = useCallback(async () => {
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
    const r = await listen(cur.lang, {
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
      if (silent.current < 3) {
        const k = silent.current >= 2 ? 'noheard2' : 'noheard';
        // The desk helper is offered only if it has not been called already.
        const line: Say[] = [{ key: k, text: t(cur.lang, k), fixed: true }, ...(k === 'noheard2' && !cur.helper ? [{ key: 'helper.offer', text: t(cur.lang, 'helper.offer'), fixed: true }] : [])];
        setSay(line);
        await speakAll(line, cur.lang);
        if (my === runId.current && silent.current < 2 && listensNow(sRef.current, kbRef.current)) void doListen();
        else setMood('idle');
      } else setMood('idle');
      return;
    }
    silent.current = 0;
    void handleText(r.text, { heard: r });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = useCallback(
    async (out: Out, opts: { askedAlts?: boolean; keepPaper?: boolean } = {}) => {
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
      }, 1800);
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
      if (next === 'keypad') setPad(true);
      else if (next === 'listen') void doListen();
    },
    [commit, doListen, router],
  );

  const handleText = useCallback(
    async (raw: string, opts: { source?: TurnSource; heard?: ListenResult } = {}) => {
      stopSpeaking();
      stopListening();
      waiting.current = false;
      setPaused(false);
      const my = ++runId.current;
      // The keypad opened without keyboard mode closes after the turn; the typing box (keyboard mode) stays open.
      setPad(false);
      const cur = sRef.current;
      const turn = turnLog.begin(opts.heard?.timing, stepCode(cur));
      // Private numbers are hidden first; then the offline rules label the sentence and decide whether the model is needed (lib/turn.ts).
      const p = prepareTurn(cur, raw, { source: opts.source ?? (opts.heard ? 'voice' : 'typed'), confidence: opts.heard?.confidence });
      setPhase('processing');
      setMood('thinking');
      setHeard(p.privateEntry ? MASK : p.text);
      // Every sentence but the fast path goes to the model when one is set; it only labels, and the engine decides.
      const h = getHealth();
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
    },
    [apply],
  );

  const start = useCallback(async () => {
    setStarted(true);
    const cur = sRef.current;
    await apply({ session: cur, say: [greetLine(cur.lang)], mood: 'speaking' });
  }, [apply]);

  const pickLang = (l: Lang) => {
    if (!started) {
      commit({ ...sRef.current, lang: l });
      prefetchSpeech([{ say: [greetLine(l), holdLine(l), ...ackLines(l)], lang: l }]);
      if (getHealth().llm) void warmModel(sRef.current.skillId, l);
      return;
    }
    stopSpeaking();
    stopListening();
    void apply(step(sRef.current, { intent: 'lang', text: '', lang: l }));
  };

  const restart = () => {
    stopSpeaking();
    stopListening();
    // The previous applicant's read-backs (names, numbers) must not stay in memory.
    clearSpeechCache();
    runId.current++;
    // The session, and the submission id with its token: a new applicant's form must never update this one's record.
    wipeStored();
    commit(newSession(sRef.current.lang));
    setSay([]);
    setStarted(false);
    setMood('idle');
    setPhase('idle');
    setHeard('');
    setTyped('');
    setPad(false);
    setKb(false);
    setPaper(null);
    setConfirmWipe(false);
    setReading(null);
    silent.current = 0;
    waiting.current = false;
    setPaused(false);
  };
  // "Start again" clears everything, so it asks first when there are answers to lose.
  const askRestart = () => {
    if (!hasPersonalData(sRef.current)) return restart();
    stopSpeaking();
    stopListening();
    runId.current++;
    setPhase('idle');
    setMood('idle');
    setConfirmWipe(true);
  };
  // Five minutes with no tap and no answer: everything is wiped and the welcome screen returns (lib/thresholds.ts).
  useIdleWipe(started, restart, s);
  // Stopped at a failed rule check: once Mitra has said why, two minutes back to the start, then everything is wiped as on
  // the print page. "Change my answer" ends the countdown; calling the helper does not.
  // Stopped at a paper the form cannot be done without: the same.
  const gateSecs = useGateCountdown(started && (!!failedGate(s) || !!paperStop(s)), phase === 'idle' || phase === 'listening', () => {
    wipeStored();
    restart();
  });

  // Opening the box is keyboard mode: listening stops at once (what it heard is dropped, see doListen), and Mitra does not
  // listen again after the line she is saying. Closing it ends keyboard mode and starts nothing by itself: if Mitra is still
  // speaking she listens after that line as usual, otherwise the mic brings voice back.
  const openKeyboard = () => {
    setKb(true);
    stopListening();
  };
  const closeKeyboard = useCallback(() => {
    setPad(false);
    setKb(false);
  }, [setKb]);
  // Escape closes the box (and ends keyboard mode), unless a sheet above it is open: that one closes first.
  const overlay = !!paper || voiceOpen || confirmWipe;
  const sheetOpen = kb || pad;
  useEffect(() => {
    if (!sheetOpen || overlay) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeKeyboard();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen, overlay, closeKeyboard]);
  // In keyboard mode the input keeps the focus from one question to the next.
  useEffect(() => {
    if (kb) inputRef.current?.focus({ preventScroll: true });
  }, [kb, s]);

  const onMic = () => {
    if (!started) return void start();
    // The mic ends keyboard mode: the box closes and the voice flow goes on as before.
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
    void doListen();
  };

  const toggleKeyboard = () => (kb ? closeKeyboard() : openKeyboard());
  // The keypad button at a registration number: the keypad alone, as before (in keyboard mode it closes keyboard mode).
  const togglePad = () => (kb ? closeKeyboard() : setPad((v) => !v));
  // Sent from the typing box or the keypad. Only the box keeps keyboard mode on (lib/typing.ts): a keypad entry leaves the
  // mode as it was, so a voice user's keypad closes after the turn and Mitra listens again. The box is emptied and keeps
  // the focus for the next question.
  const sendTyped = (v: string, source: TurnSource) => {
    setKb(keyboardAfterSend(source, kbRef.current));
    setTyped('');
    void handleText(v, { source });
    if (source === 'typed') inputRef.current?.focus();
  };
  // A keystroke stops a reply or a prompt (lib/typing.ts keyStopsSpeech): the person is answering. The holding line said
  // while a sent answer is worked on is left to finish.
  const onType = (v: string) => {
    if (keyStopsSpeech(phRef.current)) stopSpeaking();
    setTyped(inputKind === 'date' ? formatDateTyping(typed, v) : v);
  };

  const repeat = () => {
    stopSpeaking();
    stopListening();
    void apply(step(sRef.current, { intent: 'repeat', text: '' }));
  };

  const goBack = () => {
    stopSpeaking();
    stopListening();
    void apply(step(sRef.current, { intent: 'back', text: '' }));
  };

  // Voice settings: quiet the conversation while the person listens to samples.
  const openVoice = () => {
    stopSpeaking();
    stopListening();
    runId.current++;
    setPhase('idle');
    setMood('idle');
    setVoiceOpen(true);
  };

  const onToggleDoc = (id: string) => {
    stopSpeaking();
    stopListening();
    runId.current++;
    setPhase('idle');
    commit(toggleDoc(sRef.current, id));
  };

  // "I have it after all", tapped on the card of a paper the form stopped at: the same as saying it.
  const onHavePaper = (docId: string) => {
    stopSpeaking();
    stopListening();
    void apply(step(sRef.current, { intent: 'doc', text: '', docs: { [docId]: true } }));
  };

  // "I have this one instead", tapped on an alternative's tile: the same path as a spoken turn (the reply is spoken).
  const onPickAlt = (docId: string, kind: string) => {
    stopSpeaking();
    stopListening();
    void apply(pickAlt(sRef.current, docId, kind));
  };

  const onSaveName = (local: string, latin: string) => {
    stopSpeaking();
    stopListening();
    void apply(step(sRef.current, { intent: 'set', text: '', local, latin }));
  };

  const onPickPart = (idx: number) => {
    stopSpeaking();
    stopListening();
    void apply(pickNamePart(sRef.current, idx));
  };

  // "Which detail do you want to change?": a tap on a chip is the same as naming that detail.
  const onPickChange = (id: string) => {
    stopSpeaking();
    stopListening();
    void apply(step(sRef.current, { intent: 'change', text: '', field: id }));
  };

  const chooseService = (id: string) => {
    stopSpeaking();
    stopListening();
    setStarted(true);
    void apply(step(sRef.current, { intent: 'service', text: '', value: id }));
  };

  // The desk helper and "Other language": ordinary inputs for the engine, from any screen.
  const handoff = (intent: HandoffAct) => {
    stopSpeaking();
    stopListening();
    setStarted(true);
    void apply(step(sRef.current, { intent, text: '' }));
  };

  const sk = skillOf(s);
  const f = currentField(s);
  const yn = expectsYesNo(s) && !s.blocked;
  const lang = s.lang;
  const bubble = say.length ? say.map((x) => x.text).join(' ') : t(lang, 'greet');
  const now = phase === 'speaking' ? reading : null;
  const line = s.step === 'REVIEW' ? reviewLine(say, now, t(lang, 'review.intro')) : bubble;
  const micLabel =
    phase === 'listening' ? t(lang, 'mic.listening')
    : phase === 'processing' ? t(lang, 'mic.thinking')
    : phase === 'speaking' ? t(lang, 'ui.speaking')
    : !started || paused ? t(lang, 'mic.press')
    : yn ? t(lang, 'mic.yesno')
    : t(lang, 'mic.press');
  const fieldView = f && s.pending ? describeValue(s, f, { value: s.pending, latin: s.pendingLatin, local: s.pendingLocal }) : null;
  const partsView = nameFix(s);
  const changeView = changeChoices(s);
  const isReview = s.step === 'REVIEW';
  const inFields = s.step === 'FIELDS' && !!f;
  const boxes = f?.type === 'regno' ? 11 : f?.type === 'date' ? 8 : f?.type === 'amount' ? 7 : 10;
  const rowIcon = (type: string) => (type === 'regno' || type === 'amount' ? <HashIcon size={20} /> : type === 'date' ? <CalendarIcon size={20} /> : type === 'text' ? <DocIcon size={20} /> : <PersonIcon size={20} />);
  const helloLang = LANGS[(LANGS.findIndex((l) => l.code === lang) + helloIdx) % LANGS.length].code;
  // Open only while the conversation is on and the paper is one of this form's.
  const paperView = started && paper && sk?.documents.some((d) => d.id === paper.id) ? paper : null;
  // A field whose value goes on the keypad (a private number, a registration number): its keypad button stays in the dock.
  const keypadField = inFields && s.awaiting === 'value' && (f?.type === 'regno' || keypadOnly(f));
  const inputKind = inputKindFor(s);
  const micIcon = phase === 'listening' ? <Waveform mode="listening" /> : phase === 'speaking' ? <Waveform mode="speaking" /> : <MicIcon size={34} />;

  return (
    <main className={`app ${started ? 'live' : 'intro'}${paperView ? ' paper-open' : ''}`} data-keyboard={kb ? 'on' : undefined}>
      <div className="top">
        <div className="brand">{t(lang, 'app.name')}</div>
        <div className="topr">
          {started && !isReview && s.step !== 'REQUEST' && s.step !== 'WELCOME' && (
            <button className="iconbtn" onClick={goBack} aria-label="Back"><BackIcon size={20} /></button>
          )}
          {started && <button className="iconbtn" onClick={askRestart} aria-label={t(lang, 'ui.restart')}><RestartIcon size={20} /></button>}
          <VoiceButton lang={lang} onClick={openVoice} />
          <LangChips lang={lang} onPick={pickLang} />
        </div>
      </div>
      <HandoffBar lang={lang} helper={!!s.helper} onAct={handoff} />
      {started && <ProgressDots s={s} />}
      <ServiceNotes lang={lang} uses={['stt', 'tts', 'llm']} health={health} extra={notice} full={!started} />

      {!started ? (
        <div className="main">
          <div className="welcome">
            <div className="halo">
              <Mitra mood="hello" />
              <div className="hello"><Scene kind="text" k={helloLang}><span lang={helloLang}>{t(helloLang, 'hello')}</span></Scene></div>
            </div>
            <div className="sub">{t(lang, 'ui.welcome_sub')}</div>
            {/* laptop only (globals.css): the first screenful is Mitra and the mic; this points to the forms below it */}
            <button type="button" className={`scrollhint${formsInView ? ' gone' : ''}`} onClick={toForms}>
              <span>{t(lang, 'ui.forms_below')}</span>
              <ChevronDownIcon size={26} />
            </button>
            <Catalogue id={FORMS_ID} lang={lang} onChoose={chooseService} />
            <div className="askhint">{t(lang, 'ui.ask_anything_welcome')}</div>
          </div>
        </div>
      ) : (
        <>
        <div className="talk">
          <div className="stage">
            <Mitra mood={faceFor(mood, s, now?.key)} />
            <div className={`bubble${phase === 'speaking' ? ' talking' : ''}`} aria-live="polite">
              <button className="spk" onClick={repeat} aria-label="Repeat"><SpeakerIcon size={18} /></button>
              <Scene kind="text" k={line}><span>{line}</span></Scene>
            </div>
          </div>

          {heard && !isReview && (
            <div className="heardchip"><MicIcon size={14} /> {heard}</div>
          )}
        </div>

        <Scene className="main" k={sceneKey(s)} after={sk && s.step === 'FIELDS' ? <FormStrip s={s} /> : null}>
          <Handoffs s={s} say={say} onAct={handoff} onBack={goBack} onRestart={askRestart} onType={openKeyboard} onPickLang={pickLang} onSession={commit} gateSecs={gateSecs} onHave={onHavePaper} />

          {changeView.length > 0 && <ChangePicker lang={lang} options={changeView} onPick={onPickChange} />}

          {s.step === 'WELCOME' && <Catalogue lang={lang} choices={s.choices} onChoose={chooseService} />}

          {sk && s.step === 'DOCS' && !s.blocked && <PaperTiles skill={sk} s={s} onToggle={onToggleDoc} onInfo={(id) => setPaper(openPaper(id, false, true))} />}

          {inFields && f && (
            <Card className="fieldcard">
              <FieldVisual lang={lang} field={f} skill={sk ?? null} s={s} />
              <FieldBox key={s.awaiting === 'confirm' && fieldView ? `v:${fieldView.display}` : 'ask'} lang={lang} field={f} view={s.awaiting === 'confirm' ? fieldView : null} boxes={boxes} />
              {partsView && <NameParts lang={lang} words={partsView.words} chosen={partsView.chosen} onPick={onPickPart} />}
              {/* Below the box, so the picture and the box stay put when the picker goes away on the read-back. */}
              {f.type === 'date' ? (
                s.awaiting === 'value' && (
                  <div style={{ marginTop: 12 }}>
                    <input
                      className="dateinput"
                      type="date"
                      aria-label={t(lang, 'ui.pick_date')}
                      max={new Date().toISOString().slice(0, 10)}
                      onChange={(e) => e.target.value && void handleText(dateInputToText(e.target.value), { source: 'tap' })}
                    />
                  </div>
                )
              ) : null}
              {s.awaiting === 'confirm' && fieldView?.names && (
                <NameEdit key={`${fieldView.names.local}|${fieldView.names.latin}`} lang={lang} local={fieldView.names.local} latin={fieldView.names.latin} onSave={onSaveName} />
              )}
            </Card>
          )}

          {isReview && sk && (
            <Card className="form">
              <h3>
                <span>{t(lang, 'print.title')}</span>
                <QrIcon size={22} />
              </h3>
              <div className="rows" ref={rowsRef}>
                <div className="rrow cur" style={{ cursor: 'default' }}>
                  <span className="ic"><DocIcon size={20} /></span>
                  <span className="tx">{t(lang, 'print.service')}<b>{t(lang, sk.titleKey)}</b></span>
                  <span className="stat ok"><CheckIcon size={14} /></span>
                </div>
                {sk.fields.map((fl) => {
                  const a = s.answers[fl.id];
                  const val = rowDisplay(s, fl);
                  const [main, sub] = val.split(' · ');
                  return (
                    <button key={fl.id} data-field={fl.id} className={`rrow${now?.focus === fl.id ? ' reading' : ''}`} onClick={() => void apply(step(s, { intent: 'change', text: '', field: fl.id }))}>
                      <span className="ic">{rowIcon(fl.type)}</span>
                      <span className="tx">{t(lang, fl.labelKey)}<b>{main || '—'}</b>{sub && <small>{sub}</small>}</span>
                      <span className={`stat ${a?.confirmed ? 'ok' : ''}`}>{a?.confirmed && <CheckIcon size={14} />}</span>
                    </button>
                  );
                })}
              </div>
              <div className="bring">
                <span>{t(lang, 'print.checklist')}</span>
                {checklist(s).map((c) => {
                  // A paper said to be missing still goes on the list to bring, marked as missing rather than ticked.
                  const miss = !c.optional && s.docs[c.id] === false;
                  return (
                    <Chip key={c.id} miss={miss}>
                      {miss ? <span aria-hidden="true">✗</span> : <CheckIcon size={12} />} {insteadLabel(lang, c.labelKey, c.alt)}
                      {miss && <em>· {t(lang, 'print.missing')}</em>}
                    </Chip>
                  );
                })}
              </div>
              {/* The yes to the review's question ("if everything is correct and true…") is this declaration. */}
              <p className="review-decl">{t(lang, 'declaration')}</p>
            </Card>
          )}
        </Scene>
        </>
      )}

      {started && (kb || (pad && keypadField)) && (
        // The keypad only for a field that takes it; everywhere else (rule questions, papers, read-backs, the review) the
        // typing box, with the keyboard that suits the field: numbers for digits, amounts and dates, plain text otherwise.
        keypadField ? (
          <Keypad key={f?.id} lang={lang} field={f} onDone={(d) => sendTyped(d, 'keypad')} />
        ) : (
          <form className="sheetpanel" data-keyboard={kb ? 'on' : 'off'} onSubmit={(e) => { e.preventDefault(); if (typed.trim()) sendTyped(typed, 'typed'); }}>
            <div className="typed">
              <input
                ref={inputRef}
                autoFocus
                value={typed}
                onChange={(e) => onType(e.target.value)}
                placeholder={t(lang, inputKind === 'date' ? 'ui.date_typed' : 'ui.type_here')}
                aria-label={t(lang, 'ui.type_here')}
                data-kind={inputKind}
                inputMode={inputKind === 'date' || inputKind === 'numeric' ? 'numeric' : 'text'}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="send"
              />
              <button className="pill" type="submit">{t(lang, 'ui.send')}</button>
            </div>
          </form>
        )
      )}

      <div className="dock">
        {isReview ? (
          <>
            <div className="printrow">
              <RoundButton label="Repeat" onClick={repeat}><SpeakerIcon size={22} /></RoundButton>
              {/* With answers missing the form cannot be sent: the same button prints it for the employee instead. */}
              <PillButton onClick={() => void handleText('print', { source: 'tap' })}>
                {missingFields(s).length > 0 ? <><PrintIcon size={22} /> <span className="pl">{t(lang, 'print.button')}</span></> : <><SendIcon size={22} /> <span className="pl">{t(lang, 'submit.button')}</span></>}
              </PillButton>
              {/* The quiet typing box at the review too: "change the name" or "send" can be typed. The rows stay tappable. */}
              <button type="button" className="kbquiet" aria-label={t(lang, 'ui.type_here')} aria-expanded={kb} onClick={toggleKeyboard}><KeyboardIcon size={20} /></button>
            </div>
            <div className="mic-label" style={{ fontSize: 13, color: 'var(--muted)' }}>{phase === 'listening' ? t(lang, 'mic.listening') : ''}</div>
          </>
        ) : (
          <>
            <div className="controls">
              <div className="slot l">
                {started && yn ? (
                  <>
                    <RoundButton key="no" tone="no" label={t(lang, 'no')} showLabel onClick={() => void handleText(t(lang, 'no'), { source: 'tap' })}><XIcon size={24} /></RoundButton>
                  </>
                ) : started && keypadField ? (
                  <>
                    <RoundButton key="kp" label={t(lang, 'ui.keypad')} onClick={togglePad}><GridIcon size={24} /></RoundButton>
                  </>
                ) : null}
              </div>
              <div className="micwrap">
                <div className={`micring ${phase}`}>
                  <button className="mic" onClick={onMic} aria-label={micLabel}><span key={phase} className="mic-ic">{micIcon}</span></button>
                </div>
                <div key={micLabel} className="mic-label">{micLabel}</div>
              </div>
              <div className="slot r">
                {started && yn ? (
                  <>
                    <RoundButton key="yes" tone="yes" label={t(lang, 'yes')} showLabel onClick={() => void handleText(t(lang, 'yes'), { source: 'tap' })}><CheckIcon size={26} /></RoundButton>
                  </>
                ) : null}
              </div>
              {/* On every step the typing box is there for those who would rather type or tap: a quiet button in the corner,
                  away from Yes, No and the mic. It opens the box (the keypad at a private or registration number), which is
                  keyboard mode: listening stops at once and Mitra does not listen by herself until the box is closed again
                  (this button, Escape) or the mic is tapped. */}
              {started && (
                <button type="button" className="kbquiet" aria-label={t(lang, 'ui.type_here')} aria-expanded={kb} onClick={toggleKeyboard}><KeyboardIcon size={20} /></button>
              )}
            </div>
          </>
        )}
      </div>
      {paperView && sk && <PaperPanel s={s} skill={sk} open={paperView} onPick={onPickAlt} onClose={() => setPaper(null)} />}
      {confirmWipe && <ConfirmWipe lang={lang} onYes={restart} onNo={() => { setConfirmWipe(false); repeat(); }} />}
      {voiceOpen && <VoiceSheet lang={lang} onClose={() => setVoiceOpen(false)} />}
      <TurnTimings />
    </main>
  );
}
