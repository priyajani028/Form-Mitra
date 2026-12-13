'use client';
/**
 * The voice settings: a button in the top bar (VoiceButton) opens a sheet from the bottom of the screen with Mitra's
 * pace and the voices she can speak in, each with a sample to hear. Styles: VoiceSheet.css.
 */
import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { PACES, voicesFor, type Pace } from '@/lib/voiceCatalog';
import Mitra from './Mitra';
import {
  browserVoices, getHealth, getVoicePrefs, onBrowserVoicesChanged, previewVoice, setVoicePrefs, stopSpeaking, type BrowserVoiceInfo,
} from '@/lib/voice';
import './VoiceSheet.css';

function VoiceIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21c0-3.9 3.1-7 7-7s7 3.1 7 7" />
      <path d="M17.5 5.5a4 4 0 0 1 0 5" />
      <path d="M20 3a7.5 7.5 0 0 1 0 10" />
    </svg>
  );
}

function PlayIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" />
    </svg>
  );
}

/** The top-bar button that opens the voice settings. */
export function VoiceButton({ lang, onClick }: { lang: Lang; onClick: () => void }) {
  return (
    <button className="iconbtn" onClick={onClick} aria-label={t(lang, 'voice.title')}>
      <VoiceIcon />
    </button>
  );
}

interface Row {
  /** '' is the usual voice: the server's default, or the device's best voice. */
  id: string;
  name: string;
  meta: string;
  good: boolean;
}

/**
 * Voice settings: pick a voice for the current language and a speed, and hear a sample first.
 * With the Sarvam key on, lists the voices from lib/voiceCatalog.ts; without it, this device's own voices.
 * The choice is saved on this device only.
 */
export default function VoiceSheet({ lang, onClose }: { lang: Lang; onClose: () => void }) {
  const server = getHealth().tts;
  const [prefs, setPrefs] = useState(getVoicePrefs);
  const [device, setDevice] = useState<BrowserVoiceInfo[]>([]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (server) return;
    const load = () => setDevice(browserVoices(lang));
    load();
    return onBrowserVoicesChanged(load);
  }, [server, lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      stopSpeaking();
    };
  }, []);

  const side = server ? 'server' : 'browser';
  const chosen = prefs[side][lang] ?? '';
  const hear = (id: string, pace: Pace = prefs.pace) =>
    void previewVoice(t(lang, 'voice.sample_line'), lang, server ? { server: id || undefined, pace } : { browser: id || undefined, pace });
  const choose = (id: string) => {
    setPrefs(setVoicePrefs({ ...prefs, [side]: { ...prefs[side], [lang]: id || undefined } }));
    hear(id);
  };
  const setPace = (pace: Pace) => {
    setPrefs(setVoicePrefs({ ...prefs, pace }));
    hear(chosen, pace);
  };

  const usual: Row = { id: '', name: t(lang, 'voice.default'), meta: '', good: false };
  const rows: Row[] = server
    ? [usual, ...voicesFor(lang).map((v) => ({ id: v.id, name: v.label, meta: `${t(lang, `voice.${v.gender}`)} · ${t(lang, `voice.style.${v.style}`)}`, good: v.best.includes(lang) }))]
    : device.length
      ? [usual, ...device.map((d) => ({ id: d.uri, name: d.name, meta: d.lang, good: false }))]
      : [];
  const goodFor = t(lang, 'voice.good_for', { lang: t(lang, `voice.lang.${lang}`) });

  return (
    <div className="vsheet-back" onClick={onClose}>
      <div className="vsheet" role="dialog" aria-modal="true" aria-labelledby="vsheet-title" onClick={(e) => e.stopPropagation()}>
        <div className="vsheet-head">
          <Mitra mood="idle" />
          <h2 id="vsheet-title">{t(lang, 'voice.title')}</h2>
          <button className="vdone" onClick={onClose} autoFocus>{t(lang, 'voice.done')}</button>
        </div>
        <div className="vpace" role="radiogroup" aria-label={t(lang, 'voice.pace')}>
          <span>{t(lang, 'voice.pace')}</span>
          {PACES.map((p) => (
            <button key={p} role="radio" aria-checked={prefs.pace === p} className={`vchip ${prefs.pace === p ? 'on' : ''}`} onClick={() => setPace(p)}>
              {t(lang, `voice.pace.${p}`)}
            </button>
          ))}
        </div>
        {!server && <div className="vnote">{t(lang, 'voice.device')}</div>}
        {rows.length === 0 ? (
          <div className="vnote">{t(lang, 'voice.none')}</div>
        ) : (
          <ul className="vlist">
            {rows.map((r) => (
              <li key={r.id || 'usual'} className="vrow">
                <button className={`vpick ${chosen === r.id ? 'on' : ''}`} aria-pressed={chosen === r.id} onClick={() => choose(r.id)}>
                  <span className="vname">{r.name}</span>
                  {(r.meta || r.good) && (
                    <span className="vmeta">
                      {r.meta}
                      {r.good && <em>{goodFor}</em>}
                    </span>
                  )}
                </button>
                <button className="vhear" onClick={() => hear(r.id)} aria-label={`${t(lang, 'voice.sample')}: ${r.name}`}>
                  <PlayIcon />
                  <span>{t(lang, 'voice.sample')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
