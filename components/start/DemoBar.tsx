'use client';
/**
 * Demo mode's bar on /start (lib/demo.ts), just above the dock: where the story is, the line the citizen says next, Next
 * (which sends that line like typed text) and the way out. Next cuts Mitra off if she is still speaking; it waits only
 * while a line is being worked on, so a line is never sent against a session about to change.
 */
import type { Lang, Phase } from '@/lib/types';
import type { DemoRun } from '@/lib/demo';
import { t } from '@/lib/i18n';
import { ChevronRightIcon, XIcon } from '@/components/Icons';
import './DemoBar.css';

export function DemoBar({ lang, run, idx, phase, onNext, onExit }: {
  lang: Lang;
  run: DemoRun;
  /** The next line's place in the story. */
  idx: number;
  phase: Phase;
  onNext: () => void;
  onExit: () => void;
}) {
  const total = run.lines.length;
  const done = idx >= total;
  const busy = phase === 'processing';
  return (
    <div className="demobar" role="region" aria-label={t(lang, 'demo.label')}>
      <div className="demobar-text">
        <span className="demobar-tag">{t(lang, 'demo.label')} · {t(lang, 'demo.step', { n: Math.min(idx + 1, total), total })}</span>
        <span className="demobar-line" lang={run.lang}>
          {done ? t(lang, 'demo.done') : <>{t(lang, 'demo.says')} <q>{run.lines[idx]}</q></>}
        </span>
      </div>
      {!done && (
        <button type="button" className="demobar-next" onClick={onNext} disabled={busy} aria-label={t(lang, 'demo.next')}>
          {t(lang, 'demo.next')} <ChevronRightIcon size={18} />
        </button>
      )}
      <button type="button" className="demobar-x" onClick={onExit} aria-label={t(lang, 'demo.exit')}><XIcon size={16} /></button>
    </div>
  );
}
