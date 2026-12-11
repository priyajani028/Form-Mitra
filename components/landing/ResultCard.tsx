const PATHS: Record<'heard' | 'ready' | 'check' | 'token', JSX.Element> = {
  heard: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  ready: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 13h5M10 17h5" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></>,
  token: <><path d="M4 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h16v-2a2 2 0 0 1 0-4v0a2 2 0 0 0 0-4V6H4z" /><path d="M14 6v12" strokeDasharray="2 2" /></>,
};

/** A white result card: one icon and one line, the way the real app shows what it heard and what it made. */
export default function ResultCard({ icon, text, tone = 'plain' }: { icon: 'heard' | 'ready' | 'check' | 'token'; text: string; tone?: 'plain' | 'good' }) {
  return (
    <div className={`lp-result${tone === 'good' ? ' lp-result-good' : ''}`}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {PATHS[icon]}
      </svg>
      <span>{text}</span>
    </div>
  );
}
