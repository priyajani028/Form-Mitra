/**
 * The waveform the mic button shows while Mitra listens or speaks (components/start/Dock.tsx): five animated bars,
 * lively while listening and calmer while she speaks. They stand still when the device asks for reduced motion
 * (Waveform.css).
 */
import './Waveform.css';

export default function Waveform({ mode }: { mode: 'listening' | 'speaking' | 'idle' }) {
  return (
    <span className={`wave ${mode}`} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} style={{ animationDelay: `${i * 0.12}s` }} />
      ))}
    </span>
  );
}
