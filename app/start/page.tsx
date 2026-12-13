'use client';
/**
 * /start, the app itself: the welcome screen (Mitra says hello, every form by category), then the conversation (Mitra and
 * her line, the step's card, the dock with the mic) until the form is confirmed and the token or print page opens.
 *
 * The conversation is a loop (components/start/useTurnLoop.ts): listen → handleText → apply, and round again. `runId` is
 * its cancel token: a tap, a new turn or a wipe bumps it, and async work that finds it changed stops. sRef, phRef and
 * kbRef mirror the session, the phase and keyboard mode for that async code. Taps reach the engine like spoken turns
 * (`tap`); keyboard mode and the typing box are in components/start/useKeyboardMode.ts. State changes only in lib/engine/.
 *
 * Demo mode (?demo=<story>, lib/demo.ts) adds a bar above the dock whose Next sends the story's next line as typed text.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { changeChoices, currentField, expectsYesNo, failedGate, missingFields, paperStop, pickAlt, pickNamePart, skillOf, step, toggleDoc } from '@/lib/engine';
import { getHealth, prefetchSpeech } from '@/lib/voice';
import { hasPersonalData } from '@/lib/privacy';
import { warmModel } from '@/lib/turn';
import { faceFor, micLabelKey, reviewLine, sceneKey, usesKeypad } from '@/lib/screen';
import { dateInputToText } from '@/lib/typing';
import { Scene } from '@/components/Motion';
import { useIdleWipe } from '@/components/hooks/useIdleWipe';
import { useGateCountdown } from '@/components/hooks/useGateCountdown';
import ConfirmWipe from '@/components/ConfirmWipe';
import Catalogue from '@/components/Catalogue';
import ChangePicker from '@/components/ChangePicker';
import FormStrip from '@/components/FormStrip';
import TurnTimings from '@/components/TurnTimings';
import VoiceSheet from '@/components/VoiceSheet';
import { PaperTiles } from '@/components/PaperTiles';
import { Handoffs, type HandoffAct } from '@/components/Handoffs';
import PaperPanel, { openPaper, type PaperOpen } from '@/components/PaperPanel';
import { useTurnLoop } from '@/components/start/useTurnLoop';
import { useKeyboardMode } from '@/components/start/useKeyboardMode';
import { useStartup } from '@/components/start/useStartup';
import { greetLine, readyLines } from '@/components/start/lines';
import { AppHeader } from '@/components/start/AppHeader';
import { Welcome, helloLangFor, useFormsHint, useHelloRotation } from '@/components/start/Welcome';
import { TalkStage } from '@/components/start/TalkStage';
import { FieldCard } from '@/components/start/FieldCard';
import { ReviewCard, useReadingRowScroll } from '@/components/start/ReviewCard';
import { TypingSheet } from '@/components/start/TypingSheet';
import { Dock } from '@/components/start/Dock';
import { DemoBar } from '@/components/start/DemoBar';
import { demoFromSearch, type DemoStory } from '@/lib/demo';

export default function StartPage() {
  const router = useRouter();
  const [started, setStarted] = useState(false);
  // An i18n key, so the notice follows the language picked after it showed.
  const [notice, setNotice] = useState('');
  // The paper whose "What is this?" panel is open: from the "?" on its tile, or from a turn about it (Out.paper).
  const [paper, setPaper] = useState<PaperOpen | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [typed, setTyped] = useState('');
  // Demo mode (lib/demo.ts): the story from ?demo=, and the place of its next line.
  const [story, setStory] = useState<DemoStory | null>(null);
  const [demoIdx, setDemoIdx] = useState(0);

  const loop = useTurnLoop({ router, setPaper, setNotice });
  const { s, sRef, commit, say, mood, phase, heard, reading, paused, kb, pad, apply, handleText, hush, tap } = loop;
  const health = useStartup({ sRef, commit, apply, setStarted, setNotice });

  // Have the token page and the print sheet ready, so the move after the yes does not wait.
  useEffect(() => {
    if (s.step !== 'REVIEW') return;
    router.prefetch('/token');
    router.prefetch('/print');
  }, [s.step, router]);

  // Read once, after the first render (the address is not known on the server).
  useEffect(() => {
    const d = demoFromSearch(window.location.search);
    if (!d) return;
    loop.demoRef.current = true;
    setStory(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const helloIdx = useHelloRotation(started);
  const { formsInView, toForms } = useFormsHint(started);
  // The line being spoken right now; on the review, its `focus` is the field whose row it reads.
  const now = phase === 'speaking' ? reading : null;
  const rowsRef = useReadingRowScroll(now?.focus);

  const restart = () => {
    loop.restart();
    setStarted(false);
    setTyped('');
    setPaper(null);
    setConfirmWipe(false);
    setDemoIdx(0);
  };
  // Demo mode's Next: the story's next line, sent like typed text.
  const demoNext = () => {
    const text = story?.lines[demoIdx];
    if (!text) return;
    setDemoIdx((i) => i + 1);
    setStarted(true);
    void handleText(text, { source: 'typed' });
  };
  // "Start again" clears everything, so it asks first when there are answers to lose.
  const askRestart = () => {
    if (!hasPersonalData(sRef.current)) return restart();
    hush();
    setConfirmWipe(true);
  };
  // Five minutes with no tap and no answer: everything is wiped and the welcome screen returns (lib/thresholds.ts).
  useIdleWipe(started, restart, s);
  // Stopped at a failed rule check or at a paper the form cannot be done without: once Mitra has said why, two minutes
  // back to the start, then everything is wiped as on the print page. "Change my answer" ends it; calling the helper does not.
  const gateSecs = useGateCountdown(started && (!!failedGate(s) || !!paperStop(s)), phase === 'idle' || phase === 'listening', restart);
  const keyboard = useKeyboardMode({ loop, typed, setTyped, overlay: !!paper || voiceOpen || confirmWipe });

  const start = () => {
    setStarted(true);
    const cur = sRef.current;
    void apply({ session: cur, say: [greetLine(cur.lang)], mood: 'speaking' });
  };
  const onMic = () => (started ? loop.mic() : start());
  const pickLang = (l: Lang) => {
    if (!started) {
      commit({ ...sRef.current, lang: l });
      prefetchSpeech([{ say: readyLines(l), lang: l }]);
      if (getHealth().llm) void warmModel(sRef.current.skillId, l);
      return;
    }
    tap({ intent: 'lang', text: '', lang: l });
  };
  const repeat = () => tap({ intent: 'repeat', text: '' });
  const goBack = () => tap({ intent: 'back', text: '' });
  // Voice settings: quiet the conversation while the person listens to samples.
  const openVoice = () => {
    hush();
    setVoiceOpen(true);
  };
  const onToggleDoc = (id: string) => loop.quietTap((cur) => toggleDoc(cur, id));
  // "I have it after all", tapped on the card of a paper the form stopped at: the same as saying it.
  const onHavePaper = (docId: string) => tap({ intent: 'doc', text: '', docs: { [docId]: true } });
  // "I have this one instead", tapped on an alternative's tile: the same path as a spoken turn (the reply is spoken).
  const onPickAlt = (docId: string, kind: string) => tap((cur) => pickAlt(cur, docId, kind));
  const onSaveName = (local: string, latin: string) => tap({ intent: 'set', text: '', local, latin });
  const onPickPart = (idx: number) => tap((cur) => pickNamePart(cur, idx));
  // "Which detail do you want to change?": a tap on a chip is the same as naming that detail.
  const onPickChange = (id: string) => tap({ intent: 'change', text: '', field: id });
  const chooseService = (id: string) => {
    setStarted(true);
    tap({ intent: 'service', text: '', value: id });
  };
  // The desk helper and "Other language": ordinary inputs for the engine, from any screen.
  const handoff = (intent: HandoffAct) => {
    setStarted(true);
    tap({ intent, text: '' });
  };

  const sk = skillOf(s);
  const f = currentField(s);
  const yn = expectsYesNo(s) && !s.blocked;
  const lang = s.lang;
  const bubble = say.length ? say.map((x) => x.text).join(' ') : t(lang, 'greet');
  const line = s.step === 'REVIEW' ? reviewLine(say, now, t(lang, 'review.intro')) : bubble;
  const micLabel = t(lang, micLabelKey(phase, started, paused, yn));
  const changeView = changeChoices(s);
  const isReview = s.step === 'REVIEW';
  // Open only while the conversation is on and the paper is one of this form's.
  const paperView = started && paper && sk?.documents.some((d) => d.id === paper.id) ? paper : null;
  const keypadField = usesKeypad(s);

  return (
    <main className={`app ${started ? 'live' : 'intro'}${paperView ? ' paper-open' : ''}`} data-keyboard={kb ? 'on' : undefined}>
      <AppHeader s={s} started={started} health={health} notice={notice} onBack={goBack} onRestart={askRestart} onVoice={openVoice} onPickLang={pickLang} onHandoff={handoff} />

      {!started ? (
        <Welcome lang={lang} helloLang={helloLangFor(lang, helloIdx)} formsInView={formsInView} onToForms={toForms} onChoose={chooseService} />
      ) : (
        <>
          <TalkStage face={faceFor(mood, s, now?.key)} talking={phase === 'speaking'} line={line} heard={isReview ? '' : heard} onRepeat={repeat} />

          <Scene className="main" k={sceneKey(s)} after={sk && s.step === 'FIELDS' ? <FormStrip s={s} /> : null}>
            <Handoffs s={s} say={say} onAct={handoff} onBack={goBack} onRestart={askRestart} onType={keyboard.openKeyboard} onPickLang={pickLang} onSession={commit} gateSecs={gateSecs} onHave={onHavePaper} />
            {changeView.length > 0 && <ChangePicker lang={lang} options={changeView} onPick={onPickChange} />}
            {s.step === 'WELCOME' && <Catalogue lang={lang} choices={s.choices} onChoose={chooseService} />}
            {sk && s.step === 'DOCS' && !s.blocked && <PaperTiles skill={sk} s={s} onToggle={onToggleDoc} onInfo={(id) => setPaper(openPaper(id, false, true))} />}
            {s.step === 'FIELDS' && f && (
              <FieldCard lang={lang} s={s} sk={sk} f={f} onPickPart={onPickPart} onPickDate={(v) => void handleText(dateInputToText(v), { source: 'tap' })} onSaveName={onSaveName} />
            )}
            {isReview && sk && (
              // A row uses the session of this render (not sRef), and does not stop Mitra first.
              <ReviewCard lang={lang} s={s} sk={sk} readingField={now?.focus} rowsRef={rowsRef} onRow={(id) => void apply(step(s, { intent: 'change', text: '', field: id }))} />
            )}
          </Scene>
        </>
      )}

      {started && (kb || (pad && keypadField)) && (
        <TypingSheet lang={lang} field={f} keypadField={keypadField} kb={kb} typed={typed} inputKind={keyboard.inputKind} inputRef={keyboard.inputRef} onType={keyboard.onType} onSend={keyboard.sendTyped} />
      )}

      {story && <DemoBar lang={lang} story={story} idx={demoIdx} phase={phase} onNext={demoNext} onExit={() => router.push('/')} />}
      <Dock
        lang={lang} isReview={isReview} started={started} phase={phase} yesNo={yn} keypadField={keypadField} micLabel={micLabel} kb={kb}
        missing={missingFields(s).length > 0}
        onRepeat={repeat} onPrint={() => void handleText('print', { source: 'tap' })}
        onNo={() => void handleText(t(lang, 'no'), { source: 'tap' })} onYes={() => void handleText(t(lang, 'yes'), { source: 'tap' })}
        onMic={onMic} onToggleKeyboard={keyboard.toggleKeyboard} onTogglePad={keyboard.togglePad}
      />
      {paperView && sk && <PaperPanel s={s} skill={sk} open={paperView} onPick={onPickAlt} onClose={() => setPaper(null)} />}
      {confirmWipe && <ConfirmWipe lang={lang} onYes={restart} onNo={() => { setConfirmWipe(false); repeat(); }} />}
      {voiceOpen && <VoiceSheet lang={lang} onClose={() => setVoiceOpen(false)} />}
      <TurnTimings />
    </main>
  );
}
