'use client';
import { useEffect, useMemo, useState } from 'react';
import { toEntrySummary, type EntryDetail } from '@/lib/desk/entry';
import DeskHeader from '@/components/desk/DeskHeader';
import EntryPanel from '@/components/desk/EntryPanel';
import EntryRow from '@/components/desk/EntryRow';
import { useDeskLang } from '@/components/desk/deskLang';
import { deskText } from '@/components/desk/text';
import { useEscapeToClose } from '@/components/desk/useEscapeToClose';
import DemoSignIn from './DemoSignIn';
import { demoEntries } from './demoData';

/**
 * The counter desk with sample forms, all in this page's memory. Mark done changes only what is on screen. It uses the
 * real desk's header, list lines and open form (components/desk), without the token box, the chime, the filters or the
 * delete time, and makes no requests.
 */
export default function DemoDesk() {
  const [lang, pickLang] = useDeskLang();
  const [user, setUser] = useState<string | null>(null);
  const [entries, setEntries] = useState<EntryDetail[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => setEntries(demoEntries()), []);

  const openEntry = useMemo(() => entries.find((e) => e.id === openId) ?? null, [entries, openId]);

  useEscapeToClose(openEntry, () => setOpenId(null));

  const markDone = (id: string) => {
    const at = new Date().toISOString();
    setEntries((all) => all.map((e) => (e.id === id ? { ...e, status: 'done' as const, doneAt: at, updatedAt: at, handledBy: user } : e)));
  };

  const signOut = () => {
    setUser(null);
    setOpenId(null);
  };

  if (!user) return <DemoSignIn lang={lang} onIn={setUser} />;

  return (
    <main className={`desk${openEntry ? ' has-open' : ''}`} lang={lang}>
      <div className="desk-demo-banner noprint" role="note">{deskText(lang, 'desk.demo_banner')}</div>
      <DeskHeader lang={lang} onLang={pickLang} user={user} onSignOut={signOut} />

      <div className="desk-body">
        <section className="desk-side noprint" aria-label={deskText(lang, 'desk.today')}>
          <div className="desk-card desk-listcard">
            <div className="desk-listhead"><h2>{deskText(lang, 'desk.today')}</h2></div>
            <ul className="desk-list">
              {entries.map((e) => (
                <EntryRow key={e.id} entry={toEntrySummary(e)} lang={lang} fresh={false} current={openId === e.id} onOpen={() => setOpenId(e.id)} />
              ))}
            </ul>
          </div>
        </section>

        {openEntry && (
          <EntryPanel entry={openEntry} lang={lang} showDeleteTime={false} onBack={() => setOpenId(null)} onDone={() => markDone(openEntry.id)} />
        )}
      </div>
    </main>
  );
}
