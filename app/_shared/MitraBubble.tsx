import type { Mood } from '@/lib/types';
import Mitra from '@/components/Mitra';
import { SpeakerIcon } from '@/components/Icons';

/**
 * Mitra at the side of the end screens (the token page and the print page), with her speech bubble: the line she said
 * last, and a button that says it again. `talking` marks the bubble while she speaks; with `live`, a screen reader reads
 * each new line.
 */
export default function MitraBubble({
  mood,
  talking,
  text,
  againLabel,
  onAgain,
  live = false,
}: {
  mood: Mood;
  talking: boolean;
  text: string;
  againLabel: string;
  onAgain: () => void;
  live?: boolean;
}) {
  return (
    <div className="pp-stage">
      <Mitra mood={mood} />
      <div className={`bubble${talking ? ' talking' : ''}`} aria-live={live ? 'polite' : undefined}>
        <button type="button" className="spk" onClick={onAgain} aria-label={againLabel}><SpeakerIcon size={18} /></button>
        <span>{text}</span>
      </div>
    </div>
  );
}
