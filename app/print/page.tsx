'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import type { Health, Lang, Mood, Say } from '@/lib/types';
import { t } from '@/lib/i18n';
import { qrPayload, skillOf } from '@/lib/engine';
import { loadHealth, speakAll, stopSpeaking } from '@/lib/voice';
import ServiceNotes from '@/components/ServiceNotes';
import { PRINT_RETURN_MS } from '@/lib/thresholds';
import { printDoneLine } from '@/lib/countdown';
import { markResume } from '@/lib/tabStorage';
import PrintSheet from '@/components/PrintSheet';
import PrintCountdown from '@/components/PrintCountdown';
import { BackIcon, PrintIcon } from '@/components/Icons';
import MitraBubble from '../_shared/MitraBubble';
import { useEndScreen, useEndSession } from '../_shared/useEndScreen';
import './print.css';

/**
 * The last screen: the filled SAMPLE sheet, with Mitra (thumbs up, then goodbye) and a two-minute countdown back
 * to the welcome screen. The session is read, never changed, here. It is wiped by "Start now" or when the time is up;
 * "Go back to edit" keeps it for the review. The countdown pauses while the print dialog is open and starts again from
 * the full two minutes when it closes (lib/countdown.ts says why). Only the sheet prints. The countdown, the session and
 * Mitra's bubble are shared with the token page (app/_shared).
 */

export default function PrintPage() {
  const router = useRouter();
  const [qr, setQr] = useState('');
  const s = useEndSession(PRINT_RETURN_MS, {
    onRestore: (sess) => void QRCode.toDataURL(qrPayload(sess), { margin: 1, width: 180 }).then(setQr),
  });
  const [said, setSaid] = useState<Say | null>(null);
  const [talking, setTalking] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const speechRun = useRef(0);

  const say = useCallback((it: Say, lang: Lang) => {
    const my = ++speechRun.current;
    setSaid(it);
    setTalking(true);
    // Mitra's own voice even when the vendor is slow: nothing else waits here, so the browser voice never stands in.
    void speakAll([it], lang, { patient: true }).finally(() => {
      if (my === speechRun.current) setTalking(false);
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

  const { secs, paused, totalSecs, announce, ending, wipe } = useEndScreen(PRINT_RETURN_MS, {
    active: s !== null,
    lang,
    remind: say,
    // Started again after printing: back to the opening line.
    onRestart: (l) => setSaid((x) => (x?.key === 'print.timer_say' ? printDoneLine(l) : x)),
  });

  // Back to the review with the same answers: the welcome screen honours this flag once (lib/tabStorage.ts).
  const edit = () => {
    stopSpeaking();
    markResume();
    router.replace('/start');
  };

  if (!s || !lang) return null;
  const sk = skillOf(s);
  if (!sk) return null;

  const bubble: Say = ending ? { key: 'print.bye', text: t(lang, 'print.bye'), fixed: true } : said ?? printDoneLine(lang);
  const mood: Mood = ending ? 'hello' : talking && bubble.key === 'print.timer_say' ? 'asking' : 'thumbs';

  return (
    <main className="app sheetpage" lang={lang}>
      <section className="pp-side noprint">
        <MitraBubble mood={mood} talking={talking} text={bubble.text} againLabel={t(lang, 'print.repeat')} onAgain={() => say(bubble, lang)} />
        <ServiceNotes lang={lang} uses={['tts']} health={health} />
        <PrintCountdown lang={lang} secs={secs} totalSecs={totalSecs} paused={paused} announce={announce} onStartNow={wipe} />
        <div className="pp-actions">
          <button type="button" className="pill" onClick={() => window.print()}><PrintIcon size={22} /> {t(lang, 'print.button')}</button>
          <button type="button" className="btn pp-edit" onClick={edit}><BackIcon size={20} /> {t(lang, 'print.edit')}</button>
        </div>
      </section>
      <PrintSheet s={s} sk={sk} qr={qr} />
    </main>
  );
}
