'use client';
/**
 * The paper tiles of the papers step: each paper's own picture, or what is brought in its place.
 *
 * A tap on a tile marks the paper missing (or back); the "?" in its corner, a separate button, opens the paper's panel.
 * A paper covered by something brought in its place (Session.alts, said or tapped in the panel) shows that paper instead:
 * its picture and name, "instead of {paper}" under it, and the tick, so the list reads what the person will bring. A tap on
 * it is "I don't have this after all" (toggleDoc): the paper goes back to missing, showing itself with its cross. Its "?"
 * opens the form's own paper, where the one brought instead is marked as chosen.
 */
import type { Session, Skill } from '@/lib/types';
import { t } from '@/lib/i18n';
import { getPicture, pictureOf } from '@/lib/pictures';
import { inline, kindLabel, mustHave, mustTag, paperStates } from '@/lib/papers';
import { paperKind } from '@/lib/skills';
import { CheckIcon, XIcon } from './Icons';
import { DocPicture } from './DocPicture';
import './paper-swap.css';
import './paper-need.css';

export function PaperTiles({ skill, s, onToggle, onInfo }: { skill: Skill; s: Session; onToggle: (id: string) => void; onInfo?: (id: string) => void }) {
  const states = paperStates(skill, s);
  return (
    <div className="card">
      <div className="docs" style={{ gridTemplateColumns: `repeat(${Math.min(skill.documents.length, 3)}, 1fr)` }}>
        {skill.documents.map((d, i) => {
          const focus = s.docMode === 'each' && s.docIdx === i;
          const state = s.docs[d.id];
          const name = t(s.lang, d.labelKey);
          const alt = states[i]?.status === 'alt' ? paperKind(states[i].alt) : null;
          const pic = alt ? getPicture(alt.picture) : pictureOf(skill.documents, d.id);
          return (
            <div key={d.id} className="docslot">
              <button type="button" className={`doc ${focus ? 'focus' : ''}${alt ? ' swapped' : ''}`} data-paper={d.id} onClick={() => onToggle(d.id)} aria-pressed={state === true}>
                <div className="docbox">
                  <DocPicture key={pic.id} pic={pic} />
                  {state === true && <span className="badge ok"><CheckIcon size={14} /></span>}
                  {state === false && <span className="badge no"><XIcon size={14} /></span>}
                </div>
                <span>{alt ? kindLabel(s.lang, alt.id) : name}</span>
                {alt && <small className="doc-instead">{t(s.lang, 'ui.doc_instead', { doc: inline(s.lang, name) })}</small>}
                {/* A paper the form cannot be done without (its questions read from it), while it is not there. */}
                {state !== true && mustHave(skill, d) && <small className="doc-must">{mustTag(s.lang, d)}</small>}
              </button>
              {onInfo && (
                <button type="button" className="docinfo" data-paper-info={d.id} aria-label={t(s.lang, 'ui.paper_info', { doc: inline(s.lang, name) })} onClick={() => onInfo(d.id)}>
                  <span className="docinfo-mark" aria-hidden="true">?</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="dochint">{t(s.lang, 'ui.doc_hint')}</div>
    </div>
  );
}
