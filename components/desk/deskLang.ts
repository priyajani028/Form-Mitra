import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/types';
import { isLang } from '@/lib/i18n';

/**
 * The counter screens' language, kept on this device (it is a setting, not personal data). English unless chosen.
 * useDeskLang starts in English, so the server's HTML and the first render agree, and then switches to the saved one.
 */
const KEY = 'formmitra.deskLang';

export function savedDeskLang(): Lang {
  try {
    const v = window.localStorage.getItem(KEY);
    return isLang(v) ? v : 'en';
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

/** The screen's language and a picker that also saves the choice. */
export function useDeskLang(): [Lang, (l: Lang) => void] {
  const [lang, setLang] = useState<Lang>('en');
  useEffect(() => setLang(savedDeskLang()), []);
  const pickLang = (l: Lang) => {
    setLang(l);
    saveDeskLang(l);
  };
  return [lang, pickLang];
}
