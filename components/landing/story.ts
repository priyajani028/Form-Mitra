/**
 * The moving story: pinned, scrubbed GSAP timelines laid over the still story's own markup. The server markup is the
 * still story; this only runs where FULL_MQ matches (wide screen, motion allowed), and every change it makes is
 * reverted when that stops matching or the page leaves. Native scrolling only: the timelines follow the scroll bar.
 *
 * GSAP is loaded here and only here, by dynamic import, so it stays out of every other page (scripts/check-chunks.mjs).
 */
import { FULL_MQ, STORY_STEPS, stepAt, type StoryStep } from '../../lib/landing';
import { ART, type Box } from './art';

type Gsap = typeof import('gsap').gsap;
type Trigger = import('gsap/ScrollTrigger').ScrollTrigger;
type Rect = { x: number; y: number; w: number; h: number };

export type Story = {
  /** Re-measure every scene (after the text or the fonts change). */
  refresh(): void;
  /** Undo everything: no pins, no inline styles, still mode. */
  stop(): void;
  /** Scroll to a step of the tablet in her hands; false when the story is still (the caller sets the step itself). */
  toStep(s: StoryStep): boolean;
};

/** Share of the in-hand scene spent zooming into the tablet; the four steps share the rest. */
const ZOOM = 0.2;

const STILL: Story = { refresh() {}, stop() {}, toStep: () => false };

/** A box inside an element's rect, the box in percent of the rect (as in art.ts). */
function inBox(r: Rect, [x, y, w, h]: Box): Rect {
  return { x: r.x + (r.w * x) / 100, y: r.y + (r.h * y) / 100, w: (r.w * w) / 100, h: (r.h * h) / 100 };
}

/** A motion path measured when the tween starts and again on every refresh (GSAP calls function values; its types
 * only allow them for plain numbers). */
function measured(f: () => { path: { x: number; y: number }[]; curviness: number }) {
  return f as unknown as gsap.TweenVars['motionPath'];
}

/** Where an element is, relative to another (used within one pinned scene, so scrolling cancels out). */
function rel(el: Element, base: Element): Rect {
  const a = el.getBoundingClientRect();
  const b = base.getBoundingClientRect();
  return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
}

/**
 * Starts the moving story on the landing page's <main>. `signal` cancels a start still loading GSAP (the page left,
 * or React's development double mount), so two stories never share one page.
 */
export async function startStory(root: HTMLElement, opts: { onStep: (s: StoryStep) => void; signal?: AbortSignal }): Promise<Story> {
  root.dataset.mode = 'still';
  // a phone, or reduced motion: GSAP is not even downloaded; it starts if the query begins to match (a rotated tablet)
  const mq = window.matchMedia(FULL_MQ);
  if (!mq.matches) {
    let later: Story | null = null;
    const onChange = () => {
      if (!mq.matches) return;
      mq.removeEventListener('change', onChange);
      if (opts.signal?.aborted) return;
      startStory(root, opts).then((s) => { if (opts.signal?.aborted) s.stop(); else later = s; }, () => {});
    };
    mq.addEventListener('change', onChange);
    opts.signal?.addEventListener('abort', () => mq.removeEventListener('change', onChange), { once: true });
    return {
      refresh() { later?.refresh(); },
      stop() { mq.removeEventListener('change', onChange); later?.stop(); later = null; },
      toStep: (s) => later?.toStep(s) ?? false,
    };
  }
  let gsap: Gsap;
  let ScrollTrigger: typeof import('gsap/ScrollTrigger').ScrollTrigger;
  try {
    const [g, st, mp] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger'), import('gsap/MotionPathPlugin')]);
    gsap = g.gsap;
    ScrollTrigger = st.ScrollTrigger;
    gsap.registerPlugin(ScrollTrigger, mp.MotionPathPlugin);
  } catch {
    return STILL; // no GSAP (offline, blocked): the still story is the page
  }
  if (opts.signal?.aborted) return STILL;

  let inhand: Trigger | null = null;
  let typing: gsap.core.Timeline | null = null;
  const mm = gsap.matchMedia();
  mm.add(FULL_MQ, () => {
    root.dataset.mode = 'full';
    typing = hero(gsap, root);
    problem(gsap, root);
    solution(gsap, root);
    inhand = inHand(gsap, root, opts.onStep);
    counter(gsap, root);
    proof(gsap, root);
    return () => {
      root.dataset.mode = 'still';
      inhand = null;
      typing = null;
    };
  });
  // fonts change the text's size, and with it where every pin starts and ends
  document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => {});

  return {
    refresh() {
      typing?.progress(1); // a new language: show its greeting whole
      ScrollTrigger.refresh();
    },
    stop() {
      mm.revert();
      root.dataset.mode = 'still';
    },
    toStep(s) {
      if (!inhand) return false;
      const at = ZOOM + ((1 - ZOOM) * (STORY_STEPS.indexOf(s) + 0.5)) / STORY_STEPS.length;
      window.scrollTo({ top: inhand.start + (inhand.end - inhand.start) * at, behavior: 'smooth' });
      return true;
    },
  };
}

// Text and controls are faded with opacity only (never visibility), so a screen reader still reads them and Tab
// still reaches them before the scroll does; art layers may use autoAlpha. A control that takes focus while faded
// shows itself (app/landing.css, :focus-within).

/** A pinned, scrubbed timeline over one scene; its length in scroll is `end` (e.g. '+=150%'). Runs 0 → 1. */
function pinned(gsap: Gsap, scene: Element, end: string, extra?: ScrollTrigger.Vars) {
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger: scene, start: 'top top', end, pin: true, scrub: true, invalidateOnRefresh: true, ...extra },
  });
  tl.set({}, {}, 1); // fix the length at 1, so positions below read as shares of the scene
  return tl;
}

/** 1 · Hero: the tablet's greeting types in once, on load (not scrubbed). */
function hero(gsap: Gsap, root: HTMLElement): gsap.core.Timeline | null {
  const greet = root.querySelector<HTMLElement>('#hero [data-layer="greet"]');
  const type = root.querySelector<HTMLElement>('#hero [data-layer="type"]');
  if (!greet || !type) return null;
  // whole letters (a Gujarati or Hindi letter is several code points), so a half-typed word still shapes
  const text = greet.textContent ?? '';
  const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const letters = seg ? Array.from(seg.segment(text), (s) => s.segment) : Array.from(text);
  const typed = document.createElement('b');
  const rest = document.createElement('i');
  const shown = { n: 0 };
  const draw = () => {
    const n = Math.round(shown.n);
    typed.textContent = letters.slice(0, n).join('');
    rest.textContent = letters.slice(n).join('');
  };
  const done = () => {
    type.replaceChildren();
    gsap.set(greet, { clearProps: 'opacity' });
  };
  const tl = gsap.timeline({ delay: 0.5, onComplete: done });
  tl.call(() => { type.replaceChildren(typed, rest); draw(); gsap.set(greet, { opacity: 0 }); }, [], 0)
    .to(shown, { n: letters.length, duration: Math.min(2.2, letters.length * 0.045), ease: 'none', onUpdate: draw });
  return tl;
}

/** 2 · Problem: the hall darkens and fades to grey around her, a label names her, the facts come in one by one. */
function problem(gsap: Gsap, root: HTMLElement) {
  const scene = root.querySelector('#problem');
  if (!scene) return;
  const q = (s: string) => scene.querySelectorAll(s);
  const tl = pinned(gsap, scene, '+=150%');
  tl.fromTo(q('[data-layer="spot"]'), { autoAlpha: 0 }, { autoAlpha: 0.45, duration: 0.3 }, 0)
    .fromTo(q('.lp-bg'), { filter: 'saturate(1) brightness(1)' }, { filter: 'saturate(.45) brightness(.9)', duration: 0.3 }, 0)
    .fromTo(q('.lp-caption'), { opacity: 0, y: 18, scale: 0.92 }, { opacity: 1, y: 0, scale: 1, duration: 0.1, ease: 'back.out(2)' }, 0.22);
  q('.lp-facts li').forEach((li, i) => {
    tl.fromTo(li, { opacity: 0, x: 60 }, { opacity: 1, x: 0, duration: 0.12, ease: 'power2.out' }, 0.38 + i * 0.16);
  });
}

/**
 * 2 → 3 · Solution, pinned on the solution scene: in the hall she turns (walking pose) and walks out to the right;
 * the hall gives way to the booth; she walks in from the left along a path to the stand, touches the tablet, and it
 * lights up and greets her.
 */
function solution(gsap: Gsap, root: HTMLElement) {
  const scene = root.querySelector('#solution');
  if (!scene) return;
  const one = (s: string) => scene.querySelector(s);
  const [walkOut, walkIn] = [one('[data-layer="walk-out"]'), one('[data-layer="walk-in"]')];
  if (!walkOut || !walkIn) return;
  const tl = pinned(gsap, scene, '+=120%');
  // she leaves the queue
  tl.fromTo(one('[data-layer="hall-spot"]'), { autoAlpha: 0.45 }, { autoAlpha: 0, duration: 0.3 }, 0)
    .fromTo(one('[data-layer="queue"]'), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.04 }, 0.02)
    .fromTo(walkOut, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.04 }, 0.02)
    .fromTo(walkOut, { xPercent: 0 }, { xPercent: 640, duration: 0.34, ease: 'power1.in' }, 0.05)
    .fromTo(walkOut.firstElementChild, { yPercent: 0 }, { yPercent: -1.5, duration: 0.034, repeat: 9, yoyo: true, ease: 'sine.inOut' }, 0.05)
    // the scene changes to the booth
    .fromTo(one('[data-layer="hall"]'), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.1 }, 0.36)
    .fromTo(one('[data-layer="at-tablet"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.04 }, 0.8)
    .fromTo(one('[data-layer="glow"]'), { autoAlpha: 0, scale: 0.3 }, { autoAlpha: 1, scale: 1, duration: 0.07, ease: 'back.out(3)' }, 0.84)
    .fromTo(one('.lp-caption'), { opacity: 0, y: 16, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.08, ease: 'back.out(2)' }, 0.9)
    // she walks in from the left: nearer (lower, bigger) at first, curving up to the stand
    .fromTo(walkIn, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.03 }, 0.44)
    .fromTo(walkIn, { scale: 1.14 }, { scale: 1, duration: 0.36 }, 0.44)
    .to(walkIn, {
      motionPath: { path: [{ xPercent: -390, yPercent: 9 }, { xPercent: -190, yPercent: 8 }, { xPercent: 0, yPercent: 0 }], curviness: 1.3 },
      duration: 0.36, ease: 'power1.out',
    }, 0.44)
    .fromTo(walkIn.firstElementChild, { yPercent: 0 }, { yPercent: -1.5, duration: 0.036, repeat: 9, yoyo: true, ease: 'sine.inOut' }, 0.44)
    .to(walkIn, { autoAlpha: 0, duration: 0.04 }, 0.8);
}

/**
 * 4 · In her hands: the camera zooms into the booth tablet until it is the screen in her hands; then the scroll steps
 * the app through its four screens (onStep), and the captions follow.
 */
function inHand(gsap: Gsap, root: HTMLElement, onStep: (s: StoryStep) => void): Trigger | null {
  const scene = root.querySelector<HTMLElement>('#inhand');
  const zoom = scene?.querySelector<HTMLElement>('[data-layer="zoom"]');
  const frame = zoom?.querySelector<HTMLElement>('.lp-zoom-frame');
  const screen = scene?.querySelector<HTMLElement>('[data-layer="screen"]');
  if (!scene || !zoom || !frame || !screen) return null;
  // the zoom that lays the booth tablet over the screen in her hands; offset* ignore the zoom's own transform
  const fit = () => {
    const f = { x: frame.offsetLeft - frame.offsetWidth / 2, y: frame.offsetTop - frame.offsetHeight / 2, w: frame.offsetWidth, h: frame.offsetHeight };
    const from = inBox(f, ART['booth-tablet'].box);
    const to = rel(screen, scene);
    const k = to.w / from.w;
    return { k, x: to.x + to.w / 2 - k * (from.x + from.w / 2), y: to.y + to.h / 2 - k * (from.y + from.h / 2) };
  };
  let last: StoryStep | null = null;
  const tl = pinned(gsap, scene, '+=300%', {
    onUpdate: (self) => {
      const s = stepAt((self.progress - ZOOM) / (1 - ZOOM));
      if (s !== last) onStep((last = s));
    },
  });
  const ui = scene.querySelectorAll('.lp-inhand-head, .lp-step > h3, .lp-step-say, .lp-step-nav');
  tl.fromTo(zoom, { x: 0, y: 0, scale: 1 }, { x: () => fit().x, y: () => fit().y, scale: () => fit().k, duration: 0.15, ease: 'power3.in' }, 0)
    .fromTo(zoom, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.05 }, 0.11)
    .fromTo(scene.querySelector('[data-layer="hands"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.05 }, 0.11)
    .fromTo(screen, { opacity: 0 }, { opacity: 1, duration: 0.05 }, 0.11)
    .fromTo(ui, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.05, stagger: 0.01, ease: 'power2.out' }, 0.15);
  return tl.scrollTrigger ?? null;
}

/**
 * 5–6 · At the counter: the token lifts off her tablet as a paper slip and flies on a curve to the clerk's monitor,
 * which lights up with the desk and 4821 on top; it ends in his hand as he looks up and smiles.
 */
function counter(gsap: Gsap, root: HTMLElement) {
  const scene = root.querySelector<HTMLElement>('#counter');
  const fly = scene?.querySelector<HTMLElement>('[data-layer="fly"]');
  const frame = scene?.querySelector<HTMLElement>('.lp-frame');
  const monitor = scene?.querySelector<HTMLElement>('[data-layer="monitor"]');
  const holdScreen = root.querySelector<HTMLElement>('#inhand [data-layer="screen"]');
  const inhand = root.querySelector<HTMLElement>('#inhand');
  if (!scene || !fly || !frame || !monitor || !holdScreen || !inhand) return;
  // centres and sizes in the counter scene; the start is where the token sat on her tablet when that scene was pinned
  const slip = () => inBox(rel(frame, scene), ART['counter-slip'].box);
  const at = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const start = () => {
    const s = rel(holdScreen, inhand);
    return { x: s.x + s.w / 2, y: s.y + s.h * 0.32, k: (s.w * 0.62) / slip().w };
  };
  const mon = () => at(rel(monitor, scene));
  const hand = () => at(slip());
  const tl = pinned(gsap, scene, '+=150%');
  tl.fromTo(fly,
    { autoAlpha: 0, xPercent: -50, yPercent: -50, x: () => start().x, y: () => start().y, scale: () => start().k, rotation: 0,
      width: () => slip().w, height: () => slip().h },
    { autoAlpha: 1, y: () => start().y - 40, duration: 0.1, ease: 'power2.out' }, 0)
    // a curve over and down onto the monitor, shrinking as it goes
    .to(fly, {
      motionPath: measured(() => {
        const a = start();
        const m = mon();
        return { path: [{ x: a.x, y: a.y - 40 }, { x: (a.x + m.x) / 2, y: Math.min(a.y, m.y) - 120 }, { x: m.x, y: m.y }], curviness: 1.2 };
      }),
      scale: 1.6, rotation: -6, duration: 0.3, ease: 'power1.inOut',
    }, 0.1)
    .fromTo(monitor, { opacity: 0 }, { opacity: 1, duration: 0.06 }, 0.36)
    .fromTo(monitor.querySelectorAll('.lp-desk-list li[aria-current], .lp-desk-box, .lp-desk-title'),
      { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.06, stagger: 0.02, ease: 'back.out(2)' }, 0.42)
    // then into his hand, where it lies over the slip he is holding
    .to(fly, {
      motionPath: measured(() => {
        const m = mon();
        const h = hand();
        return { path: [{ x: m.x, y: m.y }, { x: (m.x + h.x) / 2, y: Math.min(m.y, h.y) - 60 }, { x: h.x, y: h.y }], curviness: 1 };
      }),
      scale: 1, rotation: 8, duration: 0.24, ease: 'power1.inOut',
    }, 0.5)
    .fromTo(scene.querySelector('[data-layer="clerk-look"]'), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.08 }, 0.68)
    .fromTo(scene.querySelector('[data-layer="slip"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.01 }, 0.74)
    .to(fly, { autoAlpha: 0, duration: 0.01 }, 0.74);
}

/** 7 · Proof: each card rises in once as it comes into view (not scrubbed). */
function proof(gsap: Gsap, root: HTMLElement) {
  root.querySelectorAll('#proof .lp-card').forEach((card, i) => {
    gsap.from(card, { opacity: 0, y: 40, duration: 0.6, delay: i * 0.08, ease: 'power2.out', scrollTrigger: { trigger: card, start: 'top 88%', once: true } });
  });
}
