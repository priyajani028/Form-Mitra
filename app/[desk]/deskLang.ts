import type { Lang } from '@/lib/types';

/** The counter screens' language, kept on this device (it is a setting, not personal data). English unless chosen. */
const KEY = 'formmitra.deskLang';

export function savedDeskLang(): Lang {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'gu' || v === 'hi' || v === 'en' ? v : 'en';
  } catch {
    return 'en';
  }
}

export function saveDeskLang(l: Lang): void {
  try {
    window.localStorage.setItem(KEY, l);
  } catch {
    /* storage blocked: English next time */
  }
}

const LOCALE: Record<Lang, string> = { en: 'en-IN', gu: 'gu-IN', hi: 'hi-IN' };

/** "10:42", or "8 Dec, 10:42" when it was not today. */
export function timeText(isoTime: string | null | undefined, lang: Lang, now = new Date()): string {
  if (!isoTime) return '';
  const d = new Date(isoTime);
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short' })}, ${time}`;
}
