import type { Mood, Session } from './types';
import { missingFields } from './engine';

/**
 * Pure helpers that turn the session into what the screen shows. Nothing here changes state:
 * that happens only in lib/engine.ts.
 */

/**
 * The pose Mitra shows. The engine says how the turn went (speaking, happy, confused...); the screen adds what
 * Mitra is doing: waving hello on the welcome step, pointing at the picture while it waits for a value,
 * asking while it speaks a question, thumbs up when something is confirmed.
 * `sayKey` is the line being spoken right now, if any.
 */
export function faceFor(mood: Mood, s: Session, sayKey?: string | null): Mood {
  if (mood === 'listening' || mood === 'thinking' || mood === 'confused') return mood;
  if (s.step === 'WELCOME') return 'hello';
  if (mood === 'happy' || mood === 'thumbs') return 'thumbs';
  if (s.step === 'PRINT') return 'thumbs';
  if (s.step === 'REVIEW') {
    if (sayKey === 'review.done') return 'thumbs';
    if (mood === 'idle') return missingFields(s).length ? 'idle' : 'thumbs';
    return 'pointing';
  }
  if (s.step === 'FIELDS' && s.awaiting === 'value' && !s.blocked) return 'pointing';
  if (mood === 'speaking' || mood === 'asking') return 'asking';
  return mood;
}
