'use client';
import { useEffect, useMemo, useState } from 'react';
import type { Lang } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { paperCounts } from '@/lib/submission';
import type { EntryDetail } from '@/lib/counter';
import { BackIcon, CheckIcon, PrintIcon } from '@/components/Icons';
import { dt } from '../[desk]/text';
import RecordSheet, { skillTitle } from '../[desk]/RecordSheet';
import { saveDeskLang, savedDeskLang, timeText } from '../[desk]/deskLang';
import DemoSignIn from './DemoSignIn';
import { demoEntries } from './demoData';

/** The counter desk with sample forms, all in this page's memory. Mark done changes only what is on screen. */
export default function DemoDesk() {
  const [lang, setLang] = useState<Lang>('en');
  const [user, setUser] = useState<string | null>(null);
  const [entries, setEntries] = useState<EntryDetail[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    setLang(savedDeskLang());
    setEntries(demoEntries());
  }, []);

  const open = useMemo(() => entries.find((e) => e.id === openId) ?? null, [entries, openId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const pickLang = (l: Lang) => {
    setLang(l);
    saveDeskLang(l);
  };

  const markDone = (id: string) => {
    const at = new Date().toISOString();
    setEntries((all) => all.map((e) => (e.id === id ? { ...e, status: 'done' as const, doneAt: at, updatedAt: at, handledBy: user } : e)));
  };

  if (!user) return <DemoSignIn lang={lang} onIn={setUser} />;

  return (
    <main className={`desk${open ? ' has-open' : ''}`} lang={lang}>
      <div className="desk-demo-banner noprint" role="note">{dt(lang, 'desk.demo_banner')}</div>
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
          <span className="desk-user">{dt(lang, 'desk.signed_in', { user })}</span>
          <button type="button" className="desk-ghost" onClick={() => { setUser(null); setOpenId(null); }}>{dt(lang, 'desk.signout')}</button>
        </div>
      </header>

      <div className="desk-body">
        <section className="desk-side noprint" aria-label={dt(lang, 'desk.today')}>
          <div className="desk-card desk-listcard">
            <div className="desk-listhead"><h2>{dt(lang, 'desk.today')}</h2></div>
            <ul className="desk-list">
              {entries.map((e) => {
                const c = paperCounts(e.papers);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      className={`desk-row s-${e.status}${openId === e.id ? ' current' : ''}`}
                      aria-current={openId === e.id ? 'true' : undefined}
                      onClick={() => setOpenId(e.id)}
                    >
                      <span className="desk-rowtoken">{e.token}</span>
                      <span className="desk-rowmain">
                        <b>{skillTitle(lang, e.skillId)}</b>
                        <span className="desk-rowmeta">{timeText(e.createdAt, lang)} · {dt(lang, `desk.lang_${e.lang}`)}</span>
                      </span>
                      <span className="desk-rowside">
                        <span className={`desk-badge b-${e.status}`}>{dt(lang, `desk.status_${e.status}`)}</span>
                        <span className={c.missing ? 'desk-miss' : 'desk-ok'}>
                          {c.missing ? dt(lang, 'desk.papers_missing', { n: c.missing }) : dt(lang, 'desk.papers_all')}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {open && (
          <section className="desk-detail" aria-label={dt(lang, 'desk.details')}>
            <div className="desk-actions noprint">
              <button type="button" className="desk-ghost" onClick={() => setOpenId(null)}>
                <BackIcon size={18} /> {dt(lang, 'desk.back')}
              </button>
              <span className="desk-grow" />
              <button type="button" className="desk-ghost" onClick={() => window.print()}>
                <PrintIcon size={18} /> {dt(lang, 'desk.print')}
              </button>
              <button type="button" className="desk-primary" disabled={open.status === 'done'} onClick={() => markDone(open.id)}>
                <CheckIcon size={18} /> {open.status === 'done' ? dt(lang, 'desk.status_done') : dt(lang, 'desk.mark_done')}
              </button>
            </div>
            <dl className="desk-card desk-meta noprint">
              <div><dt>{dt(lang, 'desk.token')}</dt><dd className="desk-bigtoken">{open.token}</dd></div>
              <div><dt>{dt(lang, 'desk.status')}</dt><dd><span className={`desk-badge b-${open.status}`}>{dt(lang, `desk.status_${open.status}`)}</span></dd></div>
              <div><dt>{dt(lang, 'desk.lang')}</dt><dd>{dt(lang, `desk.lang_${open.lang}`)}</dd></div>
              <div><dt>{dt(lang, 'desk.sent_at')}</dt><dd>{timeText(open.createdAt, lang)}</dd></div>
              <div><dt>{dt(lang, 'desk.handled_by')}</dt><dd>{open.handledBy ?? '—'}</dd></div>
            </dl>
            <RecordSheet entry={open} lang={lang} />
          </section>
        )}
      </div>
    </main>
  );
}
