'use client';
import { useId, useMemo, useState } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { catalogueEntry, type CatalogueEntry } from '@/lib/skills';
import { groupCatalogue, searchCatalogue } from '@/lib/catalogue';
import { SearchIcon } from './Icons';

/**
 * Every civic-centre form on the welcome screen: grouped, searchable by typing, and tappable. A tap sends the same request
 * speech would, so the engine decides what happens: a ready form starts, a planned one gets the honest "not yet" line
 * (and the office that handles it). Every card looks the same: its title and one line on what it is for; whether the
 * form is ready is only read out to screen readers.
 * When a spoken request fitted several forms, they are shown first as chips.
 */
export default function Catalogue({ lang, choices, onChoose }: { lang: Lang; choices?: string[]; onChoose: (id: string) => void }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => searchCatalogue(q), [q]);
  const groups = groupCatalogue(results);
  const picks = (choices ?? []).map(catalogueEntry).filter((e): e is CatalogueEntry => !!e);
  const titleId = useId();
  return (
    <section className="catalogue" aria-labelledby={titleId}>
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
      {/* Shown on a tablet or laptop, where the forms sit beside Mitra; a phone has no room for it (globals.css). */}
      <h2 id={titleId} className="cat-title">{t(lang, 'catalogue.title')}</h2>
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
        // On a laptop only this part scrolls, so the title and the search box stay in view; the list itself goes into columns.
        <div className="cat-scroll">
          <div className="cat-list">
            {groups.map((g) => (
              <div key={g.id} className="cat-group">
                <h3>{t(lang, g.titleKey)}</h3>
                {g.entries.map((e) => (
                  <button key={e.id} type="button" className="cat-item" onClick={() => onChoose(e.id)}>
                    <span className="cat-name">{t(lang, e.titleKey)}</span>
                    <span className="cat-desc">{t(lang, e.descriptionKey)}</span>
                    <span className="cat-status">{t(lang, e.status === 'ready' ? 'catalogue.ready' : 'catalogue.not_ready')}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
