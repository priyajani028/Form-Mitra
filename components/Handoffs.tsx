'use client';
/**
 * Handoffs: the desk helper, a failed rule check, a paper the form cannot be done without, typing after repeated misses,
 * and languages Mitra does not speak. Every button sends an ordinary input to the engine; nothing here decides anything
 * or sends anything anywhere.
 */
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
import { BackArrowIcon, GlobeIcon, HandIcon, KeyboardIcon, RestartIcon } from './Icons';
import './Handoffs.css';

export type HandoffAct = 'human_help' | 'unsupported_lang';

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

interface HandoffsProps {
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
export function Handoffs({ s, say, onAct, onBack, onRestart, onType, onPickLang, onSession, gateSecs, onHave }: HandoffsProps) {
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
          <button className="btn" onClick={onType}><KeyboardIcon size={22} /> {t(lang, currentField(s)?.type === 'regno' ? 'ui.keypad' : 'helper.type')}</button>
          {!s.helper && <button className="btn" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
        </div>
      )}
    </>
  );
}

/** Stopped at a failed rule check: the rule, then every way on (see StopCard); "Change my answer" asks that rule again. */
function GateCard({ lang, failKey, helper, secs, onAct, onBack, onRestart }: {
  lang: Lang; failKey: string; helper: boolean; secs: number | null; onAct: (a: HandoffAct) => void; onBack: () => void; onRestart: () => void;
}) {
  return (
    <StopCard
      lang={lang} className="hcard gatefail gstop" figure={<Mitra mood="confused" />} title={t(lang, 'gate.title')}
      helper={helper} secs={secs} onAct={onAct} backLabel={t(lang, 'gate.change')} onBack={onBack} onRestart={onRestart}
    >
      <p>{t(lang, failKey)}</p>
    </StopCard>
  );
}

/**
 * Stopped at a paper the form cannot be done without (lib/engine/view.ts paperStop): the paper's picture and name, why it is needed
 * and that the form cannot be filled without it, then every way on (see StopCard); "I have it after all" brings the paper
 * back and the papers step goes on.
 */
function PaperStopCard({ lang, doc, helper, secs, onAct, onHave, onRestart }: {
  lang: Lang; doc: SkillDoc; helper: boolean; secs: number | null; onAct: (a: HandoffAct) => void; onHave: () => void; onRestart: () => void;
}) {
  const name = t(lang, doc.labelKey);
  const key = doc.alternatives?.length ? 'stop.no_form_alt' : 'stop.no_form';
  const figure = (
    <div className="ps-pic" aria-hidden="true">
      <DocPicture pic={getPicture(ownKind(doc))} />
    </div>
  );
  return (
    <StopCard
      lang={lang} className="hcard gatefail gstop paperstop" figure={figure} title={<>{t(lang, 'stop.title')}: {name}</>}
      helper={helper} secs={secs} onAct={onAct} backLabel={t(lang, 'stop.have')} onBack={onHave} onRestart={onRestart}
    >
      <p>{t(lang, doc.needKey)}</p>
      <p className="ps-no">{t(lang, key, { doc: inline(lang, name), proof: proofOf(lang, doc) })}</p>
    </StopCard>
  );
}

/**
 * The card of a stop (a failed rule check or a missing paper): a figure beside the title and the lines under it, the countdown
 * back to the start (components/hooks/useGateCountdown.ts) and every way on, which all stay after the helper is called: call
 * the helper, go back (`backLabel`), start again. On a phone the card may not fit below Mitra's words, so its buttons are
 * scrolled into view when it opens and when the helper banner appears above it.
 */
function StopCard({ lang, className, figure, title, children, helper, secs, onAct, backLabel, onBack, onRestart }: {
  lang: Lang; className: string; figure: ReactNode; title: ReactNode; children: ReactNode; helper: boolean; secs: number | null;
  onAct: (a: HandoffAct) => void; backLabel: string; onBack: () => void; onRestart: () => void;
}) {
  const btns = useRef<HTMLDivElement>(null);
  useEffect(() => {
    btns.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [helper]);
  return (
    <Card className={className}>
      <div className="gfhead">
        {figure}
        <div>
          <h3>{title}</h3>
          {children}
        </div>
      </div>
      <GateTimer lang={lang} secs={secs} totalSecs={Math.round(GATE_RETURN_MS / 1000)} />
      <div className="hbtns" ref={btns}>
        {!helper && <button className="btn hprimary" onClick={() => onAct('human_help')}><HandIcon size={22} /> {t(lang, 'helper.call')}</button>}
        <div className="hbtns row2">
          <button className="btn" onClick={onBack}><BackArrowIcon size={20} /> {backLabel}</button>
          <button className="btn" onClick={onRestart}><RestartIcon size={20} /> {t(lang, 'ui.restart')}</button>
        </div>
      </div>
    </Card>
  );
}
