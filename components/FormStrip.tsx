import type { Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { rowDisplay, skillOf } from '@/lib/engine';
import { CheckIcon } from './Icons';
import './FormStrip.css';

/**
 * "Your form": every field of the form, in order. A confirmed field gets a tick (it pops in when the person says yes)
 * and its value, the field being asked is highlighted, the rest wait empty. Render it outside the step's <Scene>
 * so that only the new tick moves when the next field starts.
 */
export default function FormStrip({ s }: { s: Session }) {
  const sk = skillOf(s);
  if (!sk) return null;
  const lang = s.lang;
  return (
    <section className="fstrip enter" aria-label={t(lang, 'ui.your_form')}>
      <h3 className="fs-title">{t(lang, 'ui.your_form')}</h3>
      <ol className="fs-items">
        {sk.fields.map((fl, i) => {
          const done = !!s.answers[fl.id]?.confirmed;
          const cur = s.step === 'FIELDS' && i === s.fieldIdx;
          const parts = done ? rowDisplay(s, fl).split(' · ') : [];
          const value = lang === 'en' ? parts[parts.length - 1] : parts[0];
          return (
            <li key={fl.id} className={`fs-item${done ? ' done' : ''}${cur ? ' cur' : ''}`} aria-current={cur ? 'step' : undefined}>
              <span className="fs-mark">{done && <span className="fs-tick"><CheckIcon size={13} /></span>}</span>
              <span className="fs-tx">
                <small>{t(lang, fl.labelKey)}</small>
                {value && <b>{value}</b>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
