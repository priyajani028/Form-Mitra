'use client';

import { useRef } from 'react';
import { t } from '@/lib/i18n';
import { DEMO_STORIES, demoHref } from '@/lib/demo';
import type { Lang } from '@/lib/types';
import { DemoIcon } from './icons';

/**
 * The demo button and its picker: the ready-made stories (lib/demo.ts), each opening /start in demo mode, where Next
 * plays the citizen's lines. `bar` is the top bar's labelled button; `round` is the footer's round icon button. Each
 * button has its own <dialog>: Escape, the × or a tap outside closes it.
 */
export default function DemoButton({ lang, variant }: { lang: Lang; variant: 'bar' | 'round' }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();
  const label = t(lang, 'landing.demo');
  return (
    <>
      {variant === 'bar' ? (
        <button type="button" className="lp-btn lp-btn-2 lp-bar-demo" onClick={open} aria-haspopup="dialog">
          <DemoIcon size={20} /><span>{label}</span>
        </button>
      ) : (
        <button type="button" className="lp-demo-round" onClick={open} aria-haspopup="dialog" aria-label={label}>
          <DemoIcon />
        </button>
      )}
      <dialog
        ref={dialog} className="lp-demo" aria-labelledby={`lp-demo-title-${variant}`}
        onClick={(e) => { if (e.target === dialog.current) close(); }}
      >
        <div className="lp-demo-box">
          <div className="lp-demo-head">
            <h2 id={`lp-demo-title-${variant}`}>{t(lang, 'landing.demo_title')}</h2>
            <button type="button" className="lp-demo-x" onClick={close} aria-label={t(lang, 'landing.demo_close')}>×</button>
          </div>
          <p className="lp-demo-lead">{t(lang, 'landing.demo_lead')}</p>
          <ul className="lp-demo-list">
            {DEMO_STORIES.map((d) => (
              <li key={d.id}>
                <a href={demoHref(d)}>
                  <span className="lp-demo-name">{t(lang, `${d.blurbKey}_title`)}</span>
                  <span className="lp-demo-lang" lang={d.lang}>{t(d.lang, 'lang.self')}</span>
                  <span className="lp-demo-blurb">{t(lang, d.blurbKey)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </>
  );
}
