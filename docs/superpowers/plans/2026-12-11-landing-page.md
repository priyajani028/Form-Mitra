# Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scroll-story landing page at `/` in the travel-poster style, the citizen app moved to `/start`, and a sample-data demo desk at `/desk-demo`.

**Architecture:** Server-rendered scenes whose default markup is the "still" story (every scene at its final frame), so the page works with no JavaScript, on phones and with reduced motion. On wide screens with motion allowed, a client module dynamically imports GSAP + ScrollTrigger and builds pinned, scrubbed timelines on top of the same markup. Art is pre-processed once by a node script into `public/landing/`; interface pieces (tablet screens, token, caption cards, desk screen) are React + CSS.

**Tech Stack:** Next.js 14 App Router, TypeScript, plain CSS, GSAP 3.15 (ScrollTrigger, MotionPathPlugin; "Standard no-charge" licence, commercial use allowed), sharp (dev only, image script), `@fontsource-variable/anek-latin|anek-gujarati|anek-devanagari` 5.3.x, vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-landing-page-design.md`

## Global Constraints

- No Tailwind; tokens live in `app/globals.css`. The app must start and work with no environment variables.
- Every new sentence exists in `i18n/en.json`, `gu.json`, `hi.json` (same keys, same `{placeholders}`); landing keys start with `landing.`; demo-desk keys go in `i18n/desk.*.json` and start with `desk.demo_`. Gujarati and Hindi are machine-drafted: note this in the PR and in `CONTRIBUTING.md`'s review list if it has one.
- The landing page (`/`) must **not** import `i18n/desk.*.json` or anything under `app/[desk]/` (check-chunks would fail and the desk's words would leak). The desk mock in scenes 5–6 uses `landing.desk_*` keys.
- GSAP is imported only via dynamic `import()` from `components/landing/`; no app or desk route may bundle it.
- The real desk (`app/[desk]/**`, `lib/counter*.ts`, its API) is not changed.
- No personal values anywhere; the language code is the only thing stored (`localStorage` key `formmitra.lang`).
- Image budget: backdrop ≤ 250 KB at 1920 w, ≤ 90 KB at 960 w; cut-out ≤ 120 KB at its display width.
- Before "done": `npm run typecheck && npm run lint && npm test`, then `npm run build && npm run check:chunks`.

## Review Focus

1. **JavaScript off or GSAP fails to load:** the page must still read as a complete story (still mode is the server markup; full mode is only added on success). Pinned in Task 4.
2. **Language switched mid-page:** Gujarati and Hindi text is longer; pinned scenes must recompute (`ScrollTrigger.refresh()`), and nothing overflows. Pinned in Task 7 (refresh on lang change) and Task 9 (manual pass at 360 px in all three languages).
3. **Crossing the 900 px breakpoint (rotate a tablet, resize a window):** full mode reverts cleanly to still and back, with no stuck pins or hidden layers. Pinned in Task 7 (`gsap.matchMedia` with `revert`).
4. **A bad `?lang=` on `/start` or a junk `formmitra.lang` value:** ignored, falls back to the default. Pinned in Task 2.
5. **Reload in the middle of the page / landing on `#how-it-works`:** timelines show the state for that scroll position, not frame 0. Pinned in Task 7 (scrub timelines, `invalidateOnRefresh`) and checked manually in Task 9.

---

## File structure

```
scripts/landing-images.mjs         one-off art pipeline (sharp): crop, patch watermark, cut out, resize, webp
design/illustrations/landing-images.json   the pipeline's manifest (inputs, crops, outputs)
public/landing/*.webp              processed art (committed)
lib/landing.ts                     pure helpers: language pick/parse, story steps, scene ids, sample token
components/landing/
  Landing.tsx                      client root: lang state, top bar, scenes, story hookup
  TopBar.tsx                       fixed bar, language switch, two doors
  scenes/Hero.tsx Problem.tsx Solution.tsx InHand.tsx Counter.tsx Proof.tsx Footer.tsx
  TabletScreen.tsx                 the app mock, one step at a time
  DeskScreen.tsx                   the desk mock on the clerk's monitor
  Caption.tsx                      caption card that points at a target
  story.ts                         GSAP setup (dynamic import), returns cleanup
  art.ts                           art positions (percent boxes) per scene
app/page.tsx                       landing (server component rendering <Landing/>)
app/landing.css                    landing styles
app/start/page.tsx                 the citizen app (moved from app/page.tsx)
app/desk-demo/page.tsx, DemoDesk.tsx, DemoSignIn.tsx, demoData.ts
tests/landing-*.test.ts, tests/desk-demo.test.ts
```

---

### Task 1: Art pipeline

**Files:**
- Create: `scripts/landing-images.mjs`, `design/illustrations/landing-images.json`, `public/landing/*.webp`
- Modify: `package.json` (devDependency `sharp@^0.35`, script `"landing:images": "node scripts/landing-images.mjs"`)
- Test: `tests/landing-assets.test.ts`

**Interfaces:**
- Produces: files in `public/landing/` named exactly as in the manifest below, each in two widths: `<name>.webp` and `<name>-sm.webp`; `design/illustrations/landing-images.json` with `{ outputs: { name, width, smWidth, kind: 'backdrop'|'cutout' }[] }` that the test reads.

Sources are in `design/illustrations/source/poster/`. Fractions below are of the source image; tune by eye, keep them in the manifest.

| Output | Source | Processing |
|---|---|---|
| `bg-hero` | bg-hero.png | patch watermark |
| `bg-queue` | bg-queue.png | crop border (inset 3.4% each side), patch watermark |
| `bg-queue-empty` | bg-queue-empty.png | same crop as bg-queue |
| `cut-citizen-queue` | bg-queue.png vs bg-queue-empty.png | **difference cut-out** (below), same crop, kept at full-scene size so it lines up by construction |
| `bg-booth`, `bg-inhand`, `bg-footer` | same names | patch watermark |
| `bg-counter-clerk`, `bg-counter-clerk-smile` | same names | crop border like bg-queue, patch watermark |
| `cut-citizen-walk` | citizen-sheet.png x 0.23–0.50 | cream cut-out |
| `cut-citizen-tablet` | citizen-sheet.png x 0.50–0.77 | cream cut-out (keeps its own stand) |
| `cut-hands-tablet` | hands-tablet.png | cream cut-out; record screen box x 0.259–0.741, y 0.224–0.711 |
| `cut-mitra-hero`, `cut-mitra-happy` | mitra-hero.png, mitra-happy.png | cream cut-out |

Algorithms the manifest doesn't determine:
- **Patch watermark:** copy the box 6% wide × 6% high at the bottom-right corner (inside any border) from the same-size box directly to its left, feathered 12 px.
- **Cream cut-out:** sample the background colour from the four corners; flood-fill from every border pixel through pixels within ΔE ≈ 18 (RGB distance ≈ 28) of it; set those transparent; feather alpha 1.5 px at the boundary; trim to content + 8 px.
- **Difference cut-out:** alpha = 1 where |a − b| (max channel) > 24 after a 2 px median, else 0; keep the largest connected region; feather 1.5 px.

- [ ] **Step 1: Write the failing test** `tests/landing-assets.test.ts`
  - `it('has every manifest output in two widths')`: for each output, `public/landing/${name}.webp` and `${name}-sm.webp` exist.
  - `it('keeps within the size budget')`: backdrop ≤ 250_000 bytes and `-sm` ≤ 90_000; cutout ≤ 120_000.
  - `it('records the tablet screen box')`: the manifest entry `cut-hands-tablet` has `screen` with 4 numbers in 0–1.
- [ ] **Step 2: Run** `npx vitest run tests/landing-assets.test.ts`. Expected: FAIL (no manifest).
- [ ] **Step 3: Install sharp, write the manifest and `scripts/landing-images.mjs`**, run `npm run landing:images`.
- [ ] **Step 4: Look at every output** (open the webp files): no cream halo, no watermark, the citizen cut-out matches the woman with the fan. Fix thresholds in the manifest if not.
- [ ] **Step 5: Run the test.** Expected: PASS.
- [ ] **Step 6: Commit** the script, manifest, `public/landing/`, `package.json`, lockfile, test. Do **not** commit `design/illustrations/source/poster/` (81 MB) until the user decides (see handoff).

---

### Task 2: Move the app to `/start`, carry the language

**Files:**
- Create: `app/start/page.tsx` (the current `app/page.tsx`, moved with `git mv`), `lib/landing.ts`
- Modify: `app/token/page.tsx`, `app/print/page.tsx`, `app/not-found.tsx`, `app/manifest.ts`, any other `'/'` that means "the app" (`grep -rn "replace('/')\|push('/')\|href=\"/\"" app components lib`)
- Temporary: `app/page.tsx` becomes a placeholder `<a href="/start">` (replaced in Task 4)
- Test: `tests/landing-routes.test.ts`

**Interfaces:**
- Produces in `lib/landing.ts`:
  - `export const LANG_KEY = 'formmitra.lang'`
  - `export function parseLang(v: string | null | undefined): Lang | null`: only `'gu'|'hi'|'en'`.
  - `export function langFromSearch(search: string): Lang | null`: reads `lang` from a query string via `parseLang`.
  - `export function pickLang(saved: string | null, browser: readonly string[]): Lang`: saved if valid; else the first browser tag starting `gu` → gu, `hi` → hi; else `'en'`.
  - `export function startHref(lang: Lang): string`: `` `/start?lang=${lang}` ``.
- In `app/start/page.tsx`, the no-resume branch of the mount effect: `const l = langFromSearch(window.location.search); if (l && l !== sRef.current.lang) commit(newSession(l));` before `loadHealth()` reads `sRef.current.lang`.

- [ ] **Step 1: Write failing tests** in `tests/landing-routes.test.ts`:
  - `parseLang('hi') === 'hi'`, `parseLang('xx') === null`, `parseLang(null) === null`
  - `langFromSearch('?lang=gu') === 'gu'`, `langFromSearch('?lang=<script>') === null`, `langFromSearch('') === null`
  - `pickLang('hi', ['en-US']) === 'hi'`, `pickLang('junk', ['gu-IN']) === 'gu'`, `pickLang(null, ['hi']) === 'hi'`, `pickLang(null, ['fr']) === 'en'`
  - `startHref('gu') === '/start?lang=gu'`
  - `it('sends people back to the app, not the landing page')`: the source of `app/token/page.tsx` and `app/print/page.tsx` contains no `replace('/')` and contains `replace('/start')`.
  - `it('installs as the app')`: `manifest().start_url === '/start'`.
- [ ] **Step 2: Run** `npx vitest run tests/landing-routes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/landing.ts`; `git mv app/page.tsx app/start/page.tsx`; fix its relative imports if any; repoint the `'/'` uses; set `start_url: '/start'`; add the language line above; add the placeholder `app/page.tsx`.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run`. Expected: all PASS (existing tests that read `app/page.tsx` by path must be repointed to `app/start/page.tsx`; grep `tests/` for `app/page`).
- [ ] **Step 5: Smoke check:** `npm run dev`, open `/start?lang=hi`: the app greets in Hindi; finish to the token page and press "start again": it lands on `/start`.
- [ ] **Step 6: Commit** `Move the citizen app to /start and let it open in a chosen language`.

---

### Task 3: Landing words, tokens and fonts

**Files:**
- Modify: `i18n/en.json`, `i18n/gu.json`, `i18n/hi.json`, `app/globals.css`, `package.json`
- Create: `app/landing.css` (empty shell with font imports)
- Test: `tests/landing-text.test.ts`

**Interfaces:**
- Produces: the `landing.*` keys below (English written by the implementer, short and concrete, facts exactly as given); exported `LANDING_KEYS: readonly string[]` from `lib/landing.ts` listing them.
- CSS custom properties in `globals.css` (values sampled from the backdrops, AA-checked for text on `--lp-cream`): `--lp-cream --lp-peach --lp-sepia --lp-ink --lp-ink-soft --lp-cobalt --lp-cobalt-d --lp-terracotta --lp-mustard --lp-crimson --lp-shadow --lp-radius`. `--lp-ink` must reach 7:1 on `--lp-cream`; white on `--lp-cobalt` ≥ 4.5:1.
- Fonts: `@fontsource-variable/anek-latin`, `anek-gujarati`, `anek-devanagari` imported in `app/landing.css`; `--lp-font: 'Anek Latin Variable','Anek Gujarati Variable','Anek Devanagari Variable', system-ui, sans-serif`.

Keys (one string each unless noted):
`landing.nav_start`, `landing.nav_staff`, `landing.nav_lang`, `landing.hero_title`, `landing.hero_lead`, `landing.hero_points` (array of 3), `landing.hero_tablet_greet`, `landing.problem_title`, `landing.problem_lead`, `landing.problem_her`, `landing.fact_visitors`, `landing.fact_visitors_note`, `landing.fact_digital`, `landing.fact_digital_note`, `landing.fact_form`, `landing.fact_form_note`, `landing.solution_title`, `landing.solution_lead`, `landing.solution_points` (array of 3), `landing.inhand_title`, `landing.step_need`, `landing.step_papers`, `landing.step_spell`, `landing.step_token`, `landing.caption_need`, `landing.caption_papers`, `landing.caption_spell`, `landing.caption_token`, `landing.tablet_back`, `landing.tablet_next`, `landing.try_it`, `landing.counter_title`, `landing.counter_lead`, `landing.counter_points` (array of 4), `landing.desk_title`, `landing.desk_waiting`, `landing.desk_have`, `landing.desk_bringing`, `landing.desk_missing`, `landing.desk_done`, `landing.desk_print`, `landing.proof_title`, `landing.proof_citizen_title`, `landing.proof_citizen` (array of 3), `landing.proof_centre_title`, `landing.proof_centre` (array of 4), `landing.proof_privacy_title`, `landing.proof_privacy` (array of 3), `landing.services_strip` (with `{working}` and `{planned}`), `landing.footer_title`, `landing.footer_video`, `landing.footer_deck`, `landing.footer_code`, `landing.footer_dummy`, `landing.flipbook`, `landing.flipbook_soon`, `landing.art_alt_hero`, `landing.art_alt_queue`, `landing.art_alt_booth`, `landing.art_alt_counter`, `landing.art_alt_footer`.

Facts, verbatim in meaning: "about 10,000 to 12,000 visitors a day" at "Ahmedabad's 7 zonal civic centres"; "31% of urban Gujarat residents aged 15 to 29 could search online, use email and bank online (NSO)", "older applicants fare worse"; "the barrier is the written form". Privacy: "no Aadhaar or mobile numbers in the QR or the link", "deleted within 24 hours".

- [ ] **Step 1: Write failing tests:** `it('has every landing key in three languages')` (each `LANDING_KEYS` entry present in gu/hi/en; arrays have equal length across languages); `it('keeps the numbers the same in every language')`: the digits in `landing.fact_visitors` and `landing.fact_digital` (after mapping Gujarati ૦–૯ and Devanagari ०–९ to 0–9) equal the English digits.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Write the keys, tokens and font setup.** Existing `tests/i18n.test.ts` will also check them.
- [ ] **Step 4: Run** `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `Add the landing page's words, palette and fonts`.

---

### Task 4: The still story (server markup for every scene)

**Files:**
- Create: `components/landing/Landing.tsx`, `TopBar.tsx`, `scenes/*.tsx`, `TabletScreen.tsx`, `DeskScreen.tsx`, `Caption.tsx`, `art.ts`
- Modify: `app/page.tsx` (renders `<Landing />`, imports `./landing.css`; `metadata` title "Form Mitra: fill civic forms by talking"), `app/landing.css`
- Test: `tests/landing-page.test.ts`

**Interfaces:**
- `lib/landing.ts` adds: `export const SCENES = ['hero','problem','solution','inhand','counter','proof','footer'] as const; export type SceneId = typeof SCENES[number];` `export const STORY_STEPS = ['need','papers','spell','token'] as const; export type StoryStep = typeof STORY_STEPS[number];` `export const SAMPLE_TOKEN = '4821';` `export const SAMPLE_NAME = { latin: 'Rudra Mahendrabhai Patel', spelled: 'R-U-D-R-A', gu: 'રુદ્ર મહેન્દ્રભાઈ પટેલ' };`
- `Landing({ initialLang }: { initialLang?: Lang })`: client component; holds `lang`, reads/saves `LANG_KEY` after mount via `pickLang`; sets `document.documentElement.lang`; renders `<main className="lp" data-mode="still">` with `<section id={scene} className="lp-scene lp-<scene>">` per `SCENES`.
- `TopBar({ lang, onLang, solid })`: links `startHref(lang)` (Start a form) and `/desk-demo` (Staff sign-in); 3 language buttons with `aria-pressed`. Below 600 px the bar keeps icon, name, language switch and Start a form; Staff sign-in is hidden there (the hero's own Staff sign-in button covers it).
- `TabletScreen({ lang, step }: { lang: Lang; step: StoryStep })`: renders one app screen; `step='spell'` shows `SAMPLE_NAME.spelled` and the latin name; `step='token'` shows `SAMPLE_TOKEN` digits.
- `DeskScreen({ lang })`: token box, list with `SAMPLE_TOKEN` first, the opened form with papers as have / bringing / missing using `landing.desk_*` keys only.
- `Caption({ text, target }: { text: string; target: string })`: renders `<p className="lp-caption" data-target={target}>`; the pointer is drawn in CSS from the card toward the side its target is on.
- `art.ts`: `export const ART: Record<string, { src: string; box: [x: number, y: number, w: number, h: number] }>`, boxes in percent of the scene's art frame (hero Mitra, hero tablet, booth citizen, booth tablet on stand top ≈ (47.7%, 54.5%), counter monitor screen x 10.5–31.6%, y 52.3–72.3%, hands-tablet screen from the manifest).
- Images: `<img>` with `srcSet` (`-sm` at 960w), `sizes`, `loading="lazy"` except hero, `decoding="async"`, `alt=""` for layers, one `role="img" aria-label={t(lang,'landing.art_alt_*')}` per scene frame.
- Still mode shows the meaningful frame: problem: the hall + `cut-citizen-queue` with the spotlight class on; solution: `bg-booth` + `cut-citizen-tablet` + lit tablet; inhand: `cut-hands-tablet` with `TabletScreen` for each step stacked as a 4-card strip with captions (tap-through added in Task 5); counter: `bg-counter-clerk-smile` + `DeskScreen` on the monitor + the token slip.
- Layout: text column left, art right ≥ 900 px; stacked below. Top bar `position: fixed`; transparent over the hero, `.lp-bar.solid` (backdrop-filter blur + translucent `--lp-cream`) after; `solid` comes from an IntersectionObserver on `#hero`.

- [ ] **Step 1: Write failing tests** (`renderToStaticMarkup(createElement(Landing, { initialLang: 'en' }))`):
  - has `data-mode="still"` and one `<section id=…>` per `SCENES` entry, in order
  - contains `href="/start?lang=en"` and `href="/desk-demo"`
  - contains `4821` and `R-U-D-R-A`
  - every `landing.*` string it renders resolves (the markup does not contain the text `landing.`)
  - with `initialLang: 'gu'`: contains `href="/start?lang=gu"` and the Gujarati `landing.hero_title`
  - does not import desk words: the source files under `components/landing/` contain neither `desk.` + `json` nor `app/[desk]`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Build the components and CSS.** No GSAP yet.
- [ ] **Step 4: Run** `npx vitest run tests/landing-page.test.ts`. Expected: PASS.
- [ ] **Step 5: Visual check** with `npm run dev` at 1440×900 and 390×844, in all three languages: each scene reads on its own; no text on busy art; the bar turns frosted after the hero.
- [ ] **Step 6: Commit** `Add the landing page as a still story`.

---

### Task 5: Tap through the tablet

**Files:**
- Modify: `components/landing/scenes/InHand.tsx`, `lib/landing.ts`
- Test: `tests/landing-story.test.ts`

**Interfaces:**
- `lib/landing.ts`: `export function nextStep(s: StoryStep, dir: 1 | -1): StoryStep` (clamped, no wrap); `export function stepAt(progress: number): StoryStep` (progress 0–1 across the in-hand scene → equal quarters; 1 → 'token').
- `InHand({ lang, step, onStep })`: controlled; Back / Next buttons (`landing.tablet_back|next`, disabled at the ends) and 4 dots (`aria-current="step"`); the caption for the current step; a `landing.try_it` link to `startHref(lang)`. In still mode `Landing` owns `step` state (start 'need'); in full mode Task 7 drives it from scroll, and `onStep` scrolls the page to that step's position.

- [ ] **Step 1: Write failing tests:** `nextStep('need',-1)==='need'`, `nextStep('need',1)==='papers'`, `nextStep('token',1)==='token'`; `stepAt(0)==='need'`, `stepAt(0.26)==='papers'`, `stepAt(0.6)==='spell'`, `stepAt(0.99)==='token'`, `stepAt(1)==='token'`, `stepAt(-0.1)==='need'`; render `InHand` at 'need': Back disabled; at 'token': Next disabled and `4821` shown.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** The still-mode strip from Task 4 becomes the single tablet with the controls.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `Let visitors tap through the tablet`.

---

### Task 6: GSAP stays on the landing page (build check)

**Files:**
- Modify: `scripts/check-chunks.mjs`, `package.json` (dependency `gsap@^3.15`)
- Test: `tests/landing-chunks.test.ts`

**Interfaces:**
- check-chunks gains: `isDesk` also accepts `'/desk-demo/page'` (for Task 8); a second check: no route except `'/page'` carries the strings `ScrollTrigger` or `MotionPathPlugin`.

- [ ] **Step 1: Write failing tests** reading `scripts/check-chunks.mjs` source: contains `'/desk-demo/page'` in the desk routes; contains `ScrollTrigger` in a landing-only check.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Add gsap, update the script.**
- [ ] **Step 4: Run** the test. Expected: PASS. (The build-level run happens in Task 9.)
- [ ] **Step 5: Commit** `Keep GSAP and the demo desk where they belong in the build check`.

---

### Task 7: The moving story

**Files:**
- Create: `components/landing/story.ts`
- Modify: `components/landing/Landing.tsx`, scene components (add `data-layer` hooks), `app/landing.css`
- Test: `tests/landing-story.test.ts` (extend)

**Interfaces:**
- `export async function startStory(root: HTMLElement, opts: { onStep: (s: StoryStep) => void }): Promise<{ refresh(): void; stop(): void }>`: dynamic-imports `gsap`, `gsap/ScrollTrigger`, `gsap/MotionPathPlugin`; inside `gsap.matchMedia()` with condition `'(min-width: 900px) and (prefers-reduced-motion: no-preference)'` sets `root.dataset.mode = 'full'` and builds the timelines; on revert sets it back to `'still'`. `stop()` reverts everything.
- `Landing` calls it after mount; on failure (import rejects) stays still; calls `refresh()` after a language change (after the DOM updates and `document.fonts.ready`).
- `export const FULL_MQ = '(min-width: 900px) and (prefers-reduced-motion: no-preference)'` in `lib/landing.ts`.

Timelines (all `scrub: true`, `invalidateOnRefresh: true`; pinned scenes `pin: true`, `end: '+=<n>%'`):
- **problem** (`+=150%`): hall darkens/desaturates (overlay opacity 0 → .45 with a radial hole at the citizen); `landing.problem_her` label in; facts in one by one.
- **problem → solution** (`+=120%`, pinned on solution): citizen-queue layer fades to `cut-citizen-walk`, moves left-to-right off the hall (bob ±1.5% y); cross to `bg-booth`; she walks in from the left along a `MotionPathPlugin` path to the stand; swaps to `cut-citizen-tablet`; tablet glow + greeting.
- **inhand** (`+=300%`): the booth tablet scales up from its `art.ts` box to the hands-tablet screen box while `bg-inhand` + `cut-hands-tablet` fade in; then `onStep(stepAt(progress))` drives `TabletScreen` and the caption.
- **counter** (`+=150%`): a token slip element (`SAMPLE_TOKEN`) lifts from the tablet's token screen and flies on a curved path to the monitor box; desk screen lights up with 4821 at the top; crossfade `bg-counter-clerk` → `bg-counter-clerk-smile` as it lands; the slip ends covering the printed slip in his hand.
- Hero: one-time typing of `landing.hero_tablet_greet` on load (not scrubbed). Proof cards: a small rise-in once each.

- [ ] **Step 1: Write failing tests:** `FULL_MQ` equals the string above; `startStory` called with a root when `import('gsap')` is mocked to reject resolves to an object whose `stop` is a function and leaves `root.dataset.mode === 'still'` (use `vi.mock('gsap', () => { throw new Error('x') })` and a minimal `{ dataset: {} }` root).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `story.ts`, hooks in scenes, CSS for full mode (`.lp[data-mode="full"]` stacks the layers absolutely inside each pinned frame; still-mode CSS untouched).
- [ ] **Step 4: Run** `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Manual check** at 1440×900: scroll down and back up through every scene, smooth both ways; reload halfway down: the frame matches; switch to Hindi mid-page: pins still line up; drag the window below 900 px and back: no stuck pins or invisible layers; turn on reduced motion: still mode.
- [ ] **Step 6: Commit** `Animate the landing story with the scroll`.

---

### Task 8: Demo desk at `/desk-demo`

**Files:**
- Create: `app/desk-demo/page.tsx`, `app/desk-demo/DemoDesk.tsx`, `app/desk-demo/DemoSignIn.tsx`, `app/desk-demo/demoData.ts`, `app/desk-demo/layout.tsx` (imports `../[desk]/counter.css` and sets `robots: { index: false }`)
- Modify: `i18n/desk.en.json`, `desk.gu.json`, `desk.hi.json` (new `desk.demo_*` keys)
- Test: `tests/desk-demo.test.ts`

**Interfaces:**
- `demoData.ts`: `export function demoEntries(now?: Date): EntryDetail[]`: 4 entries, newest first, first has `token: '4821'`, `skillId: 'birth-cert-name-correction'`, `lang: 'gu'`, answers for `reg_no`, `correct_name` (value `રુદ્ર મહેન્દ્રભાઈ પટેલ`, `latin: 'Rudra Mahendrabhai Patel'`), `dob`; papers with one `have`, one `alt` (`alt: 'ration_card'` or another id from `skills/papers.json`), one `missing`; others include an `income-certificate` entry; no Aadhaar or mobile values; `expiresAt` = now + 24 h.
- `DemoSignIn({ lang, onIn })`: user + password fields; an eye button (`aria-pressed`, `aria-label` from `desk.demo_show|hide`) toggling `type="password"|"text"`; any non-empty pair signs in; a note `desk.demo_note` and `desk.demo_request` ("Request access": text only, no link, per spec's open point).
- `DemoDesk()`: banner `desk.demo_banner` ("Demo with sample data"); list (token, form title via `skillTitle`, time, paper counts); open → `RecordSheet` from `app/[desk]/RecordSheet.tsx`; Mark done (local state); Print (`window.print()`); language chips saving via `saveDeskLang`. No `fetch`, no cookies.
- New keys: `desk.demo_banner`, `desk.demo_note`, `desk.demo_request`, `desk.demo_show`, `desk.demo_hide`, `desk.demo_user`, `desk.demo_password`, `desk.demo_signin`, `desk.demo_back`.

- [ ] **Step 1: Write failing tests:** `demoEntries()` length 4, first token `'4821'`, every entry's `skillId` resolves with `getSkill`, no answer value matches `/\d{12}|\d{10}/`; `renderToStaticMarkup(DemoSignIn)` has an input `type="password"` and a button with `aria-pressed="false"`; the sources under `app/desk-demo/` contain no `fetch(` and no `document.cookie`; the desk-demo keys exist in all three `desk.*.json` files.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`. Expected: PASS, including `tests/counter-desk.test.ts` unchanged.
- [ ] **Step 5: Smoke check:** `/desk-demo`: the eye shows and hides the password; sign in with anything; open 4821; Mark done; Print preview shows only the sheet. With `COUNTER_PATH` unset, `/anything-else` still 404s.
- [ ] **Step 6: Commit** `Add a demo counter desk with sample forms`.

---

### Task 9: Footer, flipbook button and the full check

**Files:**
- Modify: `components/landing/scenes/Footer.tsx`, `app/landing.css`, `README.md` (routes: `/` landing, `/start` app, `/desk-demo` demo desk)
- Test: `tests/landing-page.test.ts` (extend)

**Interfaces:**
- Footer: `cut-mitra-happy` over `bg-footer`; `landing.footer_title`; a final Start a form; links to the demo video (`https://youtu.be/jXG3mmYQz1Q`), the pitch deck (`/docs/Form-Mitra-Pitch-Deck.pdf` only if served, else the GitHub file URL from README), source code; `landing.footer_dummy`.
- Flipbook button: round, book icon, `aria-expanded`; toggles a small popover with `landing.flipbook_soon`; Escape and outside click close it.

- [ ] **Step 1: Write failing tests:** footer markup has the video link, a button with `aria-expanded="false"` and label `landing.flipbook` text.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Full verification:** `npm run typecheck && npm run lint && npm test`, then `npm run build && npm run check:chunks`. Expected: all pass; check-chunks reports no desk text outside desk routes and no GSAP outside `/`.
- [ ] **Step 5: Manual pass:** 360×740 in gu/hi/en (no overflow in captions, buttons, facts); 1440×900 full story; Lighthouse on `/` (mobile): performance ≥ 85, accessibility ≥ 95; JS disabled: the still story reads end to end and both doors work.
- [ ] **Step 6: Commit** `Finish the landing page: footer, flipbook button and README`.
