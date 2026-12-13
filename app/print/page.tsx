'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import type { Health, Lang, Mood, Say, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { qrPayload, skillOf } from '@/lib/engine';
import { clearSpeechCache, loadHealth, speakAll, stopSpeaking } from '@/lib/voice';
import ServiceNotes from '@/components/ServiceNotes';
import { PRINT_RETURN_MS } from '@/lib/thresholds';
import { countdownUp, crossedMark, printDoneLine, printTimerLine, REMIND_AT, restoreCountdown } from '@/lib/countdown';
import { loadCountdown, markResume, SESSION_KEY, wipeStored } from '@/lib/tabStorage';
import Mitra from '@/components/Mitra';
import PrintSheet from '@/components/PrintSheet';
import PrintCountdown from '@/components/PrintCountdown';
import { usePrintCountdown } from '@/components/usePrintCountdown';
import { BackIcon, PrintIcon, SpeakerIcon } from '@/components/Icons';

const TOTAL_SECS = Math.round(PRINT_RETURN_MS / 1000);
/** Mitra says goodbye for the last seconds. */
const BYE_AT = 10;


/**
 * The last screen: the filled SAMPLE sheet, with Mitra (thumbs up, then goodbye) and a two-minute countdown back
 * to the welcome screen. The session is read, never changed, here. It is wiped by "Start now" or when the time is up;
 * "Go back to edit" keeps it for the review. The countdown pauses while the print dialog is open and starts again from
 * the full two minutes when it closes (lib/countdown.ts says why). Only the sheet prints.
 */
export default function PrintPage() {
  const router = useRouter();
  const [s, setS] = useState<Session | null>(null);
  const [qr, setQr] = useState('');
  const [said, setSaid] = useState<Say | null>(null);
  const [talking, setTalking] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [health, setHealth] = useState<Health | null>(null);
  const run = useRef(0);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return void router.replace('/start');
      // A reload after the time ran out: the previous applicant's sheet must not come back, not even for a moment.
      const saved = loadCountdown();
      if (saved && countdownUp(restoreCountdown(saved, Date.now(), PRINT_RETURN_MS), Date.now())) {
        wipeStored();
        clearSpeechCache();
        return void router.replace('/start');
      }
      const sess = JSON.parse(raw) as Session;
      if (!skillOf(sess)) return void router.replace('/start');
      setS(sess);
      void QRCode.toDataURL(qrPayload(sess), { margin: 1, width: 180 }).then(setQr);
    } catch {
      router.replace('/start');
    }
  }, [router]);

  const say = useCallback((it: Say, lang: Lang) => {
    const my = ++run.current;
    setSaid(it);
    setTalking(true);
    // Mitra's own voice even when the vendor is slow: nothing else waits here, so the browser voice never stands in.
    void speakAll([it], lang, { patient: true }).finally(() => {
      if (my === run.current) setTalking(false);
    });
  }, []);

  const lang = s?.lang;
  // Said once when the sheet opens, in the session's language and the chosen voice. After a reload of this page the voice
  // settings are not known yet, so it waits for them (they are already loaded when the person comes from the review).
  useEffect(() => {
    if (!lang) return;
    let live = true;
    void loadHealth().then((h) => {
      setHealth(h);
      if (live) say(printDoneLine(lang), lang);
    });
    return () => {
      live = false;
      stopSpeaking();
    };
  }, [lang, say]);

  // Start now, or the time is up: the session goes, and the next person starts at the welcome screen.
  const wipe = useCallback(() => {
    stopSpeaking();
    wipeStored();
    // Spoken read-backs (names, numbers) held in memory go with the session.
    clearSpeechCache();
    router.replace('/start');
  }, [router]);

  // Back to the review with the same answers: the welcome screen honours this flag once (lib/tabStorage.ts).
  const edit = () => {
    stopSpeaking();
    markResume();
    router.replace('/start');
  };

  const { secs, paused } = usePrintCountdown(s !== null, wipe);
  const prev = useRef(secs);
  useEffect(() => {
    const before = prev.current;
    prev.current = secs;
    if (!lang) return;
    if (secs > before) {
      // Started again after printing: back to the opening line.
      setSaid((x) => (x?.key === 'print.timer_say' ? printDoneLine(lang) : x));
      setAnnounce('');
      return;
    }
    const mark = crossedMark(before, secs);
    if (mark === null) return;
    const it = printTimerLine(lang, secs);
    setAnnounce(it.text);
    if (mark === REMIND_AT) say(it, lang);
  }, [secs, lang, say]);

  if (!s || !lang) return null;
  const sk = skillOf(s);
  if (!sk) return null;

  const ending = !paused && secs <= BYE_AT;
  const now: Say = ending ? { key: 'print.bye', text: t(lang, 'print.bye'), fixed: true } : said ?? printDoneLine(lang);
  const mood: Mood = ending ? 'hello' : talking && now.key === 'print.timer_say' ? 'asking' : 'thumbs';

  return (
    <main className="app sheetpage" lang={lang}>
      <section className="pp-side noprint">
        <div className="pp-stage">
          <Mitra mood={mood} />
          <div className={`bubble${talking ? ' talking' : ''}`}>
            <button type="button" className="spk" onClick={() => say(now, lang)} aria-label={t(lang, 'print.repeat')}><SpeakerIcon size={18} /></button>
            <span>{now.text}</span>
          </div>
        </div>
        <ServiceNotes lang={lang} uses={['tts']} health={health} />
        <PrintCountdown lang={lang} secs={secs} totalSecs={TOTAL_SECS} paused={paused} announce={announce} onStartNow={wipe} />
        <div className="pp-actions">
          <button type="button" className="pill" onClick={() => window.print()}><PrintIcon size={22} /> {t(lang, 'print.button')}</button>
          <button type="button" className="btn pp-edit" onClick={edit}><BackIcon size={20} /> {t(lang, 'print.edit')}</button>
        </div>
      </section>
      <PrintSheet s={s} sk={sk} qr={qr} />
    </main>
  );
}
