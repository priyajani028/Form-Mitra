'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang } from '@/lib/types';
import type { EntryDetail } from '@/lib/desk/entry';
import { TOKEN_RE } from '@/lib/submit';
import DeskHeader from '@/components/desk/DeskHeader';
import EntryPanel from '@/components/desk/EntryPanel';
import EntryRow from '@/components/desk/EntryRow';
import { useDeskLang } from '@/components/desk/deskLang';
import { deskText } from '@/components/desk/text';
import { useEscapeToClose } from '@/components/desk/useEscapeToClose';
import { deskPost, reloadToSignIn } from './deskApi';
import { useDeskSound } from './useDeskSound';
import { useEntriesPoll } from './useEntriesPoll';

/**
 * The signed-in counter: a token box, every form still kept (newest first, refreshed every few seconds), and one form's
 * details with Mark done and Print. The answers come from the server only when a form is opened; the list carries none.
 * Mark done names the version on screen: if the form was sent again since, the server refuses (409) and the new version
 * is shown with a notice instead.
 * The list comes from useEntriesPoll, the chime from useDeskSound and the requests from deskApi; the header, list lines
 * and open form are shared with the demo desk (components/desk).
 */

/** The token box takes digits and spaces: room for a token typed as printed ("4 8 2 1"), and a little more. */
const TOKEN_INPUT_MAX = 9;

type Filter = 'new' | 'all' | 'done';
type Fail = '' | 'error' | 'not_found';

function failMessage(lang: Lang, fail: { kind: Fail; token?: string }): string {
  if (fail.kind === 'not_found') return deskText(lang, 'desk.not_found', { token: fail.token ?? '' });
  if (fail.kind === 'error') return deskText(lang, 'desk.error');
  return '';
}

export default function Desk({ user, base }: { user: string; base: string }) {
  const [lang, pickLang] = useDeskLang();
  const sound = useDeskSound();
  const [filter, setFilter] = useState<Filter>('new');
  const [openEntry, setOpenEntry] = useState<EntryDetail | null>(null);
  /** The open form was sent again with changes after the clerk opened it (by the refresh, or a refused Mark done). */
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [fail, setFail] = useState<{ kind: Fail; token?: string }>({ kind: '' });
  const openEntryRef = useRef<EntryDetail | null>(null);
  openEntryRef.current = openEntry;

  const { entries, loaded, offline, fresh, keepInStep, clearFresh } = useEntriesPoll(base, {
    onArrived: sound.chimeIfOn,
    onApplied: (held) => {
      // The open form was sent again after an edit: show the new answers, with a notice. Not marked seen: nobody has looked yet.
      const opened = openEntryRef.current;
      const latest = opened && held.get(opened.id);
      if (opened && latest && latest.updatedAt > opened.updatedAt && latest.status === 'new') void refresh(opened.id);
    },
  });

  /** Fetches one form (by token or id), which also marks it seen; with `peek`, only fetches it. */
  const fetchOne = useCallback(
    async (by: { token: string } | { id: string; peek?: true }): Promise<EntryDetail | 'not_found' | 'error'> => {
      try {
        const r = await deskPost(base, 'open', by);
        if (r.status === 401) {
          reloadToSignIn();
          return 'error';
        }
        if (r.status === 404 || r.status === 400) return 'not_found';
        if (!r.ok) return 'error';
        return ((await r.json()) as { entry: EntryDetail }).entry;
      } catch {
        return 'error';
      }
    },
    [base],
  );

  const show = useCallback(
    (e: EntryDetail, changedSinceOpened = false) => {
      setChanged(changedSinceOpened);
      setOpenEntry(e);
      keepInStep(e);
    },
    [keepInStep],
  );

  async function refresh(id: string) {
    const got = await fetchOne({ id, peek: true });
    if (typeof got !== 'string' && openEntryRef.current?.id === id && got.updatedAt > openEntryRef.current.updatedAt) show(got, true);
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
    if (!openEntry || busy) return;
    setBusy(true);
    setFail({ kind: '' });
    try {
      // The version on screen: if it was sent again since, the server says 409 and gives the new one.
      const r = await deskPost(base, 'done', { id: openEntry.id, updatedAt: openEntry.updatedAt });
      if (r.status === 401) return reloadToSignIn();
      if (r.status === 404) setFail({ kind: 'not_found', token: openEntry.token });
      else if (r.status === 409) {
        const newer = ((await r.json().catch(() => null)) as { entry?: EntryDetail } | null)?.entry;
        if (newer) show(newer, true);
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
      await deskPost(base, 'logout');
    } catch {
      /* the cookie may stay until it expires; the reload shows the sign-in if it went */
    }
    reloadToSignIn();
  };

  useEscapeToClose(openEntry, () => setOpenEntry(null));

  const freshNew = useMemo(() => entries.filter((e) => fresh.has(e.id) && e.status === 'new').length, [entries, fresh]);
  useEffect(() => {
    document.title = freshNew ? `(${freshNew}) ${deskText(lang, 'desk.title')}` : deskText(lang, 'desk.title');
  }, [freshNew, lang]);

  const counts = useMemo(
    () => ({ new: entries.filter((e) => e.status === 'new').length, all: entries.length, done: entries.filter((e) => e.status === 'done').length }),
    [entries],
  );
  const visible = useMemo(() => entries.filter((e) => filter === 'all' || (filter === 'done' ? e.status === 'done' : e.status === 'new')), [entries, filter]);

  const failText = failMessage(lang, fail);

  return (
    <main className={`desk${openEntry ? ' has-open' : ''}`} lang={lang}>
      <DeskHeader lang={lang} onLang={pickLang} user={user} onSignOut={signOut} sound={sound} />

      {offline && <div className="desk-offline noprint" role="status">{deskText(lang, 'desk.offline')}</div>}

      <div className="desk-body">
        <section className="desk-side noprint" aria-label={deskText(lang, 'desk.today')}>
          <form className="desk-card desk-tokenbox" onSubmit={openToken}>
            <label htmlFor="desk-token">{deskText(lang, 'desk.token_label')}</label>
            <div className="desk-tokenrow">
              <input
                id="desk-token"
                inputMode="numeric"
                autoComplete="off"
                maxLength={TOKEN_INPUT_MAX}
                placeholder="0000"
                aria-describedby="desk-token-hint"
                value={token}
                onChange={(e) => setToken(e.target.value.replace(/[^\d ]/g, ''))}
              />
              <button type="submit" className="desk-primary" disabled={busy || !token.trim()}>{deskText(lang, 'desk.open')}</button>
            </div>
            <small id="desk-token-hint">{deskText(lang, 'desk.token_hint')}</small>
            {failText && !openEntry && <p className="desk-error" role="alert">{failText}</p>}
          </form>

          <div className="desk-card desk-listcard">
            <div className="desk-listhead">
              <h2>{deskText(lang, 'desk.today')}</h2>
              {freshNew > 0 && (
                <button
                  type="button"
                  className="desk-newpill"
                  onClick={() => {
                    setFilter('new');
                    clearFresh();
                  }}
                >
                  {deskText(lang, 'desk.new_count', { n: freshNew })}
                </button>
              )}
            </div>
            <span className="vh" aria-live="polite">{freshNew > 0 ? deskText(lang, 'desk.new_count', { n: freshNew }) : ''}</span>
            <div className="desk-filters" role="tablist">
              {(['new', 'all', 'done'] as Filter[]).map((f) => (
                <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
                  {deskText(lang, `desk.filter_${f}`)} <span className="desk-count">{counts[f]}</span>
                </button>
              ))}
            </div>
            {!loaded ? (
              <p className="desk-empty"><span className="tk-spin" aria-hidden="true" /></p>
            ) : visible.length === 0 ? (
              <p className="desk-empty">{entries.length ? deskText(lang, 'desk.empty_filter') : deskText(lang, 'desk.empty')}</p>
            ) : (
              <ul className="desk-list">
                {visible.map((e) => (
                  <EntryRow key={e.id} entry={e} lang={lang} fresh={fresh.has(e.id)} current={openEntry?.id === e.id} onOpen={() => void openId(e.id)} />
                ))}
              </ul>
            )}
          </div>
        </section>

        {openEntry && (
          <EntryPanel
            entry={openEntry}
            lang={lang}
            busy={busy}
            failText={failText}
            changed={changed}
            onBack={() => setOpenEntry(null)}
            onDone={markDone}
          />
        )}
      </div>
    </main>
  );
}
