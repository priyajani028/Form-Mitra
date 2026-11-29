/**
 * Per-turn stage timings, to measure latency (design §7, gap 13): from the end of the person's speech to Mitra's first sound,
 * and which path each turn took (contract C4): `via` is fast (code, no model call), llm (the model's label was used) or local
 * (the offline rules decided a turn the model was needed for), with a `reason` code.
 * Holds numbers and short codes only: never text, audio or personal values.
 * One line per turn goes to the console in development; the last 20 are kept for the ?debug=1 overlay, and the paths are
 * counted for the whole page visit.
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

export type TurnVia = 'fast' | 'llm' | 'local';
export type AudioVia = 'clip' | 'server' | 'cache' | 'browser';

export interface Turn {
  /** When the app started on the text (heard or typed). */
  start: number;
  heard?: HeardTiming;
  /** Where the conversation was (lib/turn.ts stepCode): a code such as "gate" or "name", never a value. */
  step?: string;
  interpret?: number;
  via?: TurnVia;
  reason?: string;
  /** The first sound of the holding line ("Okay…") said while the model was still working. */
  hold?: number;
  holdVia?: AudioVia;
  audio?: number;
  audioVia?: AudioVia;
  done?: boolean;
}

export interface TurnRecord {
  at: number;
  input: 'server' | 'browser' | 'typed';
  step?: string;
  /** Silence waited after the last speech (server listening only). */
  waitMs?: number;
  sttMs?: number;
  interpretMs?: number;
  via?: TurnVia;
  reason?: string;
  /** From the end of speech (or the tap) to the holding line's first sound. */
  holdMs?: number;
  ttsFirstMs?: number;
  audioVia?: AudioVia;
  /** From the end of speech (or the tap) to the reply's first sound. */
  totalMs?: number;
}

export type PathCounts = Record<TurnVia, number>;

const span = (a?: number, b?: number): number | undefined => (a === undefined || b === undefined ? undefined : Math.max(0, Math.round(b - a)));

export function summarize(t: Turn, at = Date.now()): TurnRecord {
  const h = t.heard;
  const from = h ? (h.speechEnd ?? h.eos) : t.start;
  return {
    at,
    input: h ? h.via : 'typed',
    step: t.step,
    waitMs: h ? span(h.speechEnd, h.eos) : undefined,
    sttMs: h ? span(h.eos, h.stt) : undefined,
    interpretMs: span(t.start, t.interpret),
    via: t.via,
    reason: t.reason,
    holdMs: span(from, t.hold),
    ttsFirstMs: span(t.interpret, t.audio),
    audioVia: t.audioVia,
    totalMs: span(from, t.audio),
  };
}

const ms = (v?: number) => (v === undefined ? '–' : `${v}ms`);

/** `[turn] server step=name wait=1500ms stt=420ms interpret=1712ms(llm:name) hold=2100ms tts_first=610ms(cache) total=4242ms` */
export function formatTurn(r: TurnRecord): string {
  const parts = [`[turn] ${r.input}`];
  if (r.step) parts.push(`step=${r.step}`);
  if (r.waitMs !== undefined) parts.push(`wait=${ms(r.waitMs)}`);
  if (r.input !== 'typed') parts.push(`stt=${ms(r.sttMs)}`);
  parts.push(`interpret=${ms(r.interpretMs)}${r.via ? `(${r.via}${r.reason ? `:${r.reason}` : ''})` : ''}`);
  if (r.holdMs !== undefined) parts.push(`hold=${ms(r.holdMs)}`);
  parts.push(`tts_first=${ms(r.ttsFirstMs)}${r.audioVia ? `(${r.audioVia})` : ''}`);
  parts.push(`total=${ms(r.totalMs)}`);
  return parts.join(' ');
}

/** "fast 12 · llm 26 · local 2 (65% llm)" */
export function formatCounts(c: PathCounts): string {
  const n = c.fast + c.llm + c.local;
  return `fast ${c.fast} · llm ${c.llm} · local ${c.local}${n ? ` (${Math.round((c.llm / n) * 100)}% llm)` : ''}`;
}

export class TurnLog {
  private cur: Turn | null = null;
  private list: TurnRecord[] = [];
  private counts: PathCounts = { fast: 0, llm: 0, local: 0 };
  private subs = new Set<() => void>();
  private readonly now: () => number;
  private readonly log?: (line: string) => void;
  private readonly keep: number;

  constructor(opts: { now?: () => number; log?: (line: string) => void; keep?: number } = {}) {
    this.now = opts.now ?? (() => performance.now());
    this.log = opts.log;
    this.keep = opts.keep ?? 20;
  }

  /** A new turn: heard (with the listener's marks) or typed/tapped (no marks), at a step code. */
  begin(heard?: HeardTiming, step?: string): Turn {
    this.cur = { start: this.now(), heard, step };
    return this.cur;
  }

  current(): Turn | null {
    return this.cur;
  }

  /** The label is ready: which path the turn took, and why (codes only). */
  markInterpret(t: Turn, via: TurnVia, reason?: string): void {
    if (t.done || t.interpret !== undefined) return;
    t.interpret = this.now();
    t.via = via;
    t.reason = reason;
  }

  /** The holding line's first sound. Ignored once the reply has sounded or the turn is closed. */
  markHold(t: Turn | null, via: AudioVia): void {
    if (!t || t.done || t.hold !== undefined || t.audio !== undefined) return;
    t.hold = this.now();
    t.holdVia = via;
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
    if (r.via) this.counts = { ...this.counts, [r.via]: this.counts[r.via] + 1 };
    this.log?.(formatTurn(r));
    this.subs.forEach((fn) => fn());
  }

  recent(): TurnRecord[] {
    return [...this.list];
  }

  /** How many turns took each path since the page was opened. */
  totals(): PathCounts {
    return { ...this.counts };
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
