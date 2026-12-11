# Landing Storytelling (Round 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the landing page into one elegant, continuous story in which the product is the hero: soft-shadow buttons, a sticky six-step "how it works" tablet, a camera glide across the wide hall painting, the token flying to a desk window, and calm entrance motion throughout.

**Architecture:**
- The server-rendered still story stays the default, and full mode (FULL_MQ + GSAP) layers pinned, scrubbed timelines over the same markup.
- Story beats 2–5 become one pinned stage driven by one master timeline in `components/landing/story.ts`.
- Non-scroll micro-motion (hero cards, count-ups, rise-ins) is CSS plus one small IntersectionObserver hook, and also runs on phones.

**Tech Stack:** Next.js 14 App Router, TypeScript, plain CSS, GSAP 3.15 (ScrollTrigger, MotionPathPlugin, dynamic import), sharp image script, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-landing-storytelling-design.md` (binding; read its "Update" section). Also binding where not changed: `docs/superpowers/specs/2026-12-11-landing-page-design.md`.

## Global Constraints

- No tilt, stickers, doodles or cartoon effects. Motion must show the product or the story. No bounce or overshoot. Durations are 0.3–0.6s for non-scrubbed motion.
- **Buttons:**
  - Primary: cobalt pill with cream text, `box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 1px 2px rgba(31,27,22,.3), 0 4px 8px rgba(31,27,22,.16), 0 12px 24px rgba(31,27,22,.14)`.
  - Hover: lift 1–2px with a deeper shadow. Press: settle back. No border outline. ≥44px tall, with a visible focus ring of ≥3:1.
- **Modes:**
  - Full mode is FULL_MQ `(min-width: 900px) and (prefers-reduced-motion: no-preference)` with GSAP loaded.
  - Everything else is still mode: every beat stacked at its meaningful final frame.
  - `prefers-reduced-motion: reduce` stops all CSS motion.
- **Text:** all text is real HTML and is animated with opacity/transform only, never `visibility` or `display` for readable content. The `:focus-within` reveal stays.
- **Words:** every new sentence goes in `i18n/en.json`, `gu.json` and `hi.json` under `landing.*` and is added to `LANDING_KEYS`. Gujarati and Hindi are machine-drafted.
- **Storage:** only `formmitra.lang`.
- **Bundles:** GSAP only by dynamic import in `components/landing/story.ts` when FULL_MQ matches. No desk words (`i18n/desk.*.json`, `app/[desk]/**`) on `/`.
- **Untouched:** the real desk (`app/[desk]/**`, `lib/counter*.ts`) and the citizen app (`app/start/**`).
- **Do not push.** Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Visual checks:** puppeteer-core in `/private/tmp/claude-501/s/531575594660/scratchpad/pp` (never in the repo), driving `/Applications/Google Chrome.app`, on the production build (`npm run build && npm start`).
- **Done means:** `npm run typecheck && npm run lint && npm test && npm run build && npm run check:chunks` pass.

## Review Focus

1. **Language switch mid-story:** the six steps and result cards change length in Gujarati or Hindi. Pins and step positions must recompute through `refresh()`, and the active step must stay correct. Task 4 tests that `refresh` re-measures, and Task 6 checks it manually.
2. **Fast or jump scrolling** (Page Down, anchor links from the top bar, End key): the master timeline must land on a consistent frame with exactly one active step. This is checked visually in Task 6, and Task 4 adds an `activeStepAt` unit test.
3. **Clicking a step, dot or top-bar link while pinned** must scroll to the matching position, never to a stale one after a resize. Task 4's `toStep` uses the live trigger's start and end, with a unit test of the position maths.
4. **Count-ups:** a visitor who arrives already past the facts, or reloads mid-page, sees the final numbers, never "0". Task 2 tests that the still markup contains the final values.
5. **Phones:** the six steps in still mode must show each step's screen next to its text, readable at 360px, with no horizontal scroll. Task 3 tests the markup, and Task 6 checks it manually.

---

### Task 1: Calm look (buttons, cards, result card, top bar)

**Files:**
- Modify: `app/landing.css`, `components/landing/TopBar.tsx`, `components/landing/Landing.tsx`
- Create: `components/landing/ResultCard.tsx`
- Test: `tests/landing-look.test.ts` (new); update `tests/landing-life.test.ts` where it pins the old hard-shadow buttons

**Interfaces:**
- Produces:
  - `ResultCard({ icon, text, tone? }: { icon: 'heard' | 'ready' | 'check' | 'token'; text: string; tone?: 'plain' | 'good' })`: a white card with an inline SVG icon (aria-hidden) and one line of text. Class `lp-result`.
  - The CSS classes `lp-btn-1`, `lp-btn-2` (restyled) and `lp-panel` (the calm cream panel).
  - `export const NAV_SECTIONS = ['how', 'proof', 'services'] as const` in `lib/landing.ts`, with keys `landing.nav_how`, `landing.nav_privacy`, `landing.nav_services`. These link to `#inhand`, `#proof` and `#services`; Task 5 gives the services strip `id="services"`.

- [ ] **Step 1: Write failing tests.**
  - `.lp-btn-1` has the exact layered shadow from Global Constraints and no `border:` wider than 0.
  - No `rotate` and no hard `4px 4px 0` shadow remains in `app/landing.css`.
  - `ResultCard` renders `class="lp-result"`, an `aria-hidden` svg and the text.
  - The top bar renders three links with `href` `#inhand`, `#proof` and `#services`, plus an element `.lp-progress` with `aria-hidden="true"`.
  - The three nav keys exist in all three languages.
- [ ] **Step 2: Run** `npx vitest run tests/landing-look.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Buttons: as in Global Constraints. The secondary button is a cream pill with a soft shadow and cobalt text.
  - Panels: cream, 1px sepia hairline, soft layered shadow, 20–28px padding, 18px radius.
  - Top bar: section links hidden below 900px. The current section is highlighted by an IntersectionObserver in `Landing.tsx` (`aria-current="true"` on the active link). The progress line is a 2px cobalt bar scaled with `scaleX` from scroll progress on rAF, passive listener.
- [ ] **Step 3b: Serif evaluation (spec "Look").** Try one Latin serif display face for `h1`/`h2` on `html[lang="en"]` only (self-hosted via an `@fontsource` package, e.g. a classic editorial serif). Gujarati and Hindi headings stay Anek. Keep it only if:
  - it reads as calm and official next to Anek body text;
  - it adds ≤ 40 KB of font to the first load;
  - a heading never mixes faces within one script.

  Otherwise keep Anek. Record the decision and the reason in the task report either way.
- [ ] **Step 4: Run** the focused tests, then `npm run typecheck && npm run lint && npm test`. Expected: PASS.
- [ ] **Step 5: Screenshot** the top bar, a hovered/pressed button and a panel at 1440×900 and 390×844 to confirm the look is calm.
- [ ] **Step 6: Commit** `Give the landing page calm buttons, panels, result cards and section links`.

### Task 2: Hero result cards and problem facts

**Files:**
- Modify: `components/landing/scenes/Hero.tsx`, `components/landing/scenes/Problem.tsx`, `app/landing.css`, `i18n/*.json`, `lib/landing.ts`
- Create: `components/landing/useInView.ts`, `components/landing/CountUp.tsx`
- Test: `tests/landing-hero-problem.test.ts`

**Interfaces:**
- Consumes: `ResultCard` (Task 1).
- Produces:
  - `useInView(ref, opts?): boolean`: true once the element has entered the viewport, then stays true. Returns true immediately without an IntersectionObserver.
  - `CountUp({ to, from?, suffix?, lang })`: the server render shows the final value. After mount, if the element is not yet in view, it resets to `from` and counts to `to` over 0.9s once in view. Under reduced motion it shows the final value. Digits use `font-variant-numeric: tabular-nums`. Numbers are formatted with the same digits the language strings use (Latin today).
  - Keys: `landing.hero_card_heard` ("I want to correct my son's name on his birth certificate.") and `landing.hero_card_ready` ("Birth certificate name correction: form ready.").

- [ ] **Step 1: Write failing tests.**
  - The hero renders two `.lp-result` cards with those texts.
  - The problem markup contains the final strings "10,000" and "31%" (no zeros).
  - `CountUp`'s server output equals the final formatted value.
  - The facts list renders as `<ol class="lp-steps">`, with the first item `data-active="true"` in server output.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Hero cards: CSS loop with a fade and 12px rise. Card A shows during 0–45% of a 9s loop and card B during 50–95%, with stagger built into the keyframes, not `animation-delay` on infinite. The cards sit off the tablet's lower edge, never over Mitra's face. The existing tablet conversation loop is kept but slowed so the two don't compete: its "heard" frame lines up with card A.
  - Problem steps: in still mode every step is full strength. In full mode, inactive steps get `opacity:.35; filter: blur(1.5px)`. Which step is active is driven by Task 4's timeline through `data-active` attributes. Add a CSS fallback where the item nearest the viewport centre is active (IntersectionObserver), for wide screens with reduced motion.
- [ ] **Step 4: Run** the tests and the full checks. Expected: PASS.
- [ ] **Step 5: Screenshot** the hero loop at three moments and the problem scene. Confirm nothing overlaps the art's subjects.
- [ ] **Step 6: Commit** `Float result cards off the hero tablet and count up the problem facts`.

### Task 3: How-it-works content (six steps, screens, still layout)

**Files:**
- Modify: `components/landing/scenes/InHand.tsx`, `components/landing/TabletScreen.tsx`, `lib/landing.ts`, `i18n/*.json`, `app/landing.css`
- Test: `tests/landing-steps.test.ts` (new); update `tests/landing-story.test.ts` and `tests/landing-page.test.ts` where they pin 4 steps

**Interfaces:**
- Produces:
  - `STORY_STEPS` becomes `['need', 'check', 'papers', 'question', 'spell', 'token'] as const` (six). `nextStep` and `stepAt` keep their signatures and now map progress onto six equal parts.
  - Per step, the keys `landing.how_<step>_title` and `landing.how_<step>_text`, plus result-card keys `landing.how_<step>_card` for `need` ("Heard: correct a name on a birth certificate"), `spell` ("Spelled back: R-U-D-R-A") and `token` ("Token 4821").
  - `TabletScreen({ lang, step })` renders all six screens:
    - check: two yes/no rules with ticks;
    - question: the paper picture with the read area highlighted (reuse `/docs/*.svg` specimen art for the birth certificate);
    - the other four as today.
  - `InHand({ lang, step, onStep })` renders a left `<ol class="lp-how-steps">` of six `<li><button>` items. Clicking an item calls `onStep(step)`. On the right are the hands-tablet, the dots (six), the Back/Next controls, and the result card for the current step when it has one.
- In still mode / phones, the list renders each step with its own small screen beneath its text. The interactive single tablet is hidden there via the existing noscript/still rules, and the `<noscript>` strip becomes this list.

- [ ] **Step 1: Write failing tests.**
  - `STORY_STEPS.length === 6`.
  - `stepAt(0) === 'need'`, `stepAt(0.5) === 'question'`, `stepAt(1) === 'token'`.
  - `nextStep('token', 1) === 'token'`.
  - The server markup of `#inhand` has six `.lp-how-steps li`, contains `R-U-D-R-A` and `4821`, and has six dots.
  - Each of the 18 new keys exists in all three languages.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Remove the old `landing.step_*` and `landing.caption_*` keys, or reuse them where the wording fits. Keep `LANDING_KEYS` exact.
- [ ] **Step 4: Run** the tests and the full checks. Expected: PASS.
- [ ] **Step 5: Screenshot** still mode at 390×844 and 360×740 in gu/hi/en: each step readable, its screen beside or under it, no horizontal scroll.
- [ ] **Step 6: Commit** `Tell how it works in six steps on the tablet`.

### Task 4: One story stage (problem → glide across the wide hall → zoom → steps)

**Files:**
- Modify: `components/landing/story.ts`, `components/landing/Landing.tsx`, `components/landing/scenes/{Problem,Solution,InHand}.tsx`, `components/landing/art.ts`, `app/landing.css`, `design/illustrations/landing-images.json`, `public/landing/`
- Test: `tests/landing-story.test.ts`, `tests/landing-assets.test.ts`

**Interfaces:**
- Consumes: `STORY_STEPS` and `stepAt` (Task 3), the `data-active` steps (Task 2), `onStep` (Task 3).
- Produces:
  - Output `bg-hall-wide` (backdrop, from `design/illustrations/source/poster/bg-hall-wide.png`, 3061×1312). Crop the cream border and the ✦ mark the way the other bordered images are cropped, and export at 2400w plus an `-sm` at 1200w within the backdrop budget, raised to ≤ 320 KB for this wide image.
  - In `art.ts`, the wide-hall boxes `'hall-queue-spot'` (where she starts in the wide view, the end of the queue near the benches), `'hall-stand'` (the tablet stand, measured, ≈ 64–67% x) and `'hall-figure-h'` (a typical figure's height as % of the painting, to scale her walking cut-out).
  - In `lib/landing.ts`, `export function activeStepAt(progress: number, count: number): number` (clamped, `floor(p*count)`, with 1 → count−1) and `export function stepScrollY(start: number, end: number, zoom: number, i: number, count: number): number` (the scroll position for step i inside the in-hand portion after the zoom share `zoom`).
  - `Story` keeps `{ refresh, stop, toStep }`.
- **The master timeline** pins one wrapper around #problem, #solution and #inhand in full mode, for about `+=600%` total, tuned. Its labelled beats:
  1. **problem** — facts become active one by one (`data-active`), and the spotlight veil comes up.
  2. **leave** — she turns: the queue cut-out cross-fades in place to the walking pose. The eye-level hall dissolves into `bg-hall-wide`, zoomed about 2.2× toward `hall-queue-spot`.
  3. **glide** — the camera translates and scales down-right across the wide painting toward `hall-stand`, while her small walking cut-out (scaled to `hall-figure-h`) moves along a MotionPath across the floor to the stand. She moves only toward the stand. The solution copy replaces the problem copy in the same panel.
  4. **arrive** — she swaps to the touching pose, the stand's tablet glows, and the camera pushes in on the stand.
  5. **zoom** — the stand's tablet grows into the hands-tablet (`bg-inhand` behind it).
  6. **steps** — six equal parts. `onStep(STORY_STEPS[activeStepAt(...)])`, the steps list's `data-active`, dots, result cards and screen cross-fades.

  Full-bleed: no rounded frames or cream gaps in full mode.

- [ ] **Step 1: Write failing tests.**
  - `activeStepAt(0,6)===0`, `activeStepAt(0.99,6)===5`, `activeStepAt(1,6)===5`, `activeStepAt(-1,6)===0`.
  - `stepScrollY(1000, 7000, 0.25, 0, 6)` equals the middle of the first step's share after the zoom; assert the exact number computed from the formula in the docstring.
  - The manifest lists `bg-hall-wide` and the assets test passes with its budget.
  - Still-mode server markup keeps the ids `problem`, `solution` and `inhand` in order, each with its heading.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**, in small verified steps: the stage pin with the beats as plain cross-fades first, then the glide, then the walk, then the zoom handoff. Measure the boxes on the processed image by viewing it.
- [ ] **Step 4: Run** the tests and the full checks. Expected: PASS.
- [ ] **Step 5: Visual check** at 1440×900 on the production build: 14+ screenshots across the stage, scrolling down and back up.
  - She never moves away from the stand.
  - The glide is smooth and diagonal.
  - No cream gaps.
  - The tablet zooms into the hands.
  - Exactly one step is active at every position.
  - Also check: a click on step 5 and on the top-bar "How it works" link, a reload mid-stage, a Hindi switch mid-stage, and resizing to 800px and back.
- [ ] **Step 6: Commit** `Tell the story on one stage: the glide across the hall into her hands`.

### Task 5: Counter (token flight, desk window) and proof

**Files:**
- Create: `components/landing/DeskWindow.tsx`
- Modify: `components/landing/scenes/{Counter,Proof}.tsx`, `components/landing/story.ts`, `app/landing.css`, `i18n/*.json`, `lib/landing.ts`
- Remove: the monitor-overlay use of `DeskScreen` (delete `DeskScreen.tsx` if nothing else uses it)
- Test: `tests/landing-counter-proof.test.ts`

**Interfaces:**
- Consumes: the master timeline (Task 4), `ResultCard` (Task 1), `useInView` (Task 2).
- Produces:
  - `DeskWindow({ lang, typed?: string })`: a browser-window mock-up. It has a window bar with three dots and the title from `landing.desk_title`, and a search box showing `typed`, defaulting to the full `SAMPLE_TOKEN`. Below are the waiting list (4821 on top, highlighted when `typed === SAMPLE_TOKEN`, then 4817 and 4809) and the detail panel (form title plus three papers marked have / bringing another / missing, using the existing `landing.desk_*` keys). Mark done and Print appear as aria-hidden mock buttons. It uses the landing keys only.
  - **Counter beat** — extend the master timeline, or a second pin directly after it with no unpinned gap. The token card lifts off the in-hand token screen, flies along a curve to the clerk's room (`bg-counter-clerk` → `-smile` as it lands), and settles beside the window. The window rises in, offset to the right so the clerk stays visible. The search box types 4, 8, 2, 1 (scrubbed), then the row highlights.
  - **Proof** — the three cards rise in one after another through `useInView`. The services strip gets `id="services"`; working chips first, then the planned ones fade in. A `.lp-screens` row holds four small `TabletScreen`s (question, spell, token) plus a small `DeskWindow`: side by side at ≥900px; horizontal scroll with `scroll-snap-type: x mandatory` and visible focus on phones.

- [ ] **Step 1: Write failing tests.**
  - The `DeskWindow` server markup contains "4821" in the search input's value and a row `aria-current="true"` for 4821.
  - The counter markup does not contain the old monitor overlay class.
  - The proof markup has `id="services"` and a `.lp-screens` row with four screens.
  - `DeskWindow` imports nothing from `app/[desk]` (source check).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests and the full checks. Expected: PASS.
- [ ] **Step 5: Screenshots.**
  - At 1440×900: the token flight at three moments, and the landed state where the window doesn't cover the clerk's face.
  - Proof in mid rise-in and settled.
  - At 390×844: the counter and proof in still mode, and the screens row scrolls sideways.
- [ ] **Step 6: Commit** `Fly the token to a desk window and bring the proof in`.

### Task 6: Whole-page pass

**Files:** any landing file, for fixes found here only.

- [ ] **Step 1: Run** the full checks. Expected: PASS, and check:chunks still finds GSAP only on `/`.
- [ ] **Step 2: Browser pass on the production build.**
  - 1440×900 in en/gu/hi, scrolled top to bottom and back.
  - Keyboard only: Tab through the whole page; every control is reachable and visible when focused.
  - Reduced motion.
  - 390×844 and 360×740.
  - JavaScript off.
  - Lighthouse mobile on `/`: performance ≥ 85, accessibility ≥ 95.
- [ ] **Step 3: Fix** what the pass finds, inside the landing page only, then rerun the checks.
- [ ] **Step 4: Commit** `Polish the landing story after a full-page pass`.
