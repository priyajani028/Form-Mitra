'use client';
/**
 * The dock at the foot of /start. At the review: hear it again, the Send (or Print) button and the typing box's button.
 * Elsewhere: the mic with its label, No and Yes beside it at a yes / no question (or the keypad's button at a registration
 * number), and the typing box's button in the corner.
 */
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import type { Phase } from '@/lib/screen';
import Waveform from '@/components/Waveform';
import { PillButton, RoundButton } from '@/components/ui';
import { CheckIcon, GridIcon, KeyboardIcon, MicIcon, PrintIcon, SendIcon, SpeakerIcon, XIcon } from '@/components/Icons';

export function Dock({ lang, isReview, started, phase, yesNo, keypadField, micLabel, kb, missing, onRepeat, onPrint, onNo, onYes, onMic, onToggleKeyboard, onTogglePad }: {
  lang: Lang;
  isReview: boolean;
  started: boolean;
  phase: Phase;
  /** A yes / no question: No and Yes sit beside the mic. */
  yesNo: boolean;
  /** The asked value goes on the keypad (lib/screen.ts usesKeypad): its button sits left of the mic. */
  keypadField: boolean;
  micLabel: string;
  /** Keyboard mode is on (the typing box is open). */
  kb: boolean;
  /** Answers are missing: the form cannot be sent, so the button prints it for the employee instead. */
  missing: boolean;
  onRepeat: () => void;
  onPrint: () => void;
  onNo: () => void;
  onYes: () => void;
  onMic: () => void;
  onToggleKeyboard: () => void;
  onTogglePad: () => void;
}) {
  if (isReview) {
    return (
      <div className="dock">
        <div className="printrow">
          <RoundButton label="Repeat" onClick={onRepeat}><SpeakerIcon size={22} /></RoundButton>
          <PillButton onClick={onPrint}>
            {missing ? <><PrintIcon size={22} /> <span className="pl">{t(lang, 'print.button')}</span></> : <><SendIcon size={22} /> <span className="pl">{t(lang, 'submit.button')}</span></>}
          </PillButton>
          {/* At the review too: "change the name" or "send" can be typed. The rows stay tappable. */}
          <KeyboardToggle lang={lang} kb={kb} onClick={onToggleKeyboard} />
        </div>
        <div className="mic-label" style={{ fontSize: 13, color: 'var(--muted)' }}>{phase === 'listening' ? t(lang, 'mic.listening') : ''}</div>
      </div>
    );
  }
  const micIcon = phase === 'listening' ? <Waveform mode="listening" /> : phase === 'speaking' ? <Waveform mode="speaking" /> : <MicIcon size={34} />;
  return (
    <div className="dock">
      <div className="controls">
        <div className="slot l">
          {started && yesNo ? (
            <RoundButton key="no" tone="no" label={t(lang, 'no')} showLabel onClick={onNo}><XIcon size={24} /></RoundButton>
          ) : started && keypadField ? (
            <RoundButton key="kp" label={t(lang, 'ui.keypad')} onClick={onTogglePad}><GridIcon size={24} /></RoundButton>
          ) : null}
        </div>
        <div className="micwrap">
          <div className={`micring ${phase}`}>
            <button className="mic" onClick={onMic} aria-label={micLabel}><span key={phase} className="mic-ic">{micIcon}</span></button>
          </div>
          <div key={micLabel} className="mic-label">{micLabel}</div>
        </div>
        <div className="slot r">
          {started && yesNo ? (
            <RoundButton key="yes" tone="yes" label={t(lang, 'yes')} showLabel onClick={onYes}><CheckIcon size={26} /></RoundButton>
          ) : null}
        </div>
        {/* On every step, for those who would rather type or tap: away from Yes, No and the mic. */}
        {started && <KeyboardToggle lang={lang} kb={kb} onClick={onToggleKeyboard} />}
      </div>
    </div>
  );
}

/** The quiet button that opens and closes the typing box (keyboard mode, useKeyboardMode). */
function KeyboardToggle({ lang, kb, onClick }: { lang: Lang; kb: boolean; onClick: () => void }) {
  return (
    <button type="button" className="kbquiet" aria-label={t(lang, 'ui.type_here')} aria-expanded={kb} onClick={onClick}><KeyboardIcon size={20} /></button>
  );
}
