/**
 * The moving story: pinned, scrubbed GSAP timelines laid over the still story's own markup. The server markup is the
 * still story; this only runs where FULL_MQ matches (wide screen, motion allowed), and every change it makes is
 * reverted when that stops matching or the page leaves. Native scrolling only: the timelines follow the scroll bar.
 *
 * Entry point: startStory, which Landing.tsx calls once mounted. It loads GSAP, then storyStage builds the story
 * stage's one timeline, beat by beat (problemBeat to counterBeat), in story time: AT holds when each beat starts and CT
 * the counter beat's moments. The Story it returns lets Landing re-measure, scroll to a step, or stop.
 *
 * GSAP is loaded here and only here, by dynamic import, so it stays out of every other page (scripts/check-chunks.mjs).
 */
import { FULL_MQ, SAMPLE_TOKEN, STORY_STEPS, activeStepAt, stepScrollY, type StoryStep } from '@/lib/landing';
import { ART, type Box } from './art';

type Gsap = typeof import('gsap').gsap;
type Timeline = gsap.core.Timeline;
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

/**
 * The story stage's beats, in story time: the facts, she leaves the queue, the camera glides across the wide hall
 * while she walks to the stand, she arrives, the camera pushes in, the stand's tablet becomes the one in her hands,
 * from `steps` to `counter` the six steps share the time equally, and from `counter` to `end` her token flies to the
 * clerk and the desk finds it. The pin runs 0 → `end`; 1 is where the steps end.
 */
const AT = { leave: 0.18, glide: 0.24, arrive: 0.44, push: 0.49, zoom: 0.55, steps: 0.63, counter: 1, end: 1.3 } as const;
/** The counter beat's moments, after AT.counter: the card lifts, flies, lands; the window rises; the token is typed. */
const CT = { lift: 0.004, fly: 0.04, land: 0.14, desk: 0.13, copy: 0.15, type: 0.18, typed: 0.24, found: 0.245 } as const;
/** The stage's length in scroll beyond its own screen: 700% per unit of story time. */
const STAGE_LEN = `+=${Math.round(700 * AT.end)}%`;
/** The flying token card's width in CSS pixels (app/landing.css .lp-token-fly); it is scaled from there. */
const FLY_W = 160;
/** How far the token card lifts off the tablet before it flies, in CSS pixels. */
const LIFT = 36;
/** The wide hall's aspect (bg-hall-wide, 2400 × 992). */
const WIDE_AR = 2400 / 992;
/** The steps' words and controls: the text panel with the list, the result card, and Back / Next. */
const STEPS_UI = '.lp-how-text, .lp-step-card, .lp-step-nav';
/** For a tween that must not apply its start values when it is built, only once the scroll reaches it. */
const LATER = { immediateRender: false };

const STILL: Story = { refresh() {}, stop() {}, toStep: () => false };

/** Where this page was scrolled when it was left, kept in its own history entry (not in storage): a number only. */
const KEEP_Y = 'lpY';
/** Read as this module loads, before hydration: the router's first history write replaces the entry's state. */
const KEPT_Y: unknown = typeof window === 'undefined' ? undefined : window.history.state?.[KEEP_Y];
let restored = false;

/**
 * A reload (or Back) into the middle of the story: the browser puts the scroll back while the page is still the short
 * still story, before the pins exist, so it lands earlier. Once the stage is pinned, put back the position the page
 * was left at. Once per document, and only for a reload or a history move.
 */
function restoreScroll() {
  if (restored) return;
  restored = true;
  const y = KEPT_Y;
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (typeof y !== 'number' || !nav || (nav.type !== 'reload' && nav.type !== 'back_forward')) return;
  window.scrollTo(0, y);
}

/**
 * The history state to write for a scroll position: the router's own state with the position merged in, or null when
 * the entry is not the router's (no __NA mark: a plain #anchor entry). Next reloads the page on a move to any state
 * without the mark, so such an entry is left alone.
 */
export function nextScrollState(state: unknown, y: number): object | null {
  if (!state || typeof state !== 'object' || !(state as { __NA?: unknown }).__NA) return null;
  return { ...state, [KEEP_Y]: y };
}

/**
 * Keeps the scroll position in this history entry (merged into the router's own state, whose __NA mark makes the router
 * pass it straight through), once the scroll has rested: a write while the page unloads does not reach a reload.
 */
function keepScroll(): () => void {
  let timer = 0;
  const keep = () => {
    timer = 0;
    try {
      const next = nextScrollState(window.history.state, Math.round(window.scrollY));
      if (next) window.history.replaceState(next, '');
    } catch {
      // The position is not kept.
    }
  };
  const onScroll = () => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(keep, 400);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    window.removeEventListener('scroll', onScroll);
    if (timer) window.clearTimeout(timer);
  };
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
  // On a phone, or with reduced motion, GSAP is not even downloaded. It starts if the query begins to match (a
  // rotated tablet).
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
    // No GSAP (offline, or blocked): the still story is the page.
    return STILL;
  }
  if (opts.signal?.aborted) return STILL;

  let stage: Trigger | null = null;
  // The scroll position of step i's middle, from the live trigger's start and end, so a resize or a new language never
  // leaves it stale. The steps end where the counter beat begins (story time AT.counter of AT.end).
  const stepY = (t: Trigger, i: number) =>
    stepScrollY(t.start, t.start + ((t.end - t.start) * AT.counter) / AT.end, AT.steps, i, STORY_STEPS.length);
  const mm = gsap.matchMedia();
  mm.add(FULL_MQ, () => {
    root.dataset.mode = 'full';
    const played = storyStage(gsap, ScrollTrigger, root, opts.onStep);
    stage = played?.trigger ?? null;
    // When Tab reaches the steps' controls from before or after them (the hero, the footer), the story moves to that
    // step at once, so a keyboard lands on the steps' own frame, never on them laid over another scene.
    const steps = root.querySelector<HTMLElement>('#inhand');
    const onFocus = (e: FocusEvent) => {
      const t = stage;
      if (!t || !steps || steps.closest<HTMLElement>('.lp-stage')?.dataset.beat === 'steps') return;
      const rows = Array.from(steps.querySelectorAll('.lp-how-steps > li'));
      const row = (e.target as Element).closest('.lp-how-steps > li');
      const i = row ? rows.indexOf(row) : rows.findIndex((r) => r.getAttribute('data-active') === 'true');
      window.scrollTo({ top: stepY(t, Math.max(0, i)), behavior: 'instant' });
    };
    steps?.addEventListener('focusin', onFocus);
    return () => {
      steps?.removeEventListener('focusin', onFocus);
      played?.undo();
      root.dataset.mode = 'still';
      stage = null;
    };
  });
  const unkeep = keepScroll();
  let deepLinked = false;
  // Fonts change the text's size, and with it where every pin starts and ends. Once measured, a reload goes back to
  // where it was in the story.
  const fonts = document.fonts?.ready ?? Promise.resolve();
  fonts.then(() => {
    ScrollTrigger.refresh();
    if (stage) {
      requestAnimationFrame(() => {
        restoreScroll();
        // A deep link to the steps lands on the first step, not the stage top (a reload keeps its own place).
        if (!deepLinked && window.location.hash === '#inhand' && typeof KEPT_Y !== 'number') {
          deepLinked = true;
          api.toStep('need');
        }
      });
    }
  }).catch(() => {});

  const api: Story = {
    refresh() {
      ScrollTrigger.refresh();
    },
    stop() {
      unkeep();
      mm.revert();
      root.dataset.mode = 'still';
    },
    toStep(s) {
      if (!stage) return false;
      window.scrollTo({ top: stepY(stage, STORY_STEPS.indexOf(s)), behavior: 'smooth' });
      return true;
    },
  };
  return api;
}

// Text and controls are faded with opacity only (never visibility), so a screen reader still reads them and Tab
// still reaches them before the scroll does; art layers may use autoAlpha. A control that takes focus while faded
// shows itself (app/landing.css, :focus-within).

type Cam = { x: number; y: number; scale: number };

/**
 * The camera on the wide hall: the transform (origin top left) of a painting that covers the stage at scale 1, so the
 * point `p` (fractions of the painting) at zoom `k` lands on the stage point `v` (pixels). `clamp` keeps the painting
 * covering the stage (no cream gaps); the last zoom into the tablet does not need it.
 */
function aim(sw: number, sh: number, p: { x: number; y: number }, k: number, v: { x: number; y: number }, clamp = true): Cam {
  const w = Math.max(sw, sh * WIDE_AR) * k;
  const h = (w / k / WIDE_AR) * k;
  let x = v.x - p.x * w;
  let y = v.y - p.y * h;
  if (clamp) {
    x = Math.min(0, Math.max(sw - w, x));
    y = Math.min(0, Math.max(sh - h, y));
  }
  return { x, y, scale: k };
}

/** The centre of a box (percent, as in art.ts) as fractions. */
const mid = ([x, y, w, h]: Box) => ({ x: (x + w / 2) / 100, y: (y + h / 2) / 100 });

/** All of a scene's elements that match a selector. */
const q = (el: Element, s: string) => el.querySelectorAll(s);

/** The story stage's four scenes and the layers its beats move. */
type StageElements = {
  stage: HTMLElement; problem: HTMLElement; solution: HTMLElement; inhand: HTMLElement; counter: HTMLElement;
  /** The problem's and the solution's text panels. */
  pCopy: HTMLElement; sCopy: HTMLElement;
  /** Her walking pose in the queue, the wide hall and its camera frame, her walk across it, and the greeting. */
  pWalk: HTMLElement; wide: HTMLElement; frame: HTMLElement; hallWalk: HTMLElement; greet: HTMLElement;
  /** The screen of the tablet in her hands. */
  screen: HTMLElement;
  /** The clerk's room, the counter's text panel, the desk window, the token card at rest and in flight, and the
   * desk's search box. */
  cView: HTMLElement; cCopy: HTMLElement; desk: HTMLElement; rest: HTMLElement; fly: HTMLElement; typed: HTMLInputElement;
  /** The problem's three facts. */
  facts: HTMLElement[];
};

/** Finds the story stage's elements in the still story's markup; null if any is missing (the page then stays still). */
function findStage(root: HTMLElement): StageElements | null {
  const stage = root.querySelector<HTMLElement>('.lp-stage');
  const problem = root.querySelector<HTMLElement>('#problem');
  const solution = root.querySelector<HTMLElement>('#solution');
  const inhand = root.querySelector<HTMLElement>('#inhand');
  const counter = root.querySelector<HTMLElement>('#counter');
  if (!stage || !problem || !solution || !inhand || !counter) return null;
  const one = (el: Element, s: string) => el.querySelector<HTMLElement>(s);
  const pCopy = one(problem, '.lp-copy');
  const sCopy = one(solution, '.lp-copy');
  const pWalk = one(problem, '[data-layer="walk"]');
  const wide = one(solution, '[data-layer="wide"]');
  const frame = one(solution, '.lp-wide-frame');
  const hallWalk = one(solution, '[data-layer="hall-walk"]');
  const greet = one(solution, '.lp-caption');
  const screen = one(inhand, '[data-layer="screen"]');
  const cView = one(counter, '.lp-view');
  const cCopy = one(counter, '.lp-copy');
  const desk = one(counter, '[data-layer="desk"]');
  const rest = one(counter, '[data-layer="card"]');
  const fly = one(counter, '[data-layer="fly"]');
  const typed = counter.querySelector<HTMLInputElement>('[data-layer="typed"]');
  if (!pCopy || !sCopy || !pWalk || !wide || !frame || !hallWalk || !greet || !screen) return null;
  if (!cView || !cCopy || !desk || !rest || !fly || !typed) return null;
  const facts = Array.from(problem.querySelectorAll<HTMLElement>('.lp-steps li'));
  return { stage, problem, solution, inhand, counter, pCopy, sCopy, pWalk, wide, frame, hallWalk, greet, screen, cView, cCopy, desk, rest, fly, typed, facts };
}

/** Where things are on the stage, measured from the live layout. */
type StageGeometry = {
  /** The camera's four frames on the wide hall (cached until the next refresh). */
  cam: (i: number) => Cam;
  /** Tween values for camera frame i, measured when the tween starts and on every refresh. */
  camTo: (i: number) => { x: () => number; y: () => number; scale: () => number };
  /** Where the greeting goes: above and right of the stand's screen at the end of the glide. */
  greetAt: () => { left: number; top: number };
  /** The token card's centre and scale on the tablet's token screen, and resting in the clerk's hand. */
  onTablet: () => { x: number; y: number; k: number };
  inClerkHand: () => { x: number; y: number; k: number };
  /** Forgets the cached camera frames (on every refresh). */
  forget: () => void;
};

/** Measures the camera's frames, the greeting's place and the token card's two places, from the live layout. */
function measureStage({ stage, wide, pWalk, screen, greet, rest }: StageElements): StageGeometry {
  const size = () => ({ w: wide.clientWidth, h: wide.clientHeight });
  const cams = () => {
    const { w, h } = size();
    // Frame 0: on her in the queue, where her eye-level walking pose stood, so the dissolve keeps her in place.
    const at = rel(pWalk, stage);
    const c0 = aim(w, h, mid(ART['hall-queue-spot'].box), 2.2, { x: at.x + at.w / 2, y: at.y + at.h / 2 });
    // Frame 1: the end of the glide: the stand and the floor before it, well left of the words (the greeting fits between).
    const c1 = aim(w, h, { x: 0.64, y: 0.62 }, 1.35, { x: w * 0.3, y: h * 0.55 });
    // Frame 2: pushed in on her at the stand.
    const c2 = aim(w, h, { x: 0.648, y: 0.58 }, 3, { x: w * 0.32, y: h * 0.55 });
    // Frame 3: the stand's screen over the screen in her hands (same centre, same area).
    const to = rel(screen, stage);
    const [, , gw, gh] = ART['hall-stand'].box;
    const cover = Math.max(w, h * WIDE_AR);
    const k = Math.sqrt((to.w * to.h) / ((cover * gw) / 100 * ((cover / WIDE_AR) * gh) / 100));
    const c3 = aim(w, h, mid(ART['hall-stand'].box), k, { x: to.x + to.w / 2, y: to.y + to.h / 2 }, false);
    return [c0, c1, c2, c3];
  };
  let cached: Cam[] | null = null;
  const cam = (i: number) => (cached ??= cams())[i];
  const forget = () => { cached = null; };
  const greetAt = () => {
    const c = cam(1);
    const { w, h } = size();
    const cover = Math.max(w, h * WIDE_AR) * c.scale;
    const g = mid(ART['hall-stand'].box);
    return { left: c.x + g.x * cover + 18, top: c.y + g.y * (cover / WIDE_AR) - greet.offsetHeight - 22 };
  };
  // The card on the token screen is placed by its label and digits, measured from the screen's box, so it does not
  // matter which step the tablet shows when the pins are measured.
  const onTablet = () => {
    const s = rel(screen, stage);
    return { x: s.x + s.w * 0.5, y: s.y + s.w * 0.2, k: (s.w * 0.72) / FLY_W };
  };
  const inClerkHand = () => {
    const r = rel(rest, stage);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2, k: r.w / FLY_W };
  };
  const camTo = (i: number) => ({ x: () => cam(i).x, y: () => cam(i).y, scale: () => cam(i).scale });
  return { cam, camTo, greetAt, onTablet, inClerkHand, forget };
}

/** What every beat builds from: the stage's elements and their measurements. */
type Beat = StageElements & StageGeometry;

/** Problem: the hall greys and darkens around her and her label comes in; the facts follow the scroll (update). */
function problemBeat(tl: Timeline, { problem }: Beat) {
  tl.fromTo(q(problem, '[data-layer="spot"]'), { autoAlpha: 0 }, { autoAlpha: 0.45, duration: 0.04 }, 0)
    .fromTo(q(problem, '.lp-bg'), { filter: 'saturate(1) brightness(1)' }, { filter: 'saturate(.45) brightness(.9)', duration: 0.04 }, 0)
    .fromTo(q(problem, '.lp-caption'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.03, ease: 'power2.out' }, 0.03);
}

/**
 * Leave: the label and veil go, she turns (the queue cut-out gives way to her walking pose in place), and the eye-level
 * hall dissolves into the wide hall, zoomed in on her place at the end of the queue.
 */
function leaveBeat(tl: Timeline, { problem, pWalk, frame, wide, cam, camTo }: Beat) {
  tl.to(q(problem, '.lp-caption'), { opacity: 0, duration: 0.02 }, AT.leave)
    .to(q(problem, '[data-layer="spot"]'), { autoAlpha: 0, duration: 0.03 }, AT.leave)
    .to(q(problem, '.lp-bg'), { filter: 'saturate(1) brightness(1)', duration: 0.03 }, AT.leave)
    .fromTo(q(problem, '[data-layer="queue"]'), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.015 }, AT.leave + 0.015)
    .fromTo(pWalk, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.015 }, AT.leave + 0.015)
    // The camera holds its first frame from the start of the story, so the wide hall dissolves in already on her.
    .fromTo(frame, { x: () => cam(0).x, y: () => cam(0).y, scale: () => cam(0).scale }, { ...camTo(0), duration: 0.001 }, 0)
    .fromTo(wide, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.04, ease: 'power1.inOut' }, AT.leave + 0.025);
}

/**
 * Glide: the camera glides down and right across the painting while she walks the floor to the stand, only ever
 * toward it, keeping pace with the camera (same ease) and a little larger as she comes nearer. The solution's words
 * take the problem's place in the same panel.
 */
function glideBeat(tl: Timeline, { frame, hallWalk, pCopy, sCopy, camTo }: Beat) {
  tl.fromTo(frame, camTo(0), { ...camTo(1), duration: AT.arrive - AT.glide, ease: 'sine.inOut', ...LATER }, AT.glide)
    .fromTo(hallWalk, { xPercent: 0, yPercent: 0, scale: 1 }, {
      motionPath: { path: [{ xPercent: 0, yPercent: 0 }, { xPercent: 155, yPercent: 15 }, { xPercent: 301, yPercent: 42 }], curviness: 0.6 },
      scale: 1.1, duration: AT.arrive - AT.glide - 0.005, ease: 'sine.inOut',
    }, AT.glide)
    .fromTo(hallWalk.firstElementChild, { yPercent: 0 }, { yPercent: -1.2, duration: (AT.arrive - AT.glide) / 14, repeat: 13, yoyo: true, ease: 'sine.inOut' }, AT.glide)
    .to(pCopy, { opacity: 0, y: -12, duration: 0.025, ease: 'power1.in' }, AT.glide)
    .fromTo(sCopy, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.03, ease: 'power1.out' }, AT.glide + 0.03);
}

/** Arrive: she touches the tablet, and it lights and greets her. */
function arriveBeat(tl: Timeline, { solution, hallWalk, greet, greetAt }: Beat) {
  tl.to(hallWalk, { autoAlpha: 0, duration: 0.012 }, AT.arrive)
    .fromTo(q(solution, '[data-layer="hall-touch"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.012 }, AT.arrive)
    .fromTo(q(solution, '[data-layer="hall-glow"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.02 }, AT.arrive + 0.01)
    .set(greet, { left: () => greetAt().left, top: () => greetAt().top }, 0)
    .fromTo(greet, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.02, ease: 'power1.out' }, AT.arrive + 0.02);
}

/** Push: the camera pushes in on her at the stand; the greeting gives way as it moves. */
function pushBeat(tl: Timeline, { frame, greet, camTo }: Beat) {
  tl.fromTo(frame, camTo(1), { ...camTo(2), duration: AT.zoom - AT.push, ease: 'power1.inOut', ...LATER }, AT.push)
    .to(greet, { opacity: 0, duration: 0.015 }, AT.push);
}

/** Zoom: the stand's tablet grows until it is the screen in her hands, and the steps' words come in. */
function zoomBeat(tl: Timeline, { frame, sCopy, inhand, screen, camTo }: Beat) {
  tl.fromTo(frame, camTo(2), { ...camTo(3), duration: AT.steps - 0.02 - AT.zoom, ease: 'power2.in', ...LATER }, AT.zoom)
    .to(sCopy, { opacity: 0, y: -12, duration: 0.025, ease: 'power1.in' }, AT.zoom)
    .fromTo(q(inhand, '.lp-inhand-bg'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.02 }, AT.steps - 0.035)
    .fromTo(q(inhand, '[data-layer="hands"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.02 }, AT.steps - 0.035)
    .fromTo(screen, { opacity: 0 }, { opacity: 1, duration: 0.02 }, AT.steps - 0.035)
    .fromTo(q(inhand, STEPS_UI), { opacity: 0, y: 24 },
      { opacity: 1, y: 0, duration: 0.02, stagger: 0.005, ease: 'power2.out' }, AT.steps - 0.03);
}

/**
 * Counter: the token card lifts off the token screen and flies on a curve into the clerk's hand as his room comes in
 * (he looks up and smiles as it lands); the desk window rises in to his right, the token is typed into its search box
 * digit by digit (update), and its row lights. Same pin, so there is no scroll between the two.
 */
function counterBeat(tl: Timeline, { inhand, counter, cView, cCopy, desk, fly, onTablet, inClerkHand }: Beat) {
  const c = AT.counter;
  // The token card lifts off the token screen, and the steps' words give way.
  tl.fromTo(fly, { autoAlpha: 0, xPercent: -50, yPercent: -50, x: () => onTablet().x, y: () => onTablet().y, scale: () => onTablet().k },
    { autoAlpha: 1, duration: 0.004 }, c)
    .to(fly, { y: () => onTablet().y - LIFT, duration: CT.fly - CT.lift, ease: 'power1.out', ...LATER }, c + CT.lift)
    .to(q(inhand, STEPS_UI), { opacity: 0, duration: 0.03, ease: 'power1.in' }, c + 0.02)
    // The clerk's room comes in over the tablet while the card flies on a curve into his hand.
    .fromTo(cView, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.05, ease: 'power1.inOut' }, c + CT.fly)
    .to(fly, {
      motionPath: measured(() => {
        const a = onTablet();
        const b = inClerkHand();
        return { path: [{ x: a.x, y: a.y - LIFT }, { x: (a.x + b.x) / 2, y: Math.min(a.y - LIFT, b.y) - 80 }, { x: b.x, y: b.y }], curviness: 1 };
      }),
      scale: () => inClerkHand().k, duration: CT.land - CT.fly, ease: 'sine.inOut', ...LATER,
    }, c + CT.fly)
    // He looks up and smiles as it lands.
    .fromTo(q(counter, '[data-layer="clerk-look"]'), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.02 }, c + CT.land - 0.01)
    // The desk window rises in to his right. The copy panel covers the drawn blank monitor, so it comes in with the
    // room. The token is typed (update) and its row lights.
    .fromTo(desk, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.04, ease: 'power2.out' }, c + CT.desk)
    .fromTo(cCopy, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.03, ease: 'power2.out' }, c + CT.fly + 0.02)
    .fromTo(q(desk, '.lp-dw-hl'), { opacity: 0 }, { opacity: 1, duration: 0.012 }, c + CT.found)
    .fromTo(q(desk, '.lp-dw-detail'), { opacity: 0.3 }, { opacity: 1, duration: 0.02 }, c + CT.found);
}

/**
 * 2–5 · The story stage: one pin and one timeline over the problem, the solution, how it works and the counter. Its
 * beats, in order: problem, leave, glide, arrive, push, zoom, steps and counter. Each beat but steps adds its tweens
 * in its own function; in steps the scroll picks the step (update) and the list, dots, card and screen follow.
 */
function storyStage(gsap: Gsap, ST: typeof import('gsap/ScrollTrigger').ScrollTrigger, root: HTMLElement, onStep: (s: StoryStep) => void) {
  const found = findStage(root);
  if (!found) return null;
  const { stage, inhand, pCopy, sCopy, greet, hallWalk, fly, typed, facts } = found;
  const geometry = measureStage(found);
  ST.addEventListener('refreshInit', geometry.forget);

  let last: StoryStep | null = null;
  let shown = -1;
  const update = (p: number) => {
    const at = p * AT.end; // Story time.
    // The facts' data-active: React renders it (Problem.tsx, the still story's value); in the moving story this is its
    // one writer. It checks the DOM rather than a cache, so a React re-render (a new language) never leaves it stale.
    const f = activeStepAt(at / AT.leave, facts.length);
    facts.forEach((li, i) => { const v = String(i === f); if (li.getAttribute('data-active') !== v) li.setAttribute('data-active', v); });
    const s = STORY_STEPS[activeStepAt((at - AT.steps) / (AT.counter - AT.steps), STORY_STEPS.length)];
    if (s !== last) onStep((last = s));
    // The token is typed into the desk's search box one digit at a time (scrubbed, so it follows the scroll both ways).
    const n = Math.min(SAMPLE_TOKEN.length, Math.max(0, Math.floor(((at - AT.counter - CT.type) / (CT.typed - CT.type)) * SAMPLE_TOKEN.length)));
    if (n !== shown) typed.value = SAMPLE_TOKEN.slice(0, (shown = n));
    // A scene's controls take clicks only while it is on screen (the scenes are stacked on the stage).
    stage.dataset.beat = at >= AT.counter + CT.fly ? 'counter' : at >= AT.zoom + 0.05 ? 'steps' : 'story';
  };

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: stage, start: 'top top', end: STAGE_LEN, pin: true, scrub: true, invalidateOnRefresh: true,
      onUpdate: (self) => update(self.progress),
      onRefresh: (self) => update(self.progress),
    },
  });
  // The timeline's length is AT.end, so positions read as story time.
  tl.set({}, {}, AT.end);
  const beat: Beat = { ...found, ...geometry };
  problemBeat(tl, beat);
  leaveBeat(tl, beat);
  glideBeat(tl, beat);
  arriveBeat(tl, beat);
  pushBeat(tl, beat);
  zoomBeat(tl, beat);
  counterBeat(tl, beat);

  const trigger = tl.scrollTrigger ?? null;
  update(trigger?.progress ?? 0);
  return {
    trigger,
    undo() {
      ST.removeEventListener('refreshInit', geometry.forget);
      facts.forEach((li, i) => li.setAttribute('data-active', String(i === 0)));
      delete stage.dataset.beat;
      typed.value = SAMPLE_TOKEN;
      // The .to tweens can leave a resting opacity or transform behind once the context has reverted: clear them.
      requestAnimationFrame(() => {
        if (root.dataset.mode !== 'full') gsap.set([pCopy, sCopy, greet, hallWalk, fly, ...q(inhand, STEPS_UI)], { clearProps: 'opacity,visibility,transform,translate,rotate,scale' });
      });
    },
  };
}
