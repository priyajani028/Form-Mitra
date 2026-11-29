'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import type { Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { qrPayload, skillOf } from '@/lib/engine';
import { useIdleWipe } from '@/components/useIdleWipe';
import { clearSpeechCache } from '@/lib/voice';
import PrintSheet from '@/components/PrintSheet';

const KEY = 'formmitra.session';

export default function PrintPage() {
  const router = useRouter();
  const [s, setS] = useState<Session | null>(null);
  const [qr, setQr] = useState('');

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return void router.replace('/');
      const sess = JSON.parse(raw) as Session;
      setS(sess);
      void QRCode.toDataURL(qrPayload(sess), { margin: 1, width: 180 }).then(setQr);
    } catch {
      router.replace('/');
    }
    const clear = () => {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
      // Spoken read-backs (names, numbers) held in memory go with the session.
      clearSpeechCache();
    };
    window.addEventListener('afterprint', clear);
    return () => window.removeEventListener('afterprint', clear);
  }, [router]);
  // Like the main screen, the sheet is wiped after five minutes without a touch.
  useIdleWipe(s !== null, () => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    clearSpeechCache();
    router.replace('/');
  });

  if (!s) return null;
  const sk = skillOf(s);
  if (!sk) return null;
  const lang = s.lang;

  const done = () => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    clearSpeechCache();
    router.replace('/');
  };

  return (
    <main className="app sheetpage">
      <PrintSheet s={s} sk={sk} qr={qr} />
      <div className="row noprint">
        <button className="btn brand" onClick={() => window.print()}>{t(lang, 'print.button')}</button>
        <button className="btn" onClick={done}>{t(lang, 'ui.restart')}</button>
      </div>
    </main>
  );
}
