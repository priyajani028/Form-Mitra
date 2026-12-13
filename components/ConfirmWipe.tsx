'use client';
import { useEffect, useRef } from 'react';
import type { Lang, Say } from '@/lib/types';
import { t } from '@/lib/i18n';
import { speakAll, stopSpeaking } from '@/lib/voice';
import { RoundButton } from './ui';
import Mitra from './Mitra';
import { CheckIcon, XIcon } from './Icons';
import './ConfirmWipe.css';

/**
 * "Start again?" before the answers are wiped. Big tick and cross buttons with their labels shown and spoken,
 * so a person who reads little knows what each one does.
 */
export default function ConfirmWipe({ lang, onYes, onNo }: { lang: Lang; onYes: () => void; onNo: () => void }) {
  const no = useRef(onNo);
  useEffect(() => {
    no.current = onNo;
  }, [onNo]);
  // Spoken once when the question opens (and again if the language changes), not on every render.
  useEffect(() => {
    const line = (key: string): Say => ({ key, text: t(lang, key), fixed: true });
    void speakAll([line('privacy.restart_ask'), line('privacy.restart_yes'), line('privacy.restart_no')], lang);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') no.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      stopSpeaking();
    };
  }, [lang]);

  return (
    <div className="wipe" role="alertdialog" aria-modal="true" aria-labelledby="wipe-q">
      <div className="wipebox">
        <Mitra mood="asking" />
        <div id="wipe-q" className="wipeq">{t(lang, 'privacy.restart_ask')}</div>
        <div className="wipebtns">
          <div className="wipeopt">
            <RoundButton tone="no" label={t(lang, 'privacy.restart_no')} showLabel onClick={onNo}><XIcon size={34} /></RoundButton>
          </div>
          <div className="wipeopt">
            <RoundButton tone="yes" label={t(lang, 'privacy.restart_yes')} showLabel onClick={onYes}><CheckIcon size={36} /></RoundButton>
          </div>
        </div>
      </div>
    </div>
  );
}
