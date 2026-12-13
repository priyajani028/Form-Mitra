'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Health, Lang, Mood, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { skillOf } from '@/lib/engine';
import { loadHealth, speakAll, stopSpeaking } from '@/lib/voice';
import { TOKEN_RETURN_MS } from '@/lib/thresholds';
import { COUNTDOWN_KEY, markResume } from '@/lib/tabStorage';
import {
  editOpen, paperLabel, papersForRecord, sendSession, spacedToken, spokenToken, type PaperRecord, type SendFailure,
} from '@/lib/submit';
import { inline } from '@/lib/papers';
import ServiceNotes from '@/components/ServiceNotes';
import PrintCountdown from '@/components/PrintCountdown';
import { BackIcon, CheckIcon, PrintIcon, RestartIcon, SpeakerIcon, XIcon } from '@/components/Icons';
import MitraBubble from '../_shared/MitraBubble';
import { useEndScreen, useEndSession } from '../_shared/useEndScreen';
import './token.css';

/**
 * The end of the form: it is sent to the counter (POST /api/submit) and the token number is shown big and said aloud,
 * digit by digit, in the session's language. If sending fails (no internet, the database down, too many sends), Mitra
 * says so honestly, offers to try again, and offers the print sheet instead (/print). When no clear answer came back (a
 * timeout), it says the form may not have been saved and that trying again is safe. "Go back to edit", offered for the
 * first minute, returns to the review with the same answers; sent again, the form keeps its token. The session is wiped
 * when the countdown ends or on "Start now". The countdown, the session and Mitra's bubble are shared with the print
 * page (app/_shared).
 */

type Phase = { kind: 'saving' } | { kind: 'saved'; token: string; updated: boolean } | { kind: 'failed'; reason: SendFailure };
/** What Mitra says (`spoken`, digits as words) and what her bubble shows (`shown`, digits as digits). */
interface Line {
  key: string;
  spoken: string;
  shown: string;
}

const failKey = (r: SendFailure) => `token.fail_${r}`;
const fixed = (lang: Lang, key: string): Line => ({ key, spoken: t(lang, key), shown: t(lang, key) });
function tokenLine(lang: Lang, token: string, updated: boolean): Line {
  const key = updated ? 'token.say_updated' : 'token.say';
  return { key, spoken: t(lang, key, { token: spokenToken(lang, token) }), shown: t(lang, key, { token: spacedToken(token) }) };
}

function moodFor(ending: boolean, phase: Phase, talking: boolean): Mood {
  if (ending) return 'hello';
  if (phase.kind === 'saving') return 'thinking';
  if (phase.kind === 'failed') return 'confused';
  return talking ? 'speaking' : 'thumbs';
}

export default function TokenPage() {
  const router = useRouter();
  const s = useEndSession(TOKEN_RETURN_MS, { accepts: (sess) => sess.step === 'PRINT' });
  const [phase, setPhase] = useState<Phase>({ kind: 'saving' });
  const [line, setLine] = useState<Line | null>(null);
  const [talking, setTalking] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const speechRun = useRef(0);
  const sendAttempt = useRef(0);

  const say = useCallback((it: Line, lang: Lang) => {
    const my = ++speechRun.current;
    setLine(it);
    setTalking(true);
    // Mitra's own voice even when the vendor is slow: nothing else waits here.
    void speakAll([{ key: it.key, text: it.spoken, fixed: false }], lang, { patient: true }).finally(() => {
      if (my === speechRun.current) setTalking(false);
    });
  }, []);

  /** Sends the form (or finds it already sent with these answers), then says the token or what went wrong. */
  const send = useCallback(
    async (sess: Session) => {
      const my = ++sendAttempt.current;
      const alive = () => my === sendAttempt.current;
      stopSpeaking();
      setPhase({ kind: 'saving' });
      setLine(fixed(sess.lang, 'token.saving'));
      // Which voice to use loads while the form is sent; only the speaking waits for it (after a reload too), never the token.
      const voices = loadHealth();
      // The same submission id for a retry, a reload or a send after editing (sendSession in lib/submit/send.ts).
      const r = await sendSession(sess, { storage: sessionStorage, fetch: (u, init) => fetch(u, init), online: () => navigator.onLine, alive });
      if (!r || !alive()) return;
      setPhase(r.ok ? { kind: 'saved', token: r.token, updated: r.updated } : { kind: 'failed', reason: r.reason });
      const h = await voices;
      if (!alive()) return;
      setHealth(h);
      say(r.ok ? tokenLine(sess.lang, r.token, r.updated) : fixed(sess.lang, failKey(r.reason)), sess.lang);
    },
    [say],
  );

  useEffect(() => {
    if (!s) return;
    void send(s);
    // Leaving the page: a send still in flight must not speak or change anything here.
    const sends = sendAttempt;
    return () => {
      sends.current++;
      stopSpeaking();
    };
  }, [s, send]);

  // Offline when it failed, and the connection is back: try again by itself.
  useEffect(() => {
    if (!s || phase.kind !== 'failed' || phase.reason !== 'offline') return;
    const back = () => void send(s);
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [s, phase, send]);

  const lang = s?.lang;
  const { secs, paused, totalSecs, announce, ending, wipe } = useEndScreen(TOKEN_RETURN_MS, {
    active: s !== null,
    lang,
    remind: (it, l) => say({ key: it.key, spoken: it.text, shown: it.text }, l),
    onLeave: () => sendAttempt.current++,
  });

  // Back to the review with the same answers (the welcome screen honours this flag once). The token is kept. Only offered
  // in the first minute (canEdit below).
  const edit = () => {
    sendAttempt.current++;
    stopSpeaking();
    markResume();
    router.replace('/start');
  };

  // The print sheet instead: it has its own full countdown.
  const toPrint = () => {
    sendAttempt.current++;
    stopSpeaking();
    try {
      sessionStorage.removeItem(COUNTDOWN_KEY);
    } catch {
      /* storage blocked: the print page starts its own countdown */
    }
    router.replace('/print');
  };

  if (!s || !lang) return null;
  const sk = skillOf(s);
  if (!sk) return null;

  // "Go back to edit" only in the first minute (the countdown survives a reload, so this does too).
  const canEdit = editOpen(secs, totalSecs);
  const bubble: Line = ending ? fixed(lang, 'print.bye') : line ?? fixed(lang, 'token.saving');
  const sayAgain = () => (phase.kind === 'saved' ? say(tokenLine(lang, phase.token, phase.updated), lang) : say(bubble, lang));

  return (
    <main className="app tokenpage" lang={lang}>
      <section className="tk-side">
        <MitraBubble mood={moodFor(ending, phase, talking)} talking={talking} text={bubble.shown} againLabel={t(lang, 'token.again')} onAgain={sayAgain} live />
        <ServiceNotes lang={lang} uses={['tts']} health={health} />
        <PrintCountdown lang={lang} secs={secs} totalSecs={totalSecs} paused={paused} announce={announce} onStartNow={wipe} />
      </section>

      <section className="tk-main">
        {phase.kind === 'saving' && (
          <div className="card tk-card tk-wait" role="status">
            <span className="tk-spin" aria-hidden="true" />
            <span>{t(lang, 'token.saving')}</span>
          </div>
        )}
        {phase.kind === 'saved' && <TokenCard lang={lang} token={phase.token} canEdit={canEdit} sayAgain={sayAgain} edit={edit} />}
        {phase.kind === 'failed' && (
          <SendFailedCard lang={lang} reason={phase.reason} canEdit={canEdit} retry={() => void send(s)} toPrint={toPrint} edit={edit} />
        )}

        <PapersChecklist lang={lang} papers={papersForRecord(s)} />
      </section>
    </main>
  );
}

/** The token, big and digit by digit, with "Say it again" and (in the first minute) "Go back to edit". */
function TokenCard({ lang, token, canEdit, sayAgain, edit }: { lang: Lang; token: string; canEdit: boolean; sayAgain: () => void; edit: () => void }) {
  return (
    <div className="card tk-card">
      <div className="tk-label">{t(lang, 'token.title')}</div>
      <div className="tk-digits" role="img" aria-label={`${t(lang, 'token.title')}: ${spacedToken(token)}`}>
        {token.split('').map((d, i) => (
          <span key={i} className="tk-digit" style={{ ['--i' as string]: i }}>{d}</span>
        ))}
      </div>
      <p className="tk-note">{t(lang, 'token.note')}</p>
      <div className="tk-actions">
        <button type="button" className="pill" onClick={sayAgain}><SpeakerIcon size={22} /> {t(lang, 'token.again')}</button>
        {canEdit && <button type="button" className="btn tk-edit" onClick={edit}><BackIcon size={20} /> {t(lang, 'print.edit')}</button>}
      </div>
    </div>
  );
}

/**
 * Why the form was not sent, with "Try again" (not for a form the server refused as invalid: the same answers would be
 * refused again), the print sheet instead, and (in the first minute) "Go back to edit".
 */
function SendFailedCard({
  lang,
  reason,
  canEdit,
  retry,
  toPrint,
  edit,
}: {
  lang: Lang;
  reason: SendFailure;
  canEdit: boolean;
  retry: () => void;
  toPrint: () => void;
  edit: () => void;
}) {
  const refused = reason === 'invalid';
  return (
    <div className="card tk-card tk-fail" role="alert">
      <p>{t(lang, failKey(reason))}</p>
      <div className="tk-actions">
        {!refused && (
          <button type="button" className="pill" onClick={retry}><RestartIcon size={22} /> {t(lang, 'token.retry')}</button>
        )}
        <button type="button" className={refused ? 'pill' : 'btn tk-print'} onClick={toPrint}><PrintIcon size={22} /> {t(lang, 'token.print')}</button>
        {canEdit && <button type="button" className="btn tk-edit" onClick={edit}><BackIcon size={20} /> {t(lang, 'print.edit')}</button>}
      </div>
    </div>
  );
}

/** Under a paper: "instead of {paper}" when another is brought in its place, else whether a missing one is needed. */
function paperNote(lang: Lang, p: PaperRecord, alt: string | null): string {
  if (alt) return t(lang, 'ui.doc_instead', { doc: inline(lang, paperLabel(lang, p.id)) });
  if (p.status === 'missing') return t(lang, p.optional ? 'print.optional' : 'print.missing');
  return '';
}

function paperClass(p: PaperRecord, alt: string | null): string {
  if (p.status === 'missing' && !p.optional) return 'miss';
  if (p.status === 'have' || alt) return 'have';
  return '';
}

function paperIcon(p: PaperRecord) {
  if (p.status === 'have' || p.status === 'alt') return <CheckIcon size={16} />;
  if (p.status === 'missing') return <XIcon size={14} />;
  return null;
}

/** The papers to bring to the counter: ticked when the person has them, crossed when one is missing. */
function PapersChecklist({ lang, papers }: { lang: Lang; papers: PaperRecord[] }) {
  return (
    <div className="card tk-papers">
      <h3>{t(lang, 'print.checklist')}</h3>
      <ul>
        {papers.map((p) => {
          // A paper covered by another: the one to bring, "instead of {paper}" under it, as on the papers step's tiles.
          const alt = p.status === 'alt' && p.alt ? p.alt : null;
          const note = paperNote(lang, p, alt);
          return (
            <li key={p.id} className={paperClass(p, alt)}>
              <span className="tk-pic" aria-hidden="true">{paperIcon(p)}</span>
              <span>
                {paperLabel(lang, alt ?? p.id)}
                {note && <small>{note}</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
