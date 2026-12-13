import { useEffect, useRef, useState } from 'react';
import { t } from '../../../lib/i18n';
import { startHref } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import { ArtImg, Frame } from '../Frame';
import HeroInk from '../ink/HeroInk';
import { InkSlot } from '../ink/kit';

/** Where the footer's links go. The pitch deck is not served by the app, so it opens from the repository. */
const LINKS = [
  { key: 'landing.footer_video', href: 'https://youtu.be/jXG3mmYQz1Q' },
  { key: 'landing.footer_deck', href: 'https://github.com/priyajani028/Form-Mitra-2/blob/main/docs/Form-Mitra-Pitch-Deck.pdf' },
  { key: 'landing.footer_code', href: 'https://github.com/priyajani028/Form-Mitra-2' },
] as const;

const POP_ID = 'lp-flipbook-pop';

/** The round flipbook button: a tap shows that the flipbook is coming; Escape or a tap elsewhere closes it. */
function Flipbook({ lang }: { lang: Lang }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div className="lp-flip" ref={wrap}>
      <button
        ref={button} type="button" className="lp-flip-btn" aria-label={t(lang, 'landing.flipbook')}
        aria-expanded={open} aria-controls={POP_ID} onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Zm0 0v13" />
        </svg>
      </button>
      <p id={POP_ID} className="lp-flip-pop" role="status" hidden={!open}>
        {open ? t(lang, 'landing.flipbook_soon') : null}
      </p>
    </div>
  );
}

/** The brand in its three scripts, repeated: one half of the marquee band (the band holds two, for a seamless loop). */
const BRAND = [['en', 'Form Mitra'], ['gu', 'ફોર્મ મિત્ર'], ['hi', 'फ़ॉर्म मित्र']] as const;
function MarqueeHalf() {
  return (
    <span className="lp-marquee-half">
      {[0, 1].flatMap((n) => BRAND.map(([l, name]) => <span key={`${n}${l}`} lang={l}>{name}<i> · </i></span>))}
    </span>
  );
}

/**
 * The band. Its Gujarati and Devanagari names take their Anek fonts only once the band is within a screen of the
 * window (`data-near`, app/landing.css), so the first screen still loads only its own language's Anek font.
 */
function Marquee() {
  const band = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = band.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      el.dataset.near = 'true';
      io.disconnect();
    }, { rootMargin: '100% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div className="lp-marquee" aria-hidden="true" ref={band}>
      <div className="lp-marquee-track"><MarqueeHalf /><MarqueeHalf /></div>
    </div>
  );
}

/**
 * 8 · Footer: the building at sunset, Mitra waving, a last Start a form, the links and the flipbook button; under it a
 * large outlined band with the name scrolling by (decoration: the real name is in the bar and the art's label).
 */
export default function Footer({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy">
        <h2 id="footer-title">{t(lang, 'landing.footer_title')}</h2>
        <div className="lp-ctas">
          <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.nav_start')}</a>
          <Flipbook lang={lang} />
        </div>
        <ul className="lp-links">
          {LINKS.map((l) => <li key={l.key}><a href={l.href}>{t(lang, l.key)}</a></li>)}
        </ul>
        <p className="lp-dummy">{t(lang, 'landing.footer_dummy')}</p>
      </div>
      <Frame
        bg="bg-footer" sizes="(min-width: 900px) 118vw, 170vw" className="lp-art"
        backdrop={<InkSlot className="lp-bg" fallback={<ArtImg name="bg-footer" sizes="(min-width: 900px) 118vw, 170vw" className="lp-bg" />}><HeroInk variant="footer" /></InkSlot>}
        label={t(lang, 'landing.art_alt_footer')}
        layers={<ArtImg name={ART['footer-mitra'].src} sizes="(min-width: 900px) 24vw, 60vw" className="lp-layer lp-bob" style={place(ART['footer-mitra'].box)} />}
      />
      <Marquee />
    </>
  );
}
