/**
 * Which voice and speed: the person's saved choice (getVoicePrefs, setVoicePrefs), and this device's own browser voices
 * for the voice sheet (browserVoices) and for speaking (pickVoice).
 */
import type { Lang } from '../types';
import { LOCALE } from '../i18n';
import { rankBrowserVoices, sanitizePrefs, type VoicePrefs } from '../voiceCatalog';

/** Saved per device (localStorage), not per session: it is a preference, not personal data. */
const PREFS_KEY = 'formmitra.voice';
/** The most browser voices the voice sheet lists for one language. */
const BROWSER_VOICES_SHOWN = 15;

let prefs: VoicePrefs | null = null;

export function getVoicePrefs(): VoicePrefs {
  if (prefs) return prefs;
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
  } catch {
    /* storage blocked or unreadable: defaults */
  }
  prefs = sanitizePrefs(raw);
  return prefs;
}

export function setVoicePrefs(next: VoicePrefs): VoicePrefs {
  prefs = sanitizePrefs(next);
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
  return prefs;
}

/** The chosen browser voice for a language if it is still installed, else the best one (natural or online first). */
export function pickVoice(lang: Lang, uri?: string): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const voices = speechSynthesis.getVoices();
  return (uri ? voices.find((v) => v.voiceURI === uri) : undefined) ?? rankBrowserVoices(voices, LOCALE[lang])[0] ?? null;
}

export function browserVoiceAvailable(lang: Lang): boolean {
  return pickVoice(lang) !== null;
}

export interface BrowserVoiceInfo {
  uri: string;
  name: string;
  lang: string;
}

/** This device's voices for a language, best first. Empty when the browser has none (or no speech synthesis). */
export function browserVoices(lang: Lang): BrowserVoiceInfo[] {
  if (typeof speechSynthesis === 'undefined') return [];
  return rankBrowserVoices(speechSynthesis.getVoices(), LOCALE[lang])
    .slice(0, BROWSER_VOICES_SHOWN)
    .map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang }));
}

/** Browsers load their voice list late; runs `fn` when it changes. Returns the unsubscribe. */
export function onBrowserVoicesChanged(fn: () => void): () => void {
  if (typeof speechSynthesis === 'undefined') return () => {};
  speechSynthesis.addEventListener('voiceschanged', fn);
  return () => speechSynthesis.removeEventListener('voiceschanged', fn);
}
