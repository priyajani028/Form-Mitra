'use client';
import type { ReactNode } from 'react';
import type { Lang, Say, Session } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { currentField, failedGate, helperDone, offersTyping } from '@/lib/engine';
import { Card } from './ui';

/**
 * Handoffs: the desk helper, a failed rule check, typing after repeated misses, and languages Mitra does not speak.
 * Every button sends an ordinary input to the engine; nothing here decides anything or sends anything anywhere.
 */
export type HandoffAct = 'human_help' | 'unsupported_lang';

const Ic = ({ size = 20, children }: { size?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const HandIcon = ({ size }: { size?: number }) => (
  <Ic size={size}><circle cx="10" cy="8" r="3.4" /><path d="M3.5 20a6.5 6.5 0 0 1 11-4.7" /><path d="M16 14l2.6-8.6" /><circle cx="19" cy="4" r="1.4" fill="currentColor" /></Ic>
);
const GlobeIcon = ({ size }: { size?: number }) => (
  <Ic size={size}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.3 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.3-3.8-8.5s1.2-6.1 3.8-8.5z" /></Ic>
);
const BackArrow = ({ size }: { size?: number }) => <Ic size={size}><path d="M10 6l-6 6 6 6M4 12h16" /></Ic>;
const Restart = ({ size }: { size?: number }) => <Ic size={size}><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" /></Ic>;
const KeysIcon = ({ size }: { size?: number }) => <Ic size={size}><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6.5 10h.01M10.5 10h.01M14.5 10h.01M18 10h.01M7 14h10" /></Ic>;

/** A helper waving from behind a service counter, with a bell and a token stand. Illustrative only: no emblem, no words. */
function CounterArt() {
  return (
    <svg className="hart" viewBox="0 0 160 100" aria-hidden="true">
      <ellipse cx="80" cy="94" rx="64" ry="4" fill="#292e7f" opacity=".1" />
      <path d="M38 18 h40 a8 8 0 0 1 8 8 v12 a8 8 0 0 1 -8 8 h-22 l-10 8 v-8 h-8 a8 8 0 0 1 -8 -8 v-12 a8 8 0 0 1 8 -8z" fill="#fff" stroke="#dbe1f2" strokeWidth="2.5" />
      <circle cx="48" cy="32" r="3.2" fill="#f5a721" /><circle cx="58" cy="32" r="3.2" fill="#f5a721" /><circle cx="68" cy="32" r="3.2" fill="#f5a721" />
      <path d="M86 62 q0 -18 18 -18 q18 0 18 18z" fill="#2f9e63" />
      <circle cx="104" cy="32" r="10" fill="#e8b27d" />
      <path d="M95 29 q9 -11 18 0" fill="#1d2056" />
      <circle cx="100.5" cy="33" r="1.4" fill="#1d2056" /><circle cx="107.5" cy="33" r="1.4" fill="#1d2056" />
      <path d="M100.5 37 q3.5 3 7 0" stroke="#1d2056" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M119 52 l10 -20" stroke="#2f9e63" strokeWidth="6" strokeLinecap="round" />
      <circle cx="130" cy="29" r="4.5" fill="#e8b27d" />
      <rect x="14" y="60" width="132" height="30" rx="5" fill="#dbe1f2" stroke="#292e7f" strokeWidth="2.5" />
      <rect x="10" y="56" width="140" height="8" rx="3" fill="#292e7f" />
      <path d="M24 56 a8 8 0 0 1 16 0z" fill="#f5a721" /><circle cx="32" cy="46.5" r="2" fill="#f5a721" />
      <rect x="126" y="40" width="18" height="16" rx="2.5" fill="#fff" stroke="#292e7f" strokeWidth="2" />
      <rect x="130" y="45" width="10" height="2.5" rx="1.2" fill="#f5a721" /><rect x="130" y="50" width="7" height="2.5" rx="1.2" fill="#dbe1f2" />
      <rect x="28" y="70" width="44" height="4" rx="2" fill="#fff" /><rect x="28" y="78" width="30" height="4" rx="2" fill="#fff" />
    </svg>
  );
}

/** The small "Desk helper" and "Other language" buttons, on every screen. */
export function HandoffBar({ lang, helper, onAct }: { lang: Lang; helper: boolean; onAct: (a: HandoffAct) => void }) {
  return (
    <div className="hbar">
      <button className={`hpill ${helper ? 'on' : ''}`} onClick={() => onAct('human_help')} aria-pressed={helper}>
        <HandIcon size={18} /> {t(lang, helper ? 'helper.needed' : 'helper.button')}
      </button>
      <button className="hpill" onClick={() => onAct('unsupported_lang')}>
        <GlobeIcon size={18} /> {t(lang, 'lang.other')}
      </button>
    </div>
  );
}

interface Props {
  s: Session;
  say: Say[];
  onAct: (a: HandoffAct) => void;
  onBack: () => void;
  onRestart: () => void;
  onType: () => void;
  onPickLang: (l: Lang) => void;
  /** For a quiet engine change with nothing to say (the helper has come). */
  onSession: (s: Session) => void;
}

/** What the conversation screen shows for a handoff, in this order: "Helper needed", other language, failed rule, typing. */
export function Handoffs({ s, say, onAct, onBack, onRestart, onType, onPickLang, onSession }: Props) {
  const lang = s.lang;
  const gate = failedGate(s);
  const otherLang = say.some((x) => x.key === 'lang.unsupported');
  return (
    <>
      {s.helper && (
        <div className="helperbanner" role="status">
          <span className="hic"><HandIcon size={26} /></span>
          <span className="tx"><b>{t(lang, 'helper.needed')}</b>{t(lang, 'helper.wait')}</span>
          <button onClick={() => onSession(helperDone(s))}>{t(lang, 'helper.done')}</button>
        </div>
      )}

      {otherLang && (
        <Card className="hcard">
          <div className="langpick">
            {LANGS.map((l) => (
              <button key={l.code} className="btn" lang={l.bcp} onClick={() => onPickLang(l.code)}>{t(l.code, 'lang.self')}</button>
            ))}
          </div>
          {!s.helper && (
            <button className="btn hprimary" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>
          )}
        </Card>
      )}

      {gate && (
        <Card className="hcard gatefail">
          <div className="gfhead">
            <CounterArt />
            <div>
              <h3>{t(lang, 'gate.title')}</h3>
              <p>{t(lang, gate.failKey)}</p>
            </div>
          </div>
          <div className="hbtns">
            {!s.helper && <button className="btn hprimary" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
            <div className="hbtns row2">
              <button className="btn" onClick={onBack}><BackArrow size={20} /> {t(lang, 'gate.said_wrong')}</button>
              <button className="btn" onClick={onRestart}><Restart size={20} /> {t(lang, 'ui.restart')}</button>
            </div>
          </div>
        </Card>
      )}

      {offersTyping(s) && (
        <div className="hbtns row2">
          <button className="btn" onClick={onType}><KeysIcon size={22} /> {t(lang, currentField(s)?.type === 'regno' ? 'ui.keypad' : 'helper.type')}</button>
          {!s.helper && <button className="btn" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
        </div>
      )}
    </>
  );
}
