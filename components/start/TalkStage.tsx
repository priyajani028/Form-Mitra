'use client';
/**
 * The conversation's header on /start: Mitra and her speech bubble (with a button to hear it again), and the chip with
 * what was heard. The cards scroll below it.
 */
import type { Mood } from '@/lib/types';
import Mitra from '@/components/Mitra';
import { Scene } from '@/components/Motion';
import { MicIcon, SpeakerIcon } from '@/components/Icons';

export function TalkStage({ face, talking, line, heard, onRepeat }: {
  face: Mood;
  /** Mitra is speaking: the bubble's speaker button pulses. */
  talking: boolean;
  line: string;
  /** What was heard, or '' (not shown at the review). */
  heard: string;
  onRepeat: () => void;
}) {
  return (
    <div className="talk">
      <div className="stage">
        <Mitra mood={face} />
        <div className={`bubble${talking ? ' talking' : ''}`} aria-live="polite">
          <button className="spk" onClick={onRepeat} aria-label="Repeat"><SpeakerIcon size={18} /></button>
          <Scene kind="text" k={line}><span>{line}</span></Scene>
        </div>
      </div>

      {heard && (
        <div className="heardchip"><MicIcon size={14} /> {heard}</div>
      )}
    </div>
  );
}
