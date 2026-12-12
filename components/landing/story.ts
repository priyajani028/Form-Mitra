/**
 * The moving story: pinned, scrubbed GSAP timelines laid over the still story's own markup. The server markup is the
 * still story; this only runs where FULL_MQ matches (wide screen, motion allowed), and every change it makes is
 * reverted when that stops matching or the page leaves. Native scrolling only: the timelines follow the scroll bar.
 *
 * GSAP is loaded here and only here, by dynamic import, so it stays out of every other page (scripts/check-chunks.mjs).
 */
import { FULL_MQ, STORY_STEPS, activeStepAt, stepScrollY, type StoryStep } from '../../lib/landing';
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

/**
 * The story stage's beats, as shares of its one pin (0 → 1): the facts, she leaves the queue, the camera glides
 * across the wide hall while she walks to the stand, she arrives, the camera pushes in, the stand's tablet becomes
 * the one in her hands, and from `steps` on the six steps share the rest equally.
 */
const AT = { leave: 0.18, glide: 0.24, arrive: 0.44, push: 0.49, zoom: 0.55, steps: 0.63 } as const;
/** The stage's length in scroll, beyond its own screen. */
const STAGE_LEN = '+=700%';
/** The wide hall's aspect (bg-hall-wide, 2400 × 992). */
const WIDE_AR = 2400 / 992;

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

  let stage: Trigger | null = null;
  const mm = gsap.matchMedia();
  mm.add(FULL_MQ, () => {
    root.dataset.mode = 'full';
    const played = storyStage(gsap, ScrollTrigger, root, opts.onStep);
    stage = played?.trigger ?? null;
    counter(gsap, root);
    proof(gsap, root);
    return () => {
      played?.undo();
      root.dataset.mode = 'still';
      stage = null;
    };
  });
  // fonts change the text's size, and with it where every pin starts and ends
  document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => {});

  return {
    refresh() {
      ScrollTrigger.refresh();
    },
    stop() {
      mm.revert();
      root.dataset.mode = 'still';
    },
    toStep(s) {
      if (!stage) return false;
      // the live trigger's start and end, so a resize or a new language never leaves the position stale
      window.scrollTo({ top: stepScrollY(stage.start, stage.end, AT.steps, STORY_STEPS.indexOf(s), STORY_STEPS.length), behavior: 'smooth' });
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

/**
 * 2–4 · The story stage, one pin over the problem, the solution and how it works:
 *   problem: the facts become active one by one and the spotlight veil comes up;
 *   leave:   she turns (the queue cut-out gives way to her walking pose in place) and the eye-level hall dissolves into
 *            the wide hall, zoomed in on her place at the end of the queue;
 *   glide:   the camera glides down and right across the painting while she walks to the tablet stand, only ever
 *            toward it; the solution's words take the problem's place in the same panel;
 *   arrive:  she touches the tablet, it lights and greets her; then the camera pushes in on the stand;
 *   zoom:    the stand's tablet grows into the tablet in her hands;
 *   steps:   six equal parts: the scroll picks the step (onStep), the list, dots, card and screen follow.
 */
function storyStage(gsap: Gsap, ST: typeof import('gsap/ScrollTrigger').ScrollTrigger, root: HTMLElement, onStep: (s: StoryStep) => void) {
  const stage = root.querySelector<HTMLElement>('.lp-stage');
  const problem = root.querySelector<HTMLElement>('#problem');
  const solution = root.querySelector<HTMLElement>('#solution');
  const inhand = root.querySelector<HTMLElement>('#inhand');
  if (!stage || !problem || !solution || !inhand) return null;
  const one = (el: Element, s: string) => el.querySelector<HTMLElement>(s);
  const pCopy = one(problem, '.lp-copy');
  const sCopy = one(solution, '.lp-copy');
  const pWalk = one(problem, '[data-layer="walk"]');
  const wide = one(solution, '[data-layer="wide"]');
  const frame = one(solution, '.lp-wide-frame');
  const hallWalk = one(solution, '[data-layer="hall-walk"]');
  const greet = one(solution, '.lp-caption');
  const screen = one(inhand, '[data-layer="screen"]');
  if (!pCopy || !sCopy || !pWalk || !wide || !frame || !hallWalk || !greet || !screen) return null;
  const facts = Array.from(problem.querySelectorAll<HTMLElement>('.lp-steps li'));

  // the camera's four frames, measured on every refresh
  const size = () => ({ w: wide.clientWidth, h: wide.clientHeight });
  const cams = () => {
    const { w, h } = size();
    // 1 · on her in the queue, where her eye-level walking pose stood, so the dissolve keeps her in place
    const at = rel(pWalk, stage);
    const c0 = aim(w, h, mid(ART['hall-queue-spot'].box), 2.2, { x: at.x + at.w / 2, y: at.y + at.h / 2 });
    // 2 · the end of the glide: the stand and the floor before it, well left of the words (the greeting fits between)
    const c1 = aim(w, h, { x: 0.64, y: 0.62 }, 1.35, { x: w * 0.3, y: h * 0.55 });
    // 3 · pushed in on her at the stand
    const c2 = aim(w, h, { x: 0.648, y: 0.58 }, 3, { x: w * 0.32, y: h * 0.55 });
    // 4 · the stand's screen over the screen in her hands (same centre, same area)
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
  ST.addEventListener('refreshInit', forget);
  // where the stand's screen is on the stage at the end of the glide: the greeting sits above and right of it
  const greetAt = () => {
    const c = cam(1);
    const { w, h } = size();
    const cover = Math.max(w, h * WIDE_AR) * c.scale;
    const g = mid(ART['hall-stand'].box);
    return { left: c.x + g.x * cover + 18, top: c.y + g.y * (cover / WIDE_AR) - greet.offsetHeight - 22 };
  };

  let fact = -1;
  let last: StoryStep | null = null;
  const update = (p: number) => {
    const f = activeStepAt(p / AT.leave, facts.length);
    if (f !== fact) facts.forEach((li, i) => li.setAttribute('data-active', String(i === (fact = f))));
    const s = STORY_STEPS[activeStepAt((p - AT.steps) / (1 - AT.steps), STORY_STEPS.length)];
    if (s !== last) onStep((last = s));
    // the steps' buttons take clicks only once they are on screen (the scenes are stacked on the stage)
    stage.dataset.beat = p >= AT.zoom + 0.05 ? 'steps' : 'story';
  };

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: stage, start: 'top top', end: STAGE_LEN, pin: true, scrub: true, invalidateOnRefresh: true,
      onUpdate: (self) => update(self.progress),
      onRefresh: (self) => update(self.progress),
    },
  });
  tl.set({}, {}, 1); // the length is 1, so positions read as shares of the stage
  const q = (el: Element, s: string) => el.querySelectorAll(s);
  const camTo = (i: number) => ({ x: () => cam(i).x, y: () => cam(i).y, scale: () => cam(i).scale });
  const later = { immediateRender: false };

  // problem: the hall greys and darkens around her, her label comes in; the facts follow the scroll (update)
  tl.fromTo(q(problem, '[data-layer="spot"]'), { autoAlpha: 0 }, { autoAlpha: 0.45, duration: 0.04 }, 0)
    .fromTo(q(problem, '.lp-bg'), { filter: 'saturate(1) brightness(1)' }, { filter: 'saturate(.45) brightness(.9)', duration: 0.04 }, 0)
    .fromTo(q(problem, '.lp-caption'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.03, ease: 'power2.out' }, 0.03)
    // leave: the label and veil go, she turns, and the hall dissolves into the wide view, on her
    .to(q(problem, '.lp-caption'), { opacity: 0, duration: 0.02 }, AT.leave)
    .to(q(problem, '[data-layer="spot"]'), { autoAlpha: 0, duration: 0.03 }, AT.leave)
    .to(q(problem, '.lp-bg'), { filter: 'saturate(1) brightness(1)', duration: 0.03 }, AT.leave)
    .fromTo(q(problem, '[data-layer="queue"]'), { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.015 }, AT.leave + 0.015)
    .fromTo(pWalk, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.015 }, AT.leave + 0.015)
    .fromTo(frame, { x: () => cam(0).x, y: () => cam(0).y, scale: () => cam(0).scale }, { ...camTo(0), duration: 0.001 }, 0)
    .fromTo(wide, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.04, ease: 'power1.inOut' }, AT.leave + 0.025)
    // glide: the camera across the painting, down and right; she walks the floor to the stand, keeping pace with the
    // camera (same ease) and a little larger as she comes nearer. The solution's words replace the problem's.
    .fromTo(frame, camTo(0), { ...camTo(1), duration: AT.arrive - AT.glide, ease: 'sine.inOut', ...later }, AT.glide)
    .fromTo(hallWalk, { xPercent: 0, yPercent: 0, scale: 1 }, {
      motionPath: { path: [{ xPercent: 0, yPercent: 0 }, { xPercent: 155, yPercent: 15 }, { xPercent: 301, yPercent: 42 }], curviness: 0.6 },
      scale: 1.1, duration: AT.arrive - AT.glide - 0.005, ease: 'sine.inOut',
    }, AT.glide)
    .fromTo(hallWalk.firstElementChild, { yPercent: 0 }, { yPercent: -1.2, duration: (AT.arrive - AT.glide) / 14, repeat: 13, yoyo: true, ease: 'sine.inOut' }, AT.glide)
    .to(pCopy, { opacity: 0, y: -12, duration: 0.025, ease: 'power1.in' }, AT.glide)
    .fromTo(sCopy, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.03, ease: 'power1.out' }, AT.glide + 0.03)
    // arrive: she touches the tablet, it lights and greets her
    .to(hallWalk, { autoAlpha: 0, duration: 0.012 }, AT.arrive)
    .fromTo(q(solution, '[data-layer="hall-touch"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.012 }, AT.arrive)
    .fromTo(q(solution, '[data-layer="hall-glow"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.02 }, AT.arrive + 0.01)
    .set(greet, { left: () => greetAt().left, top: () => greetAt().top }, 0)
    .fromTo(greet, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.02, ease: 'power1.out' }, AT.arrive + 0.02)
    // push in on the stand; the greeting gives way as the camera moves
    .fromTo(frame, camTo(1), { ...camTo(2), duration: AT.zoom - AT.push, ease: 'power1.inOut', ...later }, AT.push)
    .to(greet, { opacity: 0, duration: 0.015 }, AT.push)
    // zoom: the stand's tablet grows until it is the screen in her hands
    .fromTo(frame, camTo(2), { ...camTo(3), duration: AT.steps - 0.02 - AT.zoom, ease: 'power2.in', ...later }, AT.zoom)
    .to(sCopy, { opacity: 0, y: -12, duration: 0.025, ease: 'power1.in' }, AT.zoom)
    .fromTo(q(inhand, '.lp-inhand-bg'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.02 }, AT.steps - 0.035)
    .fromTo(q(inhand, '[data-layer="hands"]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.02 }, AT.steps - 0.035)
    .fromTo(screen, { opacity: 0 }, { opacity: 1, duration: 0.02 }, AT.steps - 0.035)
    .fromTo(q(inhand, '.lp-how-text, .lp-step-card, .lp-step-nav'), { opacity: 0, y: 24 },
      { opacity: 1, y: 0, duration: 0.02, stagger: 0.005, ease: 'power2.out' }, AT.steps - 0.03);

  const trigger = tl.scrollTrigger ?? null;
  update(trigger?.progress ?? 0);
  return {
    trigger,
    undo() {
      ST.removeEventListener('refreshInit', forget);
      facts.forEach((li, i) => li.setAttribute('data-active', String(i === 0)));
      delete stage.dataset.beat;
      // the .to tweens can leave a resting opacity or transform behind once the context has reverted: clear them
      requestAnimationFrame(() => {
        if (root.dataset.mode !== 'full') gsap.set([pCopy, sCopy, greet, hallWalk], { clearProps: 'opacity,visibility,transform,translate,rotate,scale' });
      });
    },
  };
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
