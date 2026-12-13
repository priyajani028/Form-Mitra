'use client';
import { useEffect, useState } from 'react';
import type { Health, Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { onServiceChange, servicesDown, type Service } from '@/lib/status';
import './ServiceNotes.css';

/**
 * What is not working on this screen, in one quiet notice: no internet, the microphone blocked (`extra`), a service whose key
 * is not set (from /api/health), or a service that is set but did not answer just now. `uses` lists the services this screen
 * needs, so a note shows only where that service is used. The app keeps working on the browser's own speech and simple
 * matching; the note says so. Nothing shows until /api/health has answered (`health` null), so nothing flashes.
 */
export default function ServiceNotes({ lang, uses, health, extra, full }: { lang: Lang; uses: Service[]; health: Health | null; extra?: string; full?: boolean }) {
  const [online, setOnline] = useState(true);
  const [down, setDown] = useState<Set<Service>>(() => new Set());
  useEffect(() => {
    const net = () => setOnline(navigator.onLine);
    net();
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    setDown(servicesDown());
    const off = onServiceChange(() => setDown(servicesDown()));
    return () => {
      window.removeEventListener('online', net);
      window.removeEventListener('offline', net);
      off();
    };
  }, []);

  const lines: string[] = [];
  if (!online) lines.push('status.offline');
  if (extra) lines.push(extra);
  if (health && online) {
    const noKey = (s: Service) => uses.includes(s) && !health[s];
    const speech = noKey('stt') || noKey('tts');
    if (speech && noKey('llm')) lines.push('status.key.all');
    else if (speech) lines.push(uses.includes('stt') ? 'status.key.speech' : 'status.key.voice');
    else if (noKey('llm')) lines.push('status.key.ai');
    for (const s of uses) if (health[s] && down.has(s)) lines.push(`status.down.${s}`);
  }
  if (!lines.length) return null;
  return (
    <div className="notice" role="status">
      {lines.map((k) =>
        k.startsWith('status.key.') ? (
          // A key not set: the full line (which keys to insert) only where there is room (`full`: the welcome on a wide
          // screen, by CSS); a one-line short version everywhere else, so it never crowds the form.
          <span key={k} className="nline">
            {full && <span className="nlong">{t(lang, k)}</span>}
            <span className={full ? 'nshort' : undefined}>{t(lang, `${k}.short`)}</span>
          </span>
        ) : (
          <span key={k} className="nline">{t(lang, k)}</span>
        ),
      )}
    </div>
  );
}
