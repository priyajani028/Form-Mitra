'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Health, Lang, Mood, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { skillOf } from '@/lib/engine';
import { clearSpeechCache, loadHealth, speakAll, stopSpeaking } from '@/lib/voice';
import { TOKEN_RETURN_MS } from '@/lib/thresholds';
import { countdownUp, crossedMark, printTimerLine, REMIND_AT, restoreCountdown } from '@/lib/countdown';
import { COUNTDOWN_KEY, loadCountdown, markResume, SESSION_KEY, wipeStored } from '@/lib/tabStorage';
import { editOpen, paperLabel, papersForRecord, sendSession, spacedToken, spokenToken, type SendFailure } from '@/lib/submit';
import { inline } from '@/lib/papers';
import ServiceNotes from '@/components/ServiceNotes';
import Mitra from '@/components/Mitra';
import PrintCountdown from '@/components/PrintCountdown';
import { usePrintCountdown } from '@/components/usePrintCountdown';
import { BackIcon, CheckIcon, PrintIcon, RestartIcon, SpeakerIcon, XIcon } from '@/components/Icons';

const TOTAL_SECS = Math.round(TOKEN_RETURN_MS / 1000);
/** Mitra says goodbye for the last seconds. */
const BYE_AT = 10;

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

/**
 * The end of the form: it is sent to the counter (POST /api/submit) and the token number is shown big and said aloud, digit
 * by digit, in the session's language. If sending fails (no internet, the database down, too many sends), Mitra says so
 * honestly, offers to try again, and offers the print sheet instead (/print). When no clear answer came back (a timeout),
 * it says the form may not have been saved and that trying again is safe. "Go back to edit", offered for the first minute,
 * returns to the review with the same answers; sent again, the form keeps its token. The session is wiped when the countdown ends or on "Start now".
 */
export default function TokenPage() {
  const router = useRouter();
  const [s, setS] = useState<Session | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'saving' });
  const [line, setLine] = useState<Line | null>(null);
  const [talking, setTalking] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [health, setHealth] = useState<Health | null>(null);
  const run = useRef(0);
  const attempt = useRef(0);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return void router.replace('/start');
      // A reload after the time ran out: the previous applicant's papers and token must not come back, not even for a moment.
      const saved = loadCountdown();
      if (saved && countdownUp(restoreCountdown(saved, Date.now(), TOKEN_RETURN_MS), Date.now())) {
        wipeStored();
        clearSpeechCache();
        return void router.replace('/start');
      }
      const sess = JSON.parse(raw) as Session;
      if (!skillOf(sess) || sess.step !== 'PRINT') return void router.replace('/start');
      setS(sess);
    } catch {
      router.replace('/start');
    }
  }, [router]);

  const say = useCallback((it: Line, lang: Lang) => {
    const my = ++run.current;
    setLine(it);
    setTalking(true);
    // Mitra's own voice even when the vendor is slow: nothing else waits here.
    void speakAll([{ key: it.key, text: it.spoken, fixed: false }], lang, { patient: true }).finally(() => {
      if (my === run.current) setTalking(false);
    });
  }, []);

  /** Sends the form (or finds it already sent with these answers), then says the token or what went wrong. */
  const send = useCallback(
    async (sess: Session) => {
      const my = ++attempt.current;
      const alive = () => my === attempt.current;
      stopSpeaking();
      setPhase({ kind: 'saving' });
      setLine(fixed(sess.lang, 'token.saving'));
      // Which voice to use loads while the form is sent; only the speaking waits for it (after a reload too), never the token.
      const voices = loadHealth();
      // The same submission id for a retry, a reload or a send after editing (lib/submission.ts sendSession).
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
    const sends = attempt;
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

  // Start now, or the time is up: the session goes, and the next person starts at the welcome screen.
  const wipe = useCallback(() => {
    attempt.current++;
    stopSpeaking();
    wipeStored();
    // Spoken read-backs (names, numbers) held in memory go with the session.
    clearSpeechCache();
    router.replace('/start');
  }, [router]);

  // Back to the review with the same answers (the welcome screen honours this flag once). The token is kept. Only offered
  // in the first minute (canEdit below).
  const edit = () => {
    attempt.current++;
    stopSpeaking();
    markResume();
    router.replace('/start');
  };

  // The print sheet instead: it has its own full countdown.
  const toPrint = () => {
    attempt.current++;
    stopSpeaking();
    try {
      sessionStorage.removeItem(COUNTDOWN_KEY);
    } catch {
      /* storage blocked: the print page starts its own countdown */
    }
    router.replace('/print');
  };

  const { secs, paused } = usePrintCountdown(s !== null, wipe, TOKEN_RETURN_MS);
  const prev = useRef(secs);
  const lang = s?.lang;
  useEffect(() => {
    const before = prev.current;
    prev.current = secs;
    if (!lang) return;
    const mark = crossedMark(before, secs);
    if (mark === null) return;
    const it = printTimerLine(lang, secs);
    setAnnounce(it.text);
    if (mark === REMIND_AT) say({ key: it.key, spoken: it.text, shown: it.text }, lang);
  }, [secs, lang, say]);

  if (!s || !lang) return null;
  const sk = skillOf(s);
  if (!sk) return null;

  const ending = !paused && secs <= BYE_AT;
  // "Go back to edit" only in the first minute (the countdown survives a reload, so this does too).
  const canEdit = editOpen(secs, TOTAL_SECS);
  const now: Line = ending ? fixed(lang, 'print.bye') : line ?? fixed(lang, 'token.saving');
  const mood: Mood = ending ? 'hello' : phase.kind === 'saving' ? 'thinking' : phase.kind === 'failed' ? 'confused' : talking ? 'speaking' : 'thumbs';
  const papers = papersForRecord(s);
  const sayAgain = () => (phase.kind === 'saved' ? say(tokenLine(lang, phase.token, phase.updated), lang) : say(now, lang));

  return (
    <main className="app tokenpage" lang={lang}>
      <section className="tk-side">
        <div className="pp-stage">
          <Mitra mood={mood} />
          <div className={`bubble${talking ? ' talking' : ''}`} aria-live="polite">
            <button type="button" className="spk" onClick={sayAgain} aria-label={t(lang, 'token.again')}><SpeakerIcon size={18} /></button>
            <span>{now.shown}</span>
          </div>
        </div>
        <ServiceNotes lang={lang} uses={['tts']} health={health} />
        <PrintCountdown lang={lang} secs={secs} totalSecs={TOTAL_SECS} paused={paused} announce={announce} onStartNow={wipe} />
      </section>

      <section className="tk-main">
        {phase.kind === 'saving' && (
          <div className="card tk-card tk-wait" role="status">
            <span className="tk-spin" aria-hidden="true" />
            <span>{t(lang, 'token.saving')}</span>
          </div>
        )}
        {phase.kind === 'saved' && (
          <div className="card tk-card">
            <div className="tk-label">{t(lang, 'token.title')}</div>
            <div className="tk-digits" role="img" aria-label={`${t(lang, 'token.title')}: ${spacedToken(phase.token)}`}>
              {phase.token.split('').map((d, i) => (
                <span key={i} className="tk-digit" style={{ ['--i' as string]: i }}>{d}</span>
              ))}
            </div>
            <p className="tk-note">{t(lang, 'token.note')}</p>
            <div className="tk-actions">
              <button type="button" className="pill" onClick={sayAgain}><SpeakerIcon size={22} /> {t(lang, 'token.again')}</button>
              {canEdit && <button type="button" className="btn tk-edit" onClick={edit}><BackIcon size={20} /> {t(lang, 'print.edit')}</button>}
            </div>
          </div>
        )}
        {phase.kind === 'failed' && (
          <div className="card tk-card tk-fail" role="alert">
            <p>{t(lang, failKey(phase.reason))}</p>
            <div className="tk-actions">
              {phase.reason !== 'invalid' && (
                <button type="button" className="pill" onClick={() => void send(s)}><RestartIcon size={22} /> {t(lang, 'token.retry')}</button>
              )}
              <button type="button" className={phase.reason === 'invalid' ? 'pill' : 'btn tk-print'} onClick={toPrint}><PrintIcon size={22} /> {t(lang, 'token.print')}</button>
              {canEdit && <button type="button" className="btn tk-edit" onClick={edit}><BackIcon size={20} /> {t(lang, 'print.edit')}</button>}
            </div>
          </div>
        )}

        <div className="card tk-papers">
          <h3>{t(lang, 'print.checklist')}</h3>
          <ul>
            {papers.map((p) => {
              const missing = p.status === 'missing';
              // A paper covered by another: the one to bring, "instead of {paper}" under it, as on the papers step's tiles.
              const alt = p.status === 'alt' && p.alt ? p.alt : null;
              const note = alt ? t(lang, 'ui.doc_instead', { doc: inline(lang, paperLabel(lang, p.id)) }) : missing ? t(lang, p.optional ? 'print.optional' : 'print.missing') : '';
              return (
                <li key={p.id} className={missing && !p.optional ? 'miss' : p.status === 'have' || alt ? 'have' : ''}>
                  <span className="tk-pic" aria-hidden="true">{p.status === 'have' || p.status === 'alt' ? <CheckIcon size={16} /> : missing ? <XIcon size={14} /> : null}</span>
                  <span>
                    {paperLabel(lang, alt ?? p.id)}
                    {note && <small>{note}</small>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </main>
  );
}
