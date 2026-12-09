import type { ReactNode } from 'react';

/** Small building blocks shared by the screens. Colours and sizes come from the tokens in globals.css. */

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function RoundButton({
  tone = 'plain', label, showLabel = false, onClick, children,
}: { tone?: 'plain' | 'yes' | 'no'; label: string; showLabel?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <>
      <button className={`round ${tone === 'plain' ? '' : tone}`} onClick={onClick} aria-label={label}>{children}</button>
      {showLabel ? label : null}
    </>
  );
}

export function PillButton({ children, onClick, disabled, type = 'button' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit' }) {
  return <button className="pill" type={type} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function Chip({ children, miss }: { children: ReactNode; miss?: boolean }) {
  return <span className={miss ? 'c miss' : 'c'}>{children}</span>;
}
