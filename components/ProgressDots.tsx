import type { CSSProperties } from 'react';
import type { Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { progress, skillOf } from '@/lib/engine';
import { stageIndex, stagesOf } from '@/lib/screen';

/**
 * One dot per stage: request, rules, papers, each field, review, print. Done dots are amber, the current one grows
 * into a navy pill with a soft ping, and new dots pop in (for example the fields, once the form is chosen).
 */
export default function ProgressDots({ s }: { s: Session }) {
  const p = progress(s);
  const stages = stagesOf(skillOf(s));
  const cur = stageIndex(s);
  return (
    <div
      className="dots"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={p.total}
      aria-valuenow={p.n}
      aria-valuetext={stages[cur] ? t(s.lang, stages[cur].labelKey) : undefined}
      aria-label={t(s.lang, 'ui.progress', { n: p.n, total: p.total })}
    >
      {stages.map((st, i) => (
        <i key={st.id} className={`dot ${st.kind}${i < cur ? ' done' : i === cur ? ' cur' : ''}`} style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  );
}
