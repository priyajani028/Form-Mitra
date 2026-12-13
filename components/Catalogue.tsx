'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { catalogueEntry, type CatalogueEntry } from '@/lib/skills';
import { catalogueView, categoryInHistory, searchCatalogue, withCategory } from '@/lib/catalogue';
import { Scene, reducedMotion } from './Motion';
import {
  BackIcon, CareIcon, CertificateIcon, ChevronRightIcon, DocIcon, DropIcon, GovernmentIcon, HouseIcon, RingsIcon, SearchIcon, ShopIcon,
} from './Icons';
import './Catalogue.css';

/** The icon a category names in skills/index.json. A name not listed here gets the plain paper. */
export const CATEGORY_ICONS: Record<string, (p: { size?: number }) => JSX.Element> = {
  certificate: CertificateIcon,
  house: HouseIcon,
  drop: DropIcon,
  shop: ShopIcon,
  rings: RingsIcon,
  care: CareIcon,
  government: GovernmentIcon,
};
const CategoryIcon = ({ name, size }: { name: string; size?: number }) => {
  const Icon = CATEGORY_ICONS[name] ?? DocIcon;
  return <Icon size={size} />;
};

/**
 * Every civic-centre form on the welcome screen, in two steps: first one card per category (icon, name, one line on what
 * it covers), then, on a tap, that category's forms, under its name, with a way back to all categories. Every category
 * opens its list, even one with a single form: a card always does the same thing, the list says exactly which form will
 * start (the category name often does not), and starting a form, with Mitra speaking, is a bigger step than looking.
 *
 * Typing in the search box shows the matching forms from every category, whatever view is open; clearing it returns to
 * that view. A tap on a form sends the same request speech would, so the engine decides what happens: the form starts
 * with its confirm question (an entry without a pack gets the office that handles it). Every form card looks the same:
 * its title and one line on what it is for; whether the form is ready is only read out to screen readers.
 * When a spoken request fitted several forms, they are shown first as chips.
 *
 * The open category lives in this component's state and is mirrored into one browser history entry (`pushState` with
 * no address), so the browser's Back button closes it instead of leaving the app. Not a hash: the address stays clean
 * (nothing to bookmark, nothing left in the bar when the next person comes), the page is not scrolled to an anchor, and
 * the `#forms` id the laptop hint scrolls to keeps its one meaning. A category left open in history when the list
 * appears again (after "start again", or a reload) is cleared, so the list always starts at the categories.
 */
export default function Catalogue({ id, lang, choices, onChoose }: { id?: string; lang: Lang; choices?: string[]; onChoose: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const openRef = useRef(open);
  /** Where focus goes once the view has changed: the open category's heading, or the card of the category just closed. */
  const focusTo = useRef<{ head: true } | { card: string } | null>(null);
  const root = useRef<HTMLElement>(null);
  const view = useMemo(() => catalogueView(q, open), [q, open]);
  const results = useMemo(() => searchCatalogue(q), [q]);
  const picks = (choices ?? []).map(catalogueEntry).filter((e): e is CatalogueEntry => !!e);
  const titleId = useId();
  const openId = useId();

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    if (categoryInHistory(window.history.state)) window.history.replaceState(withCategory(window.history.state, null), '');
    const onPop = (e: PopStateEvent) => {
      const next = categoryInHistory(e.state);
      const cur = openRef.current;
      if (next === cur) return;
      // Focus follows only when it was in the list (or nowhere), so Back never pulls the page to the list from elsewhere.
      const at = document.activeElement;
      if (!at || at === document.body || root.current?.contains(at)) focusTo.current = next ? { head: true } : cur ? { card: cur } : null;
      openRef.current = next;
      setOpen(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const target = focusTo.current;
    focusTo.current = null;
    const box = root.current;
    if (!target || !box) return;
    // In the live view only: the fading copy of the old one (Motion.tsx) holds the same classes.
    const el = box.querySelector<HTMLElement>(`.cat-views > .scene-live ${'head' in target ? '.cat-open-title' : `[data-cat="${CSS.escape(target.card)}"]`}`);
    if (!el) return;
    el.focus({ preventScroll: true });
    // The back button sits above the heading: bring both into view.
    const show = 'head' in target ? (el.closest<HTMLElement>('.cat-open-head') ?? el) : el;
    show.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [open]);

  const openCategory = (cat: string) => {
    focusTo.current = { head: true };
    openRef.current = cat;
    setOpen(cat);
    window.history.pushState(withCategory(window.history.state, cat), '');
  };
  const closeCategory = () => {
    if (!open) return;
    // Our history entry is on top: step back over it, and the popstate above closes the category.
    if (categoryInHistory(window.history.state) === open) {
      window.history.back();
      return;
    }
    focusTo.current = { card: open };
    openRef.current = null;
    setOpen(null);
  };

  const formCard = (e: CatalogueEntry) => (
    <button key={e.id} type="button" className="cat-item" onClick={() => onChoose(e.id)}>
      <span className="cat-name">{t(lang, e.titleKey)}</span>
      <span className="cat-desc">{t(lang, e.descriptionKey)}</span>
      <span className="cat-status">{t(lang, e.status === 'ready' ? 'catalogue.ready' : 'catalogue.not_ready')}</span>
    </button>
  );

  return (
    <section ref={root} id={id} className="catalogue" aria-labelledby={titleId}>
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
      {/* Shown on a tablet or laptop, where the forms have a screen of their own; a phone has no room for it (Catalogue.css). */}
      <h2 id={titleId} className="cat-title">{t(lang, 'catalogue.title')}</h2>
      <form
        className="cat-search"
        role="search"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (view.kind === 'search' && results.length === 1) onChoose(results[0].id);
        }}
      >
        <SearchIcon size={20} />
        <input type="search" value={q} onChange={(ev) => setQ(ev.target.value)} placeholder={t(lang, 'catalogue.search')} aria-label={t(lang, 'catalogue.search')} />
      </form>
      {/* How many forms a search found, read out by screen readers as the person types. */}
      <p className="cat-sr" role="status">{view.kind === 'search' ? t(lang, 'catalogue.found', { n: view.count }) : ''}</p>
      <Scene className="cat-views" k={view.kind === 'category' ? `category:${view.group.id}` : view.kind}>
        {view.kind === 'categories' && (
          <ul className="cat-cats">
            {view.groups.map((g) => (
              <li key={g.id}>
                <button type="button" className="cat-card" data-cat={g.id} onClick={() => openCategory(g.id)}>
                  <span className="cat-ic"><CategoryIcon name={g.icon} size={30} /></span>
                  <span className="cat-text">
                    <span className="cat-cname">{t(lang, g.titleKey)}</span>
                    <span className="cat-cdesc">{t(lang, g.descriptionKey)}</span>
                  </span>
                  <span className="cat-go"><ChevronRightIcon size={20} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {view.kind === 'category' && (
          <>
            <div className="cat-open-head">
              <button type="button" className="cat-back" onClick={closeCategory}>
                <BackIcon size={18} />
                <span>{t(lang, 'catalogue.all_categories')}</span>
              </button>
              <h3 id={openId} className="cat-open-title" tabIndex={-1}>
                <span className="cat-ic"><CategoryIcon name={view.group.icon} size={28} /></span>
                <span>{t(lang, view.group.titleKey)}</span>
              </h3>
            </div>
            <ul className="cat-forms" aria-labelledby={openId}>
              {view.group.entries.map((e) => <li key={e.id}>{formCard(e)}</li>)}
            </ul>
          </>
        )}
        {view.kind === 'search' &&
          (view.groups.length === 0 ? (
            <p className="cat-none">{t(lang, 'catalogue.none')}</p>
          ) : (
            // The forms found, under their categories' names; in columns wherever it is wide enough (Catalogue.css).
            <div className="cat-list">
              {view.groups.map((g) => (
                <div key={g.id} className="cat-group">
                  <h3>{t(lang, g.titleKey)}</h3>
                  {g.entries.map(formCard)}
                </div>
              ))}
            </div>
          ))}
      </Scene>
    </section>
  );
}
