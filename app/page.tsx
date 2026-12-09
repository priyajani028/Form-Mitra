'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Health, Lang, Mood, Out, Say, Session } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { clientAbortMs, silenceMsFor } from '@/lib/thresholds';
import { turnLog } from '@/lib/turnlog';
import { afterHold, asksModel, HOLD_AFTER_MS, interpretTurn, prepareTurn, stepCode, type TurnSource } from '@/lib/turn';
import { changeChoices, checklist, currentField, describeValue, expectsInput, expectsYesNo, failedGate, missingFields, nameFix, newSession, pickAlt, pickNamePart, rowDisplay, skillOf, step, toggleDoc } from '@/lib/engine';
import { insteadLabel } from '@/lib/papers';
import { browserVoiceAvailable, clearSpeechCache, getHealth, listen, loadHealth, prefetchSpeech, speakAll, speakHold, stopListening, stopSpeaking, type ListenResult } from '@/lib/voice';
import { MASK, hasPersonalData, keypadOnly, maskPrivateNumbers } from '@/lib/privacy';
import { ACK_IDS, warmModel } from '@/lib/llm';
import { faceFor, reviewLine, sceneKey } from '@/lib/screen';
import { resumeFromPrint, wipeStored } from '@/lib/printpage';
import { markService } from '@/lib/status';
import ServiceNotes from '@/components/ServiceNotes';
import { resumeFromGate } from '@/lib/gatestop';
import Mitra from '@/components/Mitra';
import { reducedMotion, Scene, viewTransition } from '@/components/Motion';
import { useIdleWipe } from '@/components/useIdleWipe';
import { useGateCountdown } from '@/components/useGateCountdown';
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
import { DocCards, FieldBox, FieldVisual, Keypad, LangChips, NameEdit } from '@/components/Widgets';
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
  const [panel, setPanel] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [helloIdx, setHelloIdx] = useState(0);
  // The line being spoken right now (review rows carry the field they read in `focus`).
  const [reading, setReading] = useState<Say | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // The paper whose "What is this?" panel is open: from the "?" on its tile, or from a turn about it (Out.paper).
  const [paper, setPaper] = useState<PaperOpen | null>(null);
  const silent = useRef(0);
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
        if (my === runId.current && silent.current < 2) void doListen();
        else setMood('idle');
      } else setMood('idle');
      return;
    }
    silent.current = 0;
    void handleText(r.text, { heard: r });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = useCallback(
    async (out: Out, opts: { askedAlts?: boolean } = {}) => {
      const before = sRef.current;
      commit(out.session);
      // A form just chosen, or a new language: the model's instruction for it is loaded into its cache before the next sentence.
      const n = out.session;
      if (getHealth().llm && ((n.step === 'REQUEST' && n.skillId !== before.skillId) || n.lang !== before.lang)) void warmModel(n.skillId, n.lang);
      setSay(out.say);
      setMood(out.mood);
      // A turn about a paper opens its panel; the next turn that is not about it closes it.
      setPaper((cur) => paperAfterTurn(cur, out, opts.askedAlts));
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
      const done = await speakAll(out.say, out.session.lang, { slow: out.slow, onItem: (_i, it) => my === runId.current && setReading(it) });
      if (my !== runId.current) return;
      setPhase('idle');
      setMood('idle');
      // A private number is typed, never listened for: the keypad opens instead of the microphone.
      if (done && out.session.step === 'FIELDS' && out.session.awaiting === 'value' && keypadOnly(currentField(out.session))) setPanel(true);
      else if (done && expectsInput(out.session)) void doListen();
    },
    [commit, doListen, router],
  );

  const handleText = useCallback(
    async (raw: string, opts: { source?: TurnSource; heard?: ListenResult } = {}) => {
      stopSpeaking();
      stopListening();
      const my = ++runId.current;
      setPanel(false);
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
      const { interp, via, reason } = await interpretTurn(cur, p, { enabled: h.llm, timeoutMs: clientAbortMs(h.llmTimeoutMs), fetch: (u, init) => fetch(u, init) });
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
    setPanel(false);
    setPaper(null);
    setConfirmWipe(false);
    setReading(null);
    silent.current = 0;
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
  const gateSecs = useGateCountdown(started && !!failedGate(s), phase === 'idle' || phase === 'listening', () => {
    wipeStored();
    restart();
  });

  const onMic = () => {
    if (!started) return void start();
    if (phase === 'listening') return stopListening();
    stopSpeaking();
    // A private number is typed, never spoken: on a keypad-only field the mic opens the keypad.
    const cur = sRef.current;
    if (cur.step === 'FIELDS' && cur.awaiting === 'value' && keypadOnly(currentField(cur))) return setPanel(true);
    silent.current = 0;
    void doListen();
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
    : !started ? t(lang, 'mic.press')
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
  const micIcon = phase === 'listening' ? <Waveform mode="listening" /> : phase === 'speaking' ? <Waveform mode="speaking" /> : <MicIcon size={34} />;

  return (
    <main className={`app ${started ? 'live' : 'intro'}${paperView ? ' paper-open' : ''}`}>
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
          <Handoffs s={s} say={say} onAct={handoff} onBack={goBack} onRestart={askRestart} onType={() => setPanel(true)} onPickLang={pickLang} onSession={commit} gateSecs={gateSecs} />

          {changeView.length > 0 && <ChangePicker lang={lang} options={changeView} onPick={onPickChange} />}

          {s.step === 'WELCOME' && <Catalogue lang={lang} choices={s.choices} onChoose={chooseService} />}

          {sk && s.step === 'DOCS' && <DocCards skill={sk} s={s} onToggle={onToggleDoc} onInfo={(id) => setPaper(openPaper(id, false, true))} />}

          {inFields && f && (
            <Card className="fieldcard">
              <FieldVisual lang={lang} field={f} documents={sk?.documents ?? []} />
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
                      onChange={(e) => e.target.value && void handleText(e.target.value, { source: 'tap' })}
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

      {panel && started && !isReview && (
        // The keypad only for a field that takes it; at a rule question or a failed one, the typing box.
        inFields && (f?.type === 'regno' || keypadOnly(f)) && s.awaiting === 'value' ? (
          <Keypad lang={lang} field={f} onDone={(d) => void handleText(d, { source: 'keypad' })} />
        ) : (
          <form className="sheetpanel" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { const v = typed; setTyped(''); void handleText(v, { source: 'typed' }); } }}>
            <div className="typed">
              <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t(lang, 'ui.type_here')} aria-label={t(lang, 'ui.type_here')} />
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
                {missingFields(s).length > 0 ? <><PrintIcon size={22} /> {t(lang, 'print.button')}</> : <><SendIcon size={22} /> {t(lang, 'submit.button')}</>}
              </PillButton>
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
                ) : started ? (
                  <>
                    <RoundButton key="kp" label={t(lang, 'ui.keypad')} onClick={() => setPanel((v) => !v)}><GridIcon size={24} /></RoundButton>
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
              {/* At a yes / no question the typing box is still there for a question ("why?", "any other option?"): a quiet
                  button in the corner, away from Yes and No. It opens and closes the box; listening goes on as before. */}
              {started && yn && (
                <button type="button" className="kbquiet" aria-label={t(lang, 'ui.type_here')} aria-expanded={panel} onClick={() => setPanel((v) => !v)}><KeyboardIcon size={20} /></button>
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
