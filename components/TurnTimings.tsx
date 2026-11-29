'use client';
import { useEffect, useState } from 'react';
import { turnLog, type TurnRecord } from '@/lib/turnlog';

/** Latency overlay for the last 20 turns, shown only with ?debug=1. Timings only, never what was said. */
export default function TurnTimings() {
  const [on, setOn] = useState(false);
  const [rows, setRows] = useState<TurnRecord[]>([]);

  useEffect(() => {
    try {
      setOn(new URLSearchParams(window.location.search).get('debug') === '1');
    } catch {
      /* no URL access: stay hidden */
    }
  }, []);

  useEffect(() => {
    if (!on) return;
    setRows(turnLog.recent());
    return turnLog.subscribe(() => setRows(turnLog.recent()));
  }, [on]);

  if (!on) return null;
  const ms = (v?: number) => (v === undefined ? '–' : String(v));
  return (
    <div className="turnlog" aria-hidden="true">
      <table>
        <thead>
          <tr><th>in</th><th>wait</th><th>stt</th><th>int</th><th>tts₁</th><th>total</th></tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={6}>no turns yet</td></tr>
          ) : (
            [...rows].reverse().map((r, i) => (
              <tr key={`${r.at}-${i}`}>
                <td>{r.input[0]}</td>
                <td>{ms(r.waitMs)}</td>
                <td>{ms(r.sttMs)}</td>
                <td>{ms(r.interpretMs)}{r.interpretVia === 'llm' ? '*' : ''}</td>
                <td>{ms(r.ttsFirstMs)}{r.audioVia ? ` ${r.audioVia[0]}` : ''}</td>
                <td><b>{ms(r.totalMs)}</b></td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
