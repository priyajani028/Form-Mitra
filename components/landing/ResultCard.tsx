import { ResultIcon, type ResultIconName } from './icons';

/** A white result card: one icon and one line, the way the real app shows what it heard and what it made. */
export default function ResultCard({ icon, text, tone = 'plain' }: { icon: ResultIconName; text: string; tone?: 'plain' | 'good' }) {
  return (
    <div className={`lp-result${tone === 'good' ? ' lp-result-good' : ''}`}>
      <ResultIcon name={icon} />
      <span>{text}</span>
    </div>
  );
}
