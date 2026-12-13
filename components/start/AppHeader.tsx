'use client';
/**
 * The top of /start: the top bar (the name; Back and "Start again" once the conversation is on, the install button before
 * it starts; the voice settings and the language chips), the desk helper and "Other language" bar, the progress dots and
 * the service notes.
 */
import type { Health, Lang, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import ServiceNotes from '@/components/ServiceNotes';
import ProgressDots from '@/components/ProgressDots';
import { VoiceButton } from '@/components/VoiceSheet';
import { LangChips } from '@/components/LangChips';
import { HandoffBar, type HandoffAct } from '@/components/Handoffs';
import InstallApp from '@/components/InstallApp';
import { BackIcon, RestartIcon } from '@/components/Icons';

export function AppHeader({ s, started, health, notice, onBack, onRestart, onVoice, onPickLang, onHandoff }: {
  s: Session;
  started: boolean;
  health: Health | null;
  /** An i18n key, so the notice follows the language picked after it showed. */
  notice: string;
  onBack: () => void;
  onRestart: () => void;
  onVoice: () => void;
  onPickLang: (l: Lang) => void;
  onHandoff: (a: HandoffAct) => void;
}) {
  const lang = s.lang;
  const canGoBack = started && s.step !== 'REVIEW' && s.step !== 'REQUEST' && s.step !== 'WELCOME';
  return (
    <>
      <div className="top">
        <div className="brand">{t(lang, 'app.name')}</div>
        <div className="topr">
          {canGoBack && (
            <button className="iconbtn" onClick={onBack} aria-label="Back"><BackIcon size={20} /></button>
          )}
          {started && <button className="iconbtn" onClick={onRestart} aria-label={t(lang, 'ui.restart')}><RestartIcon size={20} /></button>}
          {!started && <InstallApp lang={lang} />}
          <VoiceButton lang={lang} onClick={onVoice} />
          <LangChips lang={lang} onPick={onPickLang} />
        </div>
      </div>
      <HandoffBar lang={lang} helper={!!s.helper} onAct={onHandoff} />
      {started && <ProgressDots s={s} />}
      <ServiceNotes lang={lang} uses={['stt', 'tts', 'llm']} health={health} extra={notice} full={!started} />
    </>
  );
}
