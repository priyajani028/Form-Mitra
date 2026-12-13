'use client';
import { useEffect, useState, type ReactNode } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { INSTALLED_QUERY, installLabelKey, installView, type InstallEnv } from '@/lib/pwa';
import ServiceWorker from './ServiceWorker';
import './install.css';

/** Chrome's install prompt event (not in TypeScript's DOM types yet). */
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

/*
 * The browser may offer its install prompt before this button is drawn, and the button is drawn again after "start
 * again", so the offer is kept here, for the page's whole life. preventDefault keeps Chrome's own bar on Android away:
 * this calm button takes its place.
 */
let offer: PromptEvent | null = null;
let installedNow = false;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as PromptEvent;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    installedNow = true;
    tell();
  });
}

function readEnv(): InstallEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    installed: installedNow || nav.standalone === true || matchMedia(INSTALLED_QUERY).matches,
    canPrompt: !!offer,
    ua: nav.userAgent,
    touchPoints: nav.maxTouchPoints || 0,
  };
}

/* line icons drawn like components/Icons.tsx: a 24px grid, a 2.2 stroke, round ends */
const Line = ({ size = 20, children }: { size?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
/** A phone with an arrow coming down into it. */
const InstallIcon = () => <Line><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M12 7v7M9 11l3 3 3-3M10.5 18.5h3" /></Line>;
/** iOS's Share button: a box with an arrow going up out of it. */
const ShareIcon = () => <Line><path d="M8.5 9.5H7a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 17 9.5h-1.5" /><path d="M12 14V3.5M8.5 7 12 3.5 15.5 7" /></Line>;
/** iOS's "Add to Home Screen": a plus in a rounded square. */
const AddIcon = () => <Line><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8.5v7M8.5 12h7" /></Line>;
const CloseIcon = () => <Line><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></Line>;

/**
 * "Add to home screen": on Chrome, Edge and Android it opens the browser's install prompt; on iPhone and iPad (no prompt
 * to open) it shows the two steps in Safari's Share menu. Nothing shows when the app is already installed or the browser
 * cannot install it (lib/pwa.ts installView). It also registers the service worker (components/ServiceWorker.tsx).
 */
export default function InstallApp({ lang }: { lang: Lang }) {
  // null until the page is in the browser: the server draws nothing, so the first paint matches
  const [env, setEnv] = useState<InstallEnv | null>(null);
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    const read = () => setEnv(readEnv());
    read();
    watchers.add(read);
    const mq = matchMedia(INSTALLED_QUERY);
    mq.addEventListener('change', read);
    return () => {
      watchers.delete(read);
      mq.removeEventListener('change', read);
    };
  }, []);

  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSteps(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps]);

  const view = env ? installView(env) : 'none';
  const label = t(lang, installLabelKey(view, env?.ua ?? ''));

  const onClick = async () => {
    if (view === 'ios') return setSteps((v) => !v);
    const e = offer;
    if (!e) return;
    // the browser allows one prompt per offer: the button goes, and comes back only if the browser offers again
    offer = null;
    tell();
    try {
      await e.prompt();
      await e.userChoice;
    } catch {
      /* the browser refused to show it: nothing to do */
    }
  };

  return (
    <>
      <ServiceWorker />
      {view !== 'none' && (
        <button
          type="button"
          className="iconbtn ia-btn"
          onClick={() => void onClick()}
          aria-expanded={view === 'ios' ? steps : undefined}
          aria-controls={view === 'ios' ? 'ia-steps' : undefined}
        >
          <InstallIcon />
          <span className="ia-text">{label}</span>
        </button>
      )}
      {view === 'ios' && steps && (
        <section id="ia-steps" className="ia-steps" aria-labelledby="ia-steps-title">
          <div className="ia-head">
            <h2 id="ia-steps-title" className="ia-title">{t(lang, 'pwa.ios_title')}</h2>
            <button type="button" className="iconbtn ia-close" onClick={() => setSteps(false)} aria-label={t(lang, 'ui.close')}>
              <CloseIcon />
            </button>
          </div>
          <ol className="ia-list">
            <li><span className="ia-tile"><ShareIcon /></span><span>{t(lang, 'pwa.ios_share')}</span></li>
            <li><span className="ia-tile"><AddIcon /></span><span>{t(lang, 'pwa.ios_add')}</span></li>
          </ol>
          <p className="ia-after">{t(lang, 'pwa.ios_after')}</p>
        </section>
      )}
    </>
  );
}
