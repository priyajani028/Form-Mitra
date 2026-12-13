'use client';
import { useEffect, useState } from 'react';
import { formatCounts, turnLog, type PathCounts, type TurnRecord } from '@/lib/turnlog';
import './TurnTimings.css';

/**
 * Latency overlay for the last 20 turns, shown only with ?debug=1: where each turn was (a step code), the path it took
 * (fast = code, llm = the model, local = the offline rules when the model was needed) with its reason code, and the timings.
 * The first line counts the paths since the page was opened. Codes and numbers only, never what was said.
 */
export default function TurnTimings() {
  const [on, setOn] = useState(false);
  const [rows, setRows] = useState<TurnRecord[]>([]);
  const [totals, setTotals] = useState<PathCounts>({ fast: 0, llm: 0, local: 0 });

  useEffect(() => {
    try {
      setOn(new URLSearchParams(window.location.search).get('debug') === '1');
    } catch {
      /* no URL access: stay hidden */
    }
  }, []);

  useEffect(() => {
    if (!on) return;
    const read = () => {
      setRows(turnLog.recent());
      setTotals(turnLog.totals());
    };
    read();
    return turnLog.subscribe(read);
  }, [on]);

  if (!on) return null;
  const ms = (v?: number) => (v === undefined ? '–' : String(v));
  return (
    <div className="turnlog" aria-hidden="true">
      <div className="turnlog-sum">{formatCounts(totals)}</div>
      <table>
        <thead>
          <tr><th>in</th><th>step</th><th>path</th><th>wait</th><th>stt</th><th>int</th><th>hold</th><th>tts₁</th><th>total</th></tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={9}>no turns yet</td></tr>
          ) : (
            [...rows].reverse().map((r, i) => (
              <tr key={`${r.at}-${i}`}>
                <td>{r.input[0]}</td>
                <td className="tl-code">{r.step ?? '–'}</td>
                <td className={`tl-code tl-${r.via ?? 'none'}`}>{r.via ?? '–'}{r.reason ? `:${r.reason}` : ''}</td>
                <td>{ms(r.waitMs)}</td>
                <td>{ms(r.sttMs)}</td>
                <td>{ms(r.interpretMs)}</td>
                <td>{ms(r.holdMs)}</td>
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
