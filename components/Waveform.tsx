/** Animated bars: lively while listening, calmer while Mitra speaks. Respects "reduce motion". */
export default function Waveform({ mode }: { mode: 'listening' | 'speaking' | 'idle' }) {
  return (
    <span className={`wave ${mode}`} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} style={{ animationDelay: `${i * 0.12}s` }} />
      ))}
    </span>
  );
}
