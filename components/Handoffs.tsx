'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Lang, Say, Session, SkillDoc } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { currentField, failedGate, helperDone, offersTyping, paperStop } from '@/lib/engine';
import { GATE_RETURN_MS } from '@/lib/gatestop';
import { getPicture } from '@/lib/pictures';
import { inline, ownKind, proofOf } from '@/lib/papers';
import { Card } from './ui';
import Mitra from './Mitra';
import GateTimer from './GateTimer';
import { reducedMotion } from './Motion';
import { DocPicture } from './DocPicture';
import './paper-need.css';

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
  /** Stopped at a failed rule check: the seconds left before the screen goes back to the start, or null before it starts. */
  gateSecs?: number | null;
  /** Stopped at a paper: "I have it after all", tapped (the same as saying it). */
  onHave?: (docId: string) => void;
}

/** What the conversation screen shows for a handoff, in this order: "Helper needed", other language, failed rule, typing. */
export function Handoffs({ s, say, onAct, onBack, onRestart, onType, onPickLang, onSession, gateSecs, onHave }: Props) {
  const lang = s.lang;
  const gate = failedGate(s);
  const paper = paperStop(s);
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

      {gate && <GateCard lang={lang} failKey={gate.failKey} helper={!!s.helper} secs={gateSecs ?? null} onAct={onAct} onBack={onBack} onRestart={onRestart} />}
      {paper && <PaperStopCard lang={lang} doc={paper} helper={!!s.helper} secs={gateSecs ?? null} onAct={onAct} onHave={() => onHave?.(paper.id)} onRestart={onRestart} />}

      {offersTyping(s) && (
        <div className="hbtns row2">
          <button className="btn" onClick={onType}><KeysIcon size={22} /> {t(lang, currentField(s)?.type === 'regno' ? 'ui.keypad' : 'helper.type')}</button>
          {!s.helper && <button className="btn" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
        </div>
      )}
    </>
  );
}

/**
 * Stopped at a failed rule check: the rule, the countdown back to the start (components/hooks/useGateCountdown.ts) and every way on,
 * which all stay after the helper is called: change the answer (that rule question again), call the helper, start again.
 * On a phone the card may not fit below Mitra's words, so its buttons are scrolled into view when it opens and when the
 * helper banner appears above it.
 */
function GateCard({ lang, failKey, helper, secs, onAct, onBack, onRestart }: {
  lang: Lang; failKey: string; helper: boolean; secs: number | null; onAct: (a: HandoffAct) => void; onBack: () => void; onRestart: () => void;
}) {
  const btns = useRef<HTMLDivElement>(null);
  useEffect(() => {
    btns.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [helper]);
  return (
    <Card className="hcard gatefail gstop">
      <div className="gfhead">
        <Mitra mood="confused" />
        <div>
          <h3>{t(lang, 'gate.title')}</h3>
          <p>{t(lang, failKey)}</p>
        </div>
      </div>
      <GateTimer lang={lang} secs={secs} totalSecs={Math.round(GATE_RETURN_MS / 1000)} />
      <div className="hbtns" ref={btns}>
        {!helper && <button className="btn hprimary" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
        <div className="hbtns row2">
          <button className="btn" onClick={onBack}><BackArrow size={20} /> {t(lang, 'gate.change')}</button>
          <button className="btn" onClick={onRestart}><Restart size={20} /> {t(lang, 'ui.restart')}</button>
        </div>
      </div>
    </Card>
  );
}

/**
 * Stopped at a paper the form cannot be done without (lib/engine.ts paperStop): the paper's picture and name, why it is needed,
 * that the form cannot be filled without it, the countdown back to the start, and every way on: call the helper, "I have it
 * after all" (the paper back, and the papers step goes on), start again. Laid out like the failed rule check's card.
 */
function PaperStopCard({ lang, doc, helper, secs, onAct, onHave, onRestart }: {
  lang: Lang; doc: SkillDoc; helper: boolean; secs: number | null; onAct: (a: HandoffAct) => void; onHave: () => void; onRestart: () => void;
}) {
  const btns = useRef<HTMLDivElement>(null);
  useEffect(() => {
    btns.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [helper]);
  const name = t(lang, doc.labelKey);
  const key = doc.alternatives?.length ? 'stop.no_form_alt' : 'stop.no_form';
  return (
    <Card className="hcard gatefail gstop paperstop">
      <div className="gfhead">
        <div className="ps-pic" aria-hidden="true">
          <DocPicture pic={getPicture(ownKind(doc))} />
        </div>
        <div>
          <h3>{t(lang, 'stop.title')}: {name}</h3>
          <p>{t(lang, doc.needKey)}</p>
          <p className="ps-no">{t(lang, key, { doc: inline(lang, name), proof: proofOf(lang, doc) })}</p>
        </div>
      </div>
      <GateTimer lang={lang} secs={secs} totalSecs={Math.round(GATE_RETURN_MS / 1000)} />
      <div className="hbtns" ref={btns}>
        {!helper && <button className="btn hprimary" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
        <div className="hbtns row2">
          <button className="btn" onClick={onHave}><BackArrow size={20} /> {t(lang, 'stop.have')}</button>
          <button className="btn" onClick={onRestart}><Restart size={20} /> {t(lang, 'ui.restart')}</button>
        </div>
      </div>
    </Card>
  );
}
