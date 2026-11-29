'use client';
import { useMemo, useState } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { catalogueEntry, officeKey, type CatalogueEntry } from '@/lib/skills';
import { groupCatalogue, searchCatalogue } from '@/lib/catalogue';
import { SearchIcon } from './Icons';

/**
 * Every civic-centre form on the welcome screen: grouped, searchable by typing, and tappable. A tap sends the same request
 * speech would, so the engine decides what happens: a ready form starts, a planned one gets the honest "not yet" line.
 * When a spoken request fitted several forms, they are shown first as chips.
 */
export default function Catalogue({ lang, choices, onChoose }: { lang: Lang; choices?: string[]; onChoose: (id: string) => void }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => searchCatalogue(q), [q]);
  const groups = groupCatalogue(results);
  const picks = (choices ?? []).map(catalogueEntry).filter((e): e is CatalogueEntry => !!e);
  return (
    <section className="catalogue" aria-label={t(lang, 'catalogue.title')}>
      {picks.length > 0 && (
        <div className="cat-pick" role="group" aria-label={t(lang, 'catalogue.pick_one')}>
          <div className="cat-pick-label">{t(lang, 'catalogue.pick_one')}</div>
          <div className="cat-pick-row">
            {picks.map((e) => (
              <button key={e.id} type="button" className="cat-chip" onClick={() => onChoose(e.id)}>{t(lang, e.titleKey)}</button>
            ))}
          </div>
        </div>
      )}
      <form
        className="cat-search"
        role="search"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (results.length === 1) onChoose(results[0].id);
        }}
      >
        <SearchIcon size={20} />
        <input type="search" value={q} onChange={(ev) => setQ(ev.target.value)} placeholder={t(lang, 'catalogue.search')} aria-label={t(lang, 'catalogue.search')} />
      </form>
      {groups.length === 0 ? (
        <p className="cat-none">{t(lang, 'catalogue.none')}</p>
      ) : (
        groups.map((g) => (
          <div key={g.id} className="cat-group">
            <h3>{t(lang, g.titleKey)}</h3>
            {g.entries.map((e) => (
              <button key={e.id} type="button" className={`cat-item ${e.status}`} onClick={() => onChoose(e.id)}>
                <span className="cat-name">{t(lang, e.titleKey)}</span>
                <span className="cat-desc">{t(lang, e.descriptionKey)}</span>
                <span className="cat-tags">
                  <span className={`cat-tag ${e.status}`}>{t(lang, e.status === 'ready' ? 'catalogue.ready' : 'catalogue.not_ready')}</span>
                  {e.office !== 'civic_centre' && <span className="cat-tag office">{t(lang, officeKey(e.office))}</span>}
                </span>
              </button>
            ))}
          </div>
        ))
      )}
    </section>
  );
}
