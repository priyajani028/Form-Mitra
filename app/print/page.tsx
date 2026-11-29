'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import type { Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { checklist, qrPayload, rowDisplay, skillOf } from '@/lib/engine';
import { useIdleWipe } from '@/components/useIdleWipe';
import { clearSpeechCache } from '@/lib/voice';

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
      <div className="sheet">
        <div className="wm">{sk.print.watermark}</div>
        <div className="qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR" width={150} height={150} />}
          <div>{t(lang, 'print.qr')}</div>
        </div>
        <h1>{t(lang, sk.print.titleKey)}</h1>
        <div>{t(lang, 'print.service')}: <b>{t(lang, sk.titleKey)}</b></div>
        <div style={{ color: '#a00', fontWeight: 700, fontSize: 14 }}>{t(lang, 'print.sample')}</div>
        <table>
          <tbody>
            {sk.fields.map((f) => (
              <tr key={f.id}>
                <td>{t(lang, f.labelKey)}</td>
                <td>{rowDisplay(s, f) || t(lang, 'print.empty')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>{t(lang, 'print.checklist')}</h3>
        <ul>
          {checklist(s).map((c) => (
            <li key={c.id}>{c.have ? '☑' : '☐'} {t(lang, c.labelKey)} {c.have ? '' : `(${t(lang, 'print.missing')})`}</li>
          ))}
        </ul>
        <div>{t(lang, 'declaration')}</div>
        <div className="note">{t(lang, 'print.note')} {t(lang, 'ui.sample_note')}</div>
      </div>
      <div className="row noprint">
        <button className="btn brand" onClick={() => window.print()}>{t(lang, 'print.button')}</button>
        <button className="btn" onClick={done}>{t(lang, 'ui.restart')}</button>
      </div>
    </main>
  );
}
