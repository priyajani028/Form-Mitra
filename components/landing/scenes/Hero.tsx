import type { CSSProperties } from 'react';
import { t, tl } from '@/lib/i18n';
import { startHref } from '@/lib/landing';
import type { Lang } from '@/lib/types';
import { ART, place } from '../art';
import { ArtImg, Frame } from '../Frame';
import { MicIcon } from '../icons';
import ResultCard from '../ResultCard';

/** 1 · Hero: the promise and both doors; Mitra, palm open toward a big tablet showing a short demo conversation. */

/**
 * The hero tablet's demo conversation, looped by CSS (app/landing.css, .lp-loop-*): the greeting appears word by word,
 * the mic listens, what Mitra heard slides in, then her reply; a pause, and again. Every line stays in the markup
 * (only opacity and position move); with reduced motion it rests on the heard-and-reply frame.
 */
function HeroTablet({ lang }: { lang: Lang }) {
  const words = t(lang, 'landing.hero_tablet_greet').split(' ');
  return (
    <div className="lp-tab lp-tab-loop">
      <div className="lp-loop-a">
        <p className="lp-tab-mitra lp-loop-greet">
          {words.map((w, i) => (
            <span key={i} style={{ '--i': i } as CSSProperties}>{i < words.length - 1 ? `${w} ` : w}</span>
          ))}
        </p>
        <span className="lp-mic lp-loop-mic" aria-hidden="true">
          <MicIcon />
        </span>
      </div>
      <div className="lp-loop-b">
        <p className="lp-tab-heard lp-loop-heard">{t(lang, 'landing.hero_heard')}</p>
        <p className="lp-tab-mitra lp-loop-reply">{t(lang, 'landing.hero_reply')}</p>
      </div>
    </div>
  );
}

export default function Hero({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy">
        <h1 id="hero-title">{t(lang, 'landing.hero_title')}</h1>
        <p className="lp-lead">{t(lang, 'landing.hero_lead')}</p>
        <ul className="lp-points">
          {tl(lang, 'landing.hero_points').map((p) => <li key={p}>{p}</li>)}
        </ul>
        <div className="lp-ctas">
          <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.nav_start')}</a>
          <a className="lp-btn lp-btn-2" href="/desk-demo">{t(lang, 'landing.nav_staff')}</a>
        </div>
      </div>
      <Frame
        bg="bg-hero" eager sizes="(min-width: 900px) 118vw, 170vw" className="lp-art"
        label={t(lang, 'landing.art_alt_hero')}
        layers={<ArtImg name={ART['hero-mitra'].src} eager sizes="(min-width: 900px) 30vw, 70vw" className="lp-layer lp-bob" style={place(ART['hero-mitra'].box)} />}
      >
        <div className="lp-layer lp-hero-tablet" style={place(ART['hero-tablet'].box)}>
          <div className="lp-device-wrap">
            <div className="lp-device">
              <HeroTablet lang={lang} />
            </div>
            <div className="lp-hero-cards">
              <div className="lp-card-a" aria-hidden="true"><ResultCard icon="heard" text={t(lang, 'landing.hero_card_heard')} /></div>
              <div className="lp-card-b"><ResultCard icon="ready" tone="good" text={t(lang, 'landing.hero_card_ready')} /></div>
            </div>
          </div>
        </div>
      </Frame>
    </>
  );
}
