'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Interp, Lang, Mood, Out, Say, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { ASK_BELOW, clientAbortMs, isLlmIntent, silenceMsFor } from '@/lib/thresholds';
import { turnLog } from '@/lib/turnlog';
import { localInterpret } from '@/lib/intents';
import { checklist, currentField, describeValue, expectsInput, expectsYesNo, missingFields, nameFix, newSession, pickNamePart, progress, rowDisplay, skillOf, step, toggleDoc } from '@/lib/engine';
import { browserVoiceAvailable, clearSpeechCache, getHealth, listen, loadHealth, speakAll, stopListening, stopSpeaking, type ListenResult } from '@/lib/voice';
import { MASK, hasPersonalData, keypadOnly, maskPrivateNumbers } from '@/lib/privacy';
import Mitra from '@/components/Mitra';
import { useIdleWipe } from '@/components/useIdleWipe';
import ConfirmWipe from '@/components/ConfirmWipe';
import Catalogue from '@/components/Catalogue';
import NameParts from '@/components/NameParts';
import Waveform from '@/components/Waveform';
import TurnTimings from '@/components/TurnTimings';
import VoiceSheet, { VoiceButton } from '@/components/VoiceSheet';
import { Card, Chip, PillButton, RoundButton } from '@/components/ui';
import { DocCards, FieldBox, FieldVisual, Keypad, LangChips, NameEdit } from '@/components/Widgets';
import { HandoffBar, Handoffs, type HandoffAct } from '@/components/Handoffs';
import {
  BackIcon, CalendarIcon, CheckIcon, DocIcon, GridIcon, HashIcon, MicIcon, PersonIcon,
  PrintIcon, QrIcon, RestartIcon, SpeakerIcon, XIcon,
} from '@/components/Icons';

type Phase = 'idle' | 'listening' | 'processing' | 'speaking';
const KEY = 'formmitra.session';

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
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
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

  useEffect(() => {
    // This screen never resumes a session, so whatever a reload or Back from /print left in storage is wiped now.
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* storage may be blocked */
    }
    // This page never resumes a session, so audio kept from an earlier applicant (who may have left via the print page) goes.
    clearSpeechCache();
    void loadHealth().then((h) => {
      if (!h.stt && !browserVoiceAvailable(sRef.current.lang) && typeof window !== 'undefined') {
        const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
        if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setNotice(t(sRef.current.lang, 'ui.no_voice'));
      }
    });
    return () => {
      stopSpeaking();
      stopListening();
    };
  }, []);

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
    const r = await listen(cur.lang, { silenceMs: silenceMsFor(cur, currentField(cur)), onPartial: (p) => setHeard(maskPrivateNumbers(p, { allowLong }).text), field: asked });
    if (my !== runId.current) return;
    if (r.error === 'unsupported' || r.error === 'denied') {
      setPhase('idle');
      setMood('idle');
      setNotice(t(cur.lang, 'ui.no_voice'));
      return;
    }
    if (!r.text) {
      silent.current += 1;
      setPhase('idle');
      setMood('confused');
      if (silent.current < 3) {
        const k = silent.current >= 2 ? 'noheard2' : 'noheard';
        const line: Say[] = [{ key: k, text: t(cur.lang, k), fixed: true }, ...(k === 'noheard2' ? [{ key: 'helper.offer', text: t(cur.lang, 'helper.offer'), fixed: true }] : [])];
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
    async (out: Out) => {
      commit(out.session);
      setSay(out.say);
      setMood(out.mood);
      setPhase('speaking');
      setTimeout(() => {
        if (phRef.current !== 'listening') setHeard('');
      }, 1800);
      const my = ++runId.current;
      const done = await speakAll(out.say, out.session.lang, { slow: out.slow });
      if (my !== runId.current) return;
      setPhase('idle');
      setMood('idle');
      if (out.navigate === 'print') {
        router.push('/print');
        return;
      }
      // A private number is typed, never listened for: the keypad opens instead of the microphone.
      if (done && out.session.step === 'FIELDS' && out.session.awaiting === 'value' && keypadOnly(currentField(out.session))) setPanel(true);
      else if (done && expectsInput(out.session)) void doListen();
    },
    [commit, doListen, router],
  );

  const handleText = useCallback(
    async (text: string, opts: { keypad?: boolean; heard?: ListenResult } = {}) => {
      stopSpeaking();
      stopListening();
      const my = ++runId.current;
      setPanel(false);
      const cur = sRef.current;
      const turn = turnLog.begin(opts.heard?.timing);
      // Aadhaar- or mobile-shaped numbers are hidden before they are shown, sent or kept. Only the keypad on a keypad-only field skips this.
      const privateEntry = !!opts.keypad && keypadOnly(currentField(cur));
      const allowLong = cur.step === 'FIELDS' && cur.awaiting === 'value' && !!currentField(cur)?.allowLongNumbers;
      const hidden = privateEntry ? { text, masked: false } : maskPrivateNumbers(text, { allowLong });
      text = hidden.text;
      const masked = hidden.masked;
      setPhase('processing');
      setMood('thinking');
      setHeard(privateEntry ? MASK : text);
      let i: Interp = localInterpret(text, {
        step: cur.step,
        expectYesNo: expectsYesNo(cur),
        inField: cur.step === 'FIELDS' && cur.awaiting === 'value',
        skill: skillOf(cur),
      });
      if (masked) i = { ...i, masked: true };
      // How sure the recogniser was (unknown for typed text and server speech). The engine decides what it means.
      if (opts.heard?.confidence !== undefined) i.confidence = opts.heard.confidence;
      // Optional AI upgrade for sentences the offline rules cannot place. It only labels; the engine decides.
      const words = text.trim().split(/\s+/).length;
      const unsure = i.intent === 'unknown' || (i.intent === 'value' && words >= 5) || (cur.step === 'WELCOME' && i.intent === 'service' && !i.value) || (cur.step === 'DOCS' && i.intent !== 'doc' && words >= 3);
      if (unsure && !masked && !privateEntry && getHealth().llm) {
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), clientAbortMs(getHealth().llmTimeoutMs));
          const r = await fetch('/api/interpret', {
            method: 'POST',
            signal: ctl.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, ctx: { lang: cur.lang, step: cur.step, awaiting: cur.awaiting, skillId: cur.skillId, fieldId: currentField(cur)?.id ?? null } }),
          });
          clearTimeout(timer);
          if (r.ok) {
            const j = (await r.json()) as { intent?: string; value?: string; fields?: Record<string, string>; docs?: Record<string, boolean>; service?: string; faq?: string; confidence?: number };
            if (isLlmIntent(j.intent) && (j.confidence ?? 0) >= ASK_BELOW) {
              i = {
                ...i,
                intent: j.intent,
                value: j.intent === 'service' ? j.service || i.value : j.value || i.value,
                fields: j.fields && Object.keys(j.fields).length ? j.fields : undefined,
                docs: j.docs && Object.keys(j.docs).length ? j.docs : undefined,
                faq: j.faq ? (j.faq as Interp['faq']) : undefined,
              };
            }
          }
        } catch {
          /* fall through to the offline result */
        }
      }
      turnLog.markInterpret(turn, unsure && getHealth().llm ? 'llm' : 'local');
      // Anything since (a wipe, a tap, a new turn) wins: a late model answer must not bring back an old session.
      if (my !== runId.current) return;
      await apply(step(cur, i));
    },
    [apply],
  );

  const start = useCallback(async () => {
    setStarted(true);
    const cur = sRef.current;
    await apply({ session: cur, say: [{ key: 'greet', text: t(cur.lang, 'greet'), fixed: true }], mood: 'speaking' });
  }, [apply]);

  const pickLang = (l: Lang) => {
    if (!started) {
      commit({ ...sRef.current, lang: l });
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
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    commit(newSession(sRef.current.lang));
    setSay([]);
    setStarted(false);
    setMood('idle');
    setPhase('idle');
    setHeard('');
    setTyped('');
    setPanel(false);
    setConfirmWipe(false);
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
  const p = progress(s);
  const yn = expectsYesNo(s) && !s.blocked;
  const lang = s.lang;
  const bubble = say.length ? say.map((x) => x.text).join(' ') : t(lang, 'greet');
  const micLabel =
    phase === 'listening' ? t(lang, 'mic.listening')
    : phase === 'processing' ? t(lang, 'mic.thinking')
    : phase === 'speaking' ? t(lang, 'ui.speaking')
    : !started ? t(lang, 'mic.press')
    : yn ? t(lang, 'mic.yesno')
    : t(lang, 'mic.press');
  const fieldView = f && s.pending ? describeValue(s, f, { value: s.pending, latin: s.pendingLatin, local: s.pendingLocal }) : null;
  const partsView = nameFix(s);
  const isReview = s.step === 'REVIEW';
  const inFields = s.step === 'FIELDS' && !!f;
  const boxes = f?.type === 'regno' ? 11 : f?.type === 'date' ? 8 : f?.type === 'amount' ? 7 : 10;
  const rowIcon = (type: string) => (type === 'regno' || type === 'amount' ? <HashIcon size={20} /> : type === 'date' ? <CalendarIcon size={20} /> : type === 'text' ? <DocIcon size={20} /> : <PersonIcon size={20} />);
  const micIcon = phase === 'listening' ? <Waveform mode="listening" /> : phase === 'speaking' ? <Waveform mode="speaking" /> : <MicIcon size={34} />;

  return (
    <main className="app">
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
      {started && <div className="progress" aria-label={t(lang, 'ui.progress', { n: p.n, total: p.total })}><i style={{ width: `${(p.n / p.total) * 100}%` }} /></div>}
      {notice && <div className="notice">{notice}</div>}

      {!started ? (
        <div className="main">
          <div className="welcome">
            <div className="halo">
              <span className="hello">{t(lang, 'hello')}</span>
              <span className="heart" style={{ top: 30, right: 18 }}>♥</span>
              <span className="heart" style={{ top: 70, left: 8, fontSize: 14 }}>♥</span>
              <Mitra mood="happy" />
            </div>
            <div className="sub">{t(lang, 'ui.welcome_sub')}</div>
            <Catalogue lang={lang} onChoose={chooseService} />
            <div className="askhint">{t(lang, 'ui.ask_anything')}</div>
          </div>
        </div>
      ) : (
        <div className="main">
          <div className="stage">
            <Mitra mood={mood} />
            <div className="bubble" aria-live="polite">
              <button className="spk" onClick={repeat} aria-label="Repeat"><SpeakerIcon size={18} /></button>
              <span>{isReview ? say[say.length - 1]?.text ?? t(lang, 'review.intro') : bubble}</span>
            </div>
          </div>

          {heard && !isReview && (
            <div className="heardchip"><MicIcon size={14} /> {heard}</div>
          )}

          <Handoffs s={s} say={say} onAct={handoff} onBack={goBack} onRestart={askRestart} onType={() => setPanel(true)} onPickLang={pickLang} onSession={commit} />

          {s.step === 'WELCOME' && <Catalogue lang={lang} choices={s.choices} onChoose={chooseService} />}

          {sk && s.step === 'DOCS' && <DocCards skill={sk} s={s} onToggle={onToggleDoc} />}

          {inFields && f && (
            <Card className="fieldcard">
              {f.type === 'date' ? (
                s.awaiting === 'value' && (
                  <div style={{ marginBottom: 10 }}>
                    <input
                      className="dateinput"
                      type="date"
                      aria-label={t(lang, 'ui.pick_date')}
                      max={new Date().toISOString().slice(0, 10)}
                      onChange={(e) => e.target.value && void handleText(e.target.value)}
                    />
                  </div>
                )
              ) : null}
              <FieldVisual lang={lang} field={f} documents={sk?.documents ?? []} />
              <FieldBox lang={lang} field={f} view={s.awaiting === 'confirm' ? fieldView : null} boxes={boxes} />
              {partsView && <NameParts lang={lang} words={partsView.words} chosen={partsView.chosen} onPick={onPickPart} />}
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
              <div className="rows">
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
                    <button key={fl.id} className="rrow" onClick={() => void apply(step(s, { intent: 'change', text: '', field: fl.id }))}>
                      <span className="ic">{rowIcon(fl.type)}</span>
                      <span className="tx">{t(lang, fl.labelKey)}<b>{main || '—'}</b>{sub && <small>{sub}</small>}</span>
                      <span className={`stat ${a?.confirmed ? 'ok' : ''}`}>{a?.confirmed && <CheckIcon size={14} />}</span>
                    </button>
                  );
                })}
              </div>
              <div className="bring">
                <span>{t(lang, 'print.checklist')}</span>
                {checklist(s).map((c) => (
                  <Chip key={c.id}><CheckIcon size={12} /> {t(lang, c.labelKey)}</Chip>
                ))}
              </div>
            </Card>
          )}

          {!isReview && sk && s.step === 'FIELDS' && s.answers && Object.values(s.answers).some((a) => a.confirmed) && (
            <div className="bring" style={{ marginTop: 2 }}>
              {sk.fields.filter((fl) => s.answers[fl.id]?.confirmed).map((fl) => (
                <Chip key={fl.id}><CheckIcon size={12} /> {rowDisplay(s, fl).replace(' · ', ' ')}</Chip>
              ))}
            </div>
          )}
        </div>
      )}

      {panel && started && !isReview && (
        (f?.type === 'regno' || keypadOnly(f)) && s.awaiting === 'value' ? (
          <Keypad lang={lang} field={f} onDone={(d) => void handleText(d, { keypad: true })} />
        ) : (
          <form className="sheetpanel" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { const v = typed; setTyped(''); void handleText(v); } }}>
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
              <PillButton disabled={missingFields(s).length > 0} onClick={() => void handleText('print')}>
                <PrintIcon size={22} /> {t(lang, 'print.button')}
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
                    <RoundButton tone="no" label={t(lang, 'no')} showLabel onClick={() => void handleText(t(lang, 'no'))}><XIcon size={24} /></RoundButton>
                  </>
                ) : started ? (
                  <>
                    <RoundButton label={t(lang, 'ui.keypad')} onClick={() => setPanel((v) => !v)}><GridIcon size={24} /></RoundButton>
                  </>
                ) : null}
              </div>
              <div className="micwrap">
                <div className={`micring ${phase}`}>
                  <button className="mic" onClick={onMic} aria-label={micLabel}>{micIcon}</button>
                </div>
                <div className="mic-label">{micLabel}</div>
              </div>
              <div className="slot r">
                {started && yn ? (
                  <>
                    <RoundButton tone="yes" label={t(lang, 'yes')} showLabel onClick={() => void handleText(t(lang, 'yes'))}><CheckIcon size={26} /></RoundButton>
                  </>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>
      {confirmWipe && <ConfirmWipe lang={lang} onYes={restart} onNo={() => { setConfirmWipe(false); repeat(); }} />}
      {voiceOpen && <VoiceSheet lang={lang} onClose={() => setVoiceOpen(false)} />}
      <TurnTimings />
    </main>
  );
}
