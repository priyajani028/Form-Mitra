'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { dt } from './text';
import type { EntryDetail, EntrySummary } from '@/lib/counter';
import { paperCounts, TOKEN_RE } from '@/lib/submission';
import { BackIcon, CheckIcon, PrintIcon, SpeakerIcon } from '@/components/Icons';
import RecordSheet, { skillTitle } from './RecordSheet';
import Unreadable from './Unreadable';
import { saveDeskLang, savedDeskLang, timeText } from './deskLang';

/** How often the list asks for changes; slower after a failure. A full reload now and then drops rows that were deleted. */
const POLL_MS = 3_000;
const RETRY_MS = 6_000;
const FULL_EVERY_MS = 60_000;
const SOUND_KEY = 'formmitra.deskSound';

type Filter = 'new' | 'all' | 'done';
type Fail = '' | 'error' | 'not_found';

const newestFirst = (a: EntrySummary, b: EntrySummary) => b.createdAt.localeCompare(a.createdAt);

/** A short, quiet two-note chime, made in the browser (no file to load). */
function chime(ctx: AudioContext | null): void {
  if (!ctx) return;
  void ctx.resume().catch(() => {});
  const now = ctx.currentTime;
  [660, 880].forEach((hz, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const at = now + i * 0.16;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.4);
  });
}

/**
 * The signed-in counter: a token box, every form still kept (newest first, refreshed every few seconds), and one form's
 * details with Mark done and Print. The answers come from the server only when a form is opened; the list carries none.
 * Mark done names the version on screen: if the form was sent again since, the server refuses (409) and the new version
 * is shown with a notice instead.
 */
export default function Desk({ user, base }: { user: string; base: string }) {
  const [lang, setLang] = useState<Lang>('en');
  const [entries, setEntries] = useState<EntrySummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [filter, setFilter] = useState<Filter>('new');
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<EntryDetail | null>(null);
  /** The open form was sent again with changes after the clerk opened it (by the refresh, or a refused Mark done). */
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [fail, setFail] = useState<{ kind: Fail; token?: string }>({ kind: '' });
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const known = useRef<Map<string, EntrySummary>>(new Map());
  const cursor = useRef<string | undefined>(undefined);
  const openRef = useRef<EntryDetail | null>(null);
  openRef.current = open;
  const soundRef = useRef(false);
  soundRef.current = sound;

  useEffect(() => {
    setLang(savedDeskLang());
    try {
      setSound(window.localStorage.getItem(SOUND_KEY) === '1');
    } catch {
      /* no storage: sound stays off */
    }
  }, []);

  // The browser lets sound start only after a tap or key press on the page.
  useEffect(() => {
    if (!sound) return;
    const wake = () => {
      if (!audio.current) {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        audio.current = Ctx ? new Ctx() : null;
      }
      void audio.current?.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [sound]);

  const gone = useCallback(() => window.location.reload(), []);

  /** Applies a list from the server: a full one replaces the list, a partial one is merged by id. New forms are marked. */
  const apply = useCallback((rows: EntrySummary[], full: boolean, first: boolean) => {
    const before = known.current;
    const next = full ? new Map<string, EntrySummary>() : new Map(before);
    const arrived: string[] = [];
    for (const r of rows) {
      const old = before.get(r.id);
      if (old && old.updatedAt > r.updatedAt) {
        next.set(r.id, old);
        continue;
      }
      // New to this screen, or sent again after an edit (status back to new): worth a look.
      if (!first && r.status === 'new' && (!old || old.status !== 'new' || old.updatedAt !== r.updatedAt)) arrived.push(r.id);
      next.set(r.id, r);
    }
    known.current = next;
    setEntries(Array.from(next.values()).sort(newestFirst));
    if (arrived.length) {
      setFresh((f) => new Set([...Array.from(f), ...arrived]));
      if (soundRef.current) chime(audio.current);
    }
    // The open form was sent again after an edit: show the new answers, with a notice. Not marked seen: nobody has looked yet.
    const shown = openRef.current;
    const now = shown && next.get(shown.id);
    if (shown && now && now.updatedAt > shown.updatedAt && now.status === 'new') void refresh(shown.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The poll. One request at a time; a full list on the first run and every minute, otherwise only what changed.
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastFull = 0;
    let first = true;
    const run = async () => {
      const full = first || Date.now() - lastFull > FULL_EVERY_MS;
      // Every form still kept (at most a day), not only today's: one sent at 23:50 is still waiting after midnight.
      const q = new URLSearchParams();
      if (!full && cursor.current) q.set('since', cursor.current);
      let wait = POLL_MS;
      try {
        const r = await fetch(`${base}/api/entries?${q}`, { cache: 'no-store' });
        if (r.status === 401 || r.status === 404) return gone();
        if (!r.ok) throw new Error(String(r.status));
        const body = (await r.json()) as { entries: EntrySummary[]; now: string };
        if (stop) return;
        apply(body.entries, full, first);
        cursor.current = body.now;
        if (full) lastFull = Date.now();
        first = false;
        setLoaded(true);
        setOffline(false);
      } catch {
        if (stop) return;
        setOffline(true);
        wait = RETRY_MS;
      }
      if (!stop) timer = setTimeout(run, wait);
    };
    void run();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [apply, base, gone]);

  /** Fetches one form (by token or id), which also marks it seen; with `peek`, only fetches it. */
  const fetchOne = useCallback(
    async (by: { token: string } | { id: string; peek?: true }): Promise<EntryDetail | 'not_found' | 'error'> => {
      try {
        const r = await fetch(`${base}/api/open`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(by),
          cache: 'no-store',
        });
        if (r.status === 401) {
          gone();
          return 'error';
        }
        if (r.status === 404 || r.status === 400) return 'not_found';
        if (!r.ok) return 'error';
        return ((await r.json()) as { entry: EntryDetail }).entry;
      } catch {
        return 'error';
      }
    },
    [base, gone],
  );

  const show = useCallback(
    (e: EntryDetail, changedSinceOpened = false) => {
      setChanged(changedSinceOpened);
      setOpen(e);
      setFresh((f) => {
        if (!f.has(e.id)) return f;
        const n = new Set(f);
        n.delete(e.id);
        return n;
      });
      // Keep the list in step (a form the list does not hold yet is left for the next poll to add).
      if (!known.current.has(e.id)) return;
      known.current.set(e.id, {
        id: e.id, token: e.token, skillId: e.skillId, lang: e.lang, status: e.status, createdAt: e.createdAt, updatedAt: e.updatedAt,
        resubmitted: e.resubmitted, handledBy: e.handledBy, papers: paperCounts(e.papers), ...(e.unreadable ? { unreadable: true as const } : {}),
      });
      setEntries(Array.from(known.current.values()).sort(newestFirst));
    },
    [],
  );

  async function refresh(id: string) {
    const got = await fetchOne({ id, peek: true });
    if (typeof got !== 'string' && openRef.current?.id === id && got.updatedAt > openRef.current.updatedAt) show(got, true);
  }

  const openId = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setFail({ kind: '' });
    const got = await fetchOne({ id });
    setBusy(false);
    if (typeof got === 'string') return setFail({ kind: got });
    show(got);
    window.scrollTo({ top: 0 });
  };

  const openToken = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const tk = token.replace(/\D/g, '');
    if (busy) return;
    if (!TOKEN_RE.test(tk)) return setFail({ kind: 'not_found', token: tk || token.trim() });
    setBusy(true);
    setFail({ kind: '' });
    const got = await fetchOne({ token: tk });
    setBusy(false);
    if (typeof got === 'string') return setFail({ kind: got, token: tk });
    setToken('');
    show(got);
    window.scrollTo({ top: 0 });
  };

  const markDone = async () => {
    if (!open || busy) return;
    setBusy(true);
    setFail({ kind: '' });
    try {
      const r = await fetch(`${base}/api/done`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The version on screen: if it was sent again since, the server says 409 and gives the new one.
        body: JSON.stringify({ id: open.id, updatedAt: open.updatedAt }),
        cache: 'no-store',
      });
      if (r.status === 401) return gone();
      if (r.status === 404) setFail({ kind: 'not_found', token: open.token });
      else if (r.status === 409) {
        const now = ((await r.json().catch(() => null)) as { entry?: EntryDetail } | null)?.entry;
        if (now) show(now, true);
        else setFail({ kind: 'error' });
      } else if (!r.ok) setFail({ kind: 'error' });
      else show(((await r.json()) as { entry: EntryDetail }).entry);
    } catch {
      setFail({ kind: 'error' });
    }
    setBusy(false);
  };

  const signOut = async () => {
    try {
      await fetch(`${base}/api/logout`, { method: 'POST', cache: 'no-store' });
    } catch {
      /* the cookie may stay until it expires; the reload shows the sign-in if it went */
    }
    gone();
  };

  const pickLang = (l: Lang) => {
    setLang(l);
    saveDeskLang(l);
  };

  const toggleSound = () => {
    const on = !sound;
    setSound(on);
    try {
      window.localStorage.setItem(SOUND_KEY, on ? '1' : '0');
    } catch {
      /* not kept */
    }
    if (on) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audio.current = audio.current ?? (Ctx ? new Ctx() : null);
      chime(audio.current);
    }
  };

  // Escape closes the open form.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const freshNew = useMemo(() => entries.filter((e) => fresh.has(e.id) && e.status === 'new').length, [entries, fresh]);
  useEffect(() => {
    document.title = freshNew ? `(${freshNew}) ${dt(lang, 'desk.title')}` : dt(lang, 'desk.title');
  }, [freshNew, lang]);

  const counts = useMemo(
    () => ({ new: entries.filter((e) => e.status === 'new').length, all: entries.length, done: entries.filter((e) => e.status === 'done').length }),
    [entries],
  );
  const shown = useMemo(() => entries.filter((e) => filter === 'all' || (filter === 'done' ? e.status === 'done' : e.status === 'new')), [entries, filter]);

  const failText =
    fail.kind === 'not_found' ? dt(lang, 'desk.not_found', { token: fail.token ?? '' }) : fail.kind === 'error' ? dt(lang, 'desk.error') : '';

  return (
    <main className={`desk${open ? ' has-open' : ''}`} lang={lang}>
      <header className="desk-top noprint">
        <h1>{dt(lang, 'desk.title')}</h1>
        <div className="desk-tools">
          <div className="desk-langs" role="group">
            {LANGS.map((l) => (
              <button key={l.code} type="button" lang={l.code} aria-pressed={lang === l.code} onClick={() => pickLang(l.code)}>
                {t(l.code, 'lang.self')}
              </button>
            ))}
          </div>
          <button type="button" className="desk-sound" aria-pressed={sound} onClick={toggleSound} title={dt(lang, 'desk.sound')}>
            <SpeakerIcon size={18} /> <span>{dt(lang, 'desk.sound')}</span>
          </button>
          <span className="desk-user">{dt(lang, 'desk.signed_in', { user })}</span>
          <button type="button" className="desk-ghost" onClick={signOut}>{dt(lang, 'desk.signout')}</button>
        </div>
      </header>

      {offline && <div className="desk-offline noprint" role="status">{dt(lang, 'desk.offline')}</div>}

      <div className="desk-body">
        <section className="desk-side noprint" aria-label={dt(lang, 'desk.today')}>
          <form className="desk-card desk-tokenbox" onSubmit={openToken}>
            <label htmlFor="desk-token">{dt(lang, 'desk.token_label')}</label>
            <div className="desk-tokenrow">
              <input
                id="desk-token"
                inputMode="numeric"
                autoComplete="off"
                maxLength={9}
                placeholder="0000"
                aria-describedby="desk-token-hint"
                value={token}
                onChange={(e) => setToken(e.target.value.replace(/[^\d ]/g, ''))}
              />
              <button type="submit" className="desk-primary" disabled={busy || !token.trim()}>{dt(lang, 'desk.open')}</button>
            </div>
            <small id="desk-token-hint">{dt(lang, 'desk.token_hint')}</small>
            {failText && !open && <p className="desk-error" role="alert">{failText}</p>}
          </form>

          <div className="desk-card desk-listcard">
            <div className="desk-listhead">
              <h2>{dt(lang, 'desk.today')}</h2>
              {freshNew > 0 && (
                <button
                  type="button"
                  className="desk-newpill"
                  onClick={() => {
                    setFilter('new');
                    setFresh(new Set());
                  }}
                >
                  {dt(lang, 'desk.new_count', { n: freshNew })}
                </button>
              )}
            </div>
            <span className="vh" aria-live="polite">{freshNew > 0 ? dt(lang, 'desk.new_count', { n: freshNew }) : ''}</span>
            <div className="desk-filters" role="tablist">
              {(['new', 'all', 'done'] as Filter[]).map((f) => (
                <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
                  {dt(lang, `desk.filter_${f}`)} <span className="desk-count">{counts[f]}</span>
                </button>
              ))}
            </div>
            {!loaded ? (
              <p className="desk-empty"><span className="tk-spin" aria-hidden="true" /></p>
            ) : shown.length === 0 ? (
              <p className="desk-empty">{entries.length ? dt(lang, 'desk.empty_filter') : dt(lang, 'desk.empty')}</p>
            ) : (
              <ul className="desk-list">
                {shown.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      className={`desk-row s-${e.status}${fresh.has(e.id) ? ' fresh' : ''}${open?.id === e.id ? ' current' : ''}`}
                      onClick={() => void openId(e.id)}
                      aria-current={open?.id === e.id ? 'true' : undefined}
                    >
                      <span className="desk-rowtoken">{e.token}</span>
                      <span className="desk-rowmain">
                        {e.unreadable ? <b className="desk-rowunread">{dt(lang, 'desk.unreadable')}</b> : <b>{skillTitle(lang, e.skillId)}</b>}
                        <span className="desk-rowmeta">
                          {timeText(e.createdAt, lang)}
                          {!e.unreadable && <> · {dt(lang, `desk.lang_${e.lang}`)}</>}
                          {e.resubmitted && <> · <em>{dt(lang, 'desk.resent')}</em></>}
                        </span>
                      </span>
                      <span className="desk-rowside">
                        <span className={`desk-badge b-${e.status}`}>{dt(lang, `desk.status_${e.status}`)}</span>
                        {!e.unreadable && (
                          <span className={e.papers.missing ? 'desk-miss' : 'desk-ok'}>
                            {e.papers.missing ? dt(lang, 'desk.papers_missing', { n: e.papers.missing }) : dt(lang, 'desk.papers_all')}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {open && (
          <section className="desk-detail" aria-label={dt(lang, 'desk.details')}>
            <div className="desk-actions noprint">
              <button type="button" className="desk-ghost" onClick={() => setOpen(null)}>
                <BackIcon size={18} /> {dt(lang, 'desk.back')}
              </button>
              <span className="desk-grow" />
              {!open.unreadable && (
                <button type="button" className="desk-ghost" onClick={() => window.print()}>
                  <PrintIcon size={18} /> {dt(lang, 'desk.print')}
                </button>
              )}
              <button type="button" className="desk-primary" disabled={busy || open.status === 'done'} onClick={markDone}>
                <CheckIcon size={18} /> {open.status === 'done' ? dt(lang, 'desk.status_done') : dt(lang, 'desk.mark_done')}
              </button>
            </div>
            {/* With a form open the list column may be hidden (tablet), so a failure is said here. */}
            {failText && <p className="desk-error noprint" role="alert">{failText}</p>}
            {changed && open.status !== 'done' && <p className="desk-changed noprint" role="alert">{dt(lang, 'desk.changed_notice')}</p>}
            <dl className="desk-card desk-meta noprint">
              <div><dt>{dt(lang, 'desk.token')}</dt><dd className="desk-bigtoken">{open.token}</dd></div>
              <div><dt>{dt(lang, 'desk.status')}</dt><dd><span className={`desk-badge b-${open.status}`}>{dt(lang, `desk.status_${open.status}`)}</span>{open.resubmitted && <em className="desk-resent">{dt(lang, 'desk.resent')}</em>}</dd></div>
              {!open.unreadable && <div><dt>{dt(lang, 'desk.lang')}</dt><dd>{dt(lang, `desk.lang_${open.lang}`)}</dd></div>}
              <div><dt>{dt(lang, 'desk.sent_at')}</dt><dd>{timeText(open.createdAt, lang)}</dd></div>
              {open.resubmitted && <div><dt>{dt(lang, 'desk.changed_at')}</dt><dd>{timeText(open.updatedAt, lang)}</dd></div>}
              <div><dt>{dt(lang, 'desk.handled_by')}</dt><dd>{open.handledBy ?? '—'}</dd></div>
              <div><dt>{dt(lang, 'desk.deleted_at')}</dt><dd>{timeText(open.expiresAt, lang)}</dd></div>
            </dl>
            {open.unreadable ? <Unreadable lang={lang} /> : <RecordSheet entry={open} lang={lang} />}
          </section>
        )}
      </div>
    </main>
  );
}
