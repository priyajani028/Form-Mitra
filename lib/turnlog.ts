/**
 * Per-turn stage timings, to measure latency (design §7, gap 13): from the end of the person's speech to Mitra's first sound.
 * Holds numbers and short labels only: never text, audio or personal values.
 * One line per turn goes to the console in development; the last 20 are kept for the ?debug=1 overlay.
 */

/** performance.now() marks from the listener. */
export interface HeardTiming {
  /** Last moment the microphone heard speech (server listening only). */
  speechEnd?: number;
  /** When the turn was closed: the silence wait ran out, or the recogniser said the speech ended. */
  eos: number;
  /** When the text was ready. */
  stt: number;
  via: 'server' | 'browser';
}

export type InterpretVia = 'local' | 'llm';
export type AudioVia = 'clip' | 'server' | 'cache' | 'browser';

export interface Turn {
  /** When the app started on the text (heard or typed). */
  start: number;
  heard?: HeardTiming;
  interpret?: number;
  interpretVia?: InterpretVia;
  audio?: number;
  audioVia?: AudioVia;
  done?: boolean;
}

export interface TurnRecord {
  at: number;
  input: 'server' | 'browser' | 'typed';
  /** Silence waited after the last speech (server listening only). */
  waitMs?: number;
  sttMs?: number;
  interpretMs?: number;
  interpretVia?: InterpretVia;
  ttsFirstMs?: number;
  audioVia?: AudioVia;
  totalMs?: number;
}

const span = (a?: number, b?: number): number | undefined => (a === undefined || b === undefined ? undefined : Math.max(0, Math.round(b - a)));

export function summarize(t: Turn, at = Date.now()): TurnRecord {
  const h = t.heard;
  return {
    at,
    input: h ? h.via : 'typed',
    waitMs: h ? span(h.speechEnd, h.eos) : undefined,
    sttMs: h ? span(h.eos, h.stt) : undefined,
    interpretMs: span(t.start, t.interpret),
    interpretVia: t.interpretVia,
    ttsFirstMs: span(t.interpret, t.audio),
    audioVia: t.audioVia,
    totalMs: span(h ? (h.speechEnd ?? h.eos) : t.start, t.audio),
  };
}

const ms = (v?: number) => (v === undefined ? '–' : `${v}ms`);

/** `[turn] server wait=800ms stt=420ms interpret=3ms(local) tts_first=610ms(server) total=1833ms` */
export function formatTurn(r: TurnRecord): string {
  const parts = [`[turn] ${r.input}`];
  if (r.waitMs !== undefined) parts.push(`wait=${ms(r.waitMs)}`);
  if (r.input !== 'typed') parts.push(`stt=${ms(r.sttMs)}`);
  parts.push(`interpret=${ms(r.interpretMs)}${r.interpretVia ? `(${r.interpretVia})` : ''}`);
  parts.push(`tts_first=${ms(r.ttsFirstMs)}${r.audioVia ? `(${r.audioVia})` : ''}`);
  parts.push(`total=${ms(r.totalMs)}`);
  return parts.join(' ');
}

export class TurnLog {
  private cur: Turn | null = null;
  private list: TurnRecord[] = [];
  private subs = new Set<() => void>();
  private readonly now: () => number;
  private readonly log?: (line: string) => void;
  private readonly keep: number;

  constructor(opts: { now?: () => number; log?: (line: string) => void; keep?: number } = {}) {
    this.now = opts.now ?? (() => performance.now());
    this.log = opts.log;
    this.keep = opts.keep ?? 20;
  }

  /** A new turn: heard (with the listener's marks) or typed/tapped (no marks). */
  begin(heard?: HeardTiming): Turn {
    this.cur = { start: this.now(), heard };
    return this.cur;
  }

  current(): Turn | null {
    return this.cur;
  }

  markInterpret(t: Turn, via: InterpretVia): void {
    if (t.done || t.interpret !== undefined) return;
    t.interpret = this.now();
    t.interpretVia = via;
  }

  /** The first sound of the reply. Ignored unless the turn was interpreted and has no sound yet. */
  markAudio(t: Turn | null, via: AudioVia): void {
    if (!t || t.done || t.interpret === undefined || t.audio !== undefined) return;
    t.audio = this.now();
    t.audioVia = via;
    this.settle(t);
  }

  /** Records the turn once (with or without a first sound). Turns that were never interpreted are dropped. */
  settle(t: Turn | null): void {
    if (!t || t.done || t.interpret === undefined) return;
    t.done = true;
    const r = summarize(t);
    this.list = [...this.list, r].slice(-this.keep);
    this.log?.(formatTurn(r));
    this.subs.forEach((fn) => fn());
  }

  recent(): TurnRecord[] {
    return [...this.list];
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  }
}

/** The app's turn log. Logs to the console only in development. */
export const turnLog = new TurnLog({ log: process.env.NODE_ENV === 'development' ? (line) => console.info(line) : undefined });
