# Landing page and poster-style brand: design

Date: 2026-12-11 · Branch: `feature/brand-revamp` · Status: approved

## Intent

Form Mitra needs a shop window. Anyone it is pitched to (a citizen, a civic-centre head, a corporation official) should understand the product in under a minute and **see it working**, not read about it. One page serves two audiences: citizens (what is it, how do I use it?) and government (why should my centre run this?). It must feel like a serious, market-ready product, not a school project.

The page tells one story by scroll: a tired woman in a civic-centre queue leaves the line, talks to Mitra on a tablet at a help booth, gets a token, and the clerk opens her checked form at the counter.

This is also the first screen of a brand revamp. The new look (vintage travel-poster illustration) will later replace the look of the citizen app and the counter desk; **this spec covers the landing page only**, but its colours and type become shared tokens the later screens adopt.

## Goals

- A visitor understands the problem, the solution and both sides (citizen and clerk) by scrolling once.
- Visitors can click through the product inside the page (the tablet in scene 4), not only watch.
- Two clear doors: **Start a form** (citizen app) and **Staff sign-in** (demo desk).
- The whole page reads in Gujarati, Hindi and English.
- Works well on a phone and on a projector during a pitch.

## Non-goals

- Restyling the citizen app or the counter desk (next projects).
- The scenario flipbook (the footer only gets its button now).
- Any change to the engine, forms, voice or the real desk.

## Anti-goals (failure even if it "works")

- Decoration with no meaning: shapes, blobs, bubbles whose tails point at nobody (rejected before).
- Dull fade-in-on-scroll as the only motion. Motion must show the product doing something.
- A page that is heavy or janky on a mid-range Android phone.
- Scroll hijacking (custom smooth-scroll that replaces native scrolling).
- Anything that makes the real desk's address or its existence easier to find.

## Constraints (from the project rules)

- Next.js 14 App Router, TypeScript, plain CSS with tokens in `app/globals.css`, no Tailwind.
- The app must start and work with no environment variables.
- Every sentence in Gujarati, Hindi and English; `tests/i18n.test.ts` enforces it, placeholders included. Gujarati and Hindi are machine-drafted and must be marked for native review.
- Never log or store personal values; the landing page handles none.
- `npm run typecheck && npm run lint && npm test` must pass; `npm run build && npm run check:chunks` too.

## Approaches considered (illustration)

| | How | Trade-off | |
|---|---|---|---|
| A | AI-generated full scenes; moving parts cut out of them | Richest look, but characters drift between scenes and cut-outs leave holes | — |
| B | Everything drawn as layered vector art in code | Fully animatable and tiny, but flatter and simpler than the reference | — |
| **C** | **AI-generated backdrops + separately generated character cut-outs as layers; interface pieces (tablet screens, token, captions, desk screen) built in code** | Reference-quality atmosphere, consistent characters, everything that moves is its own layer | **Chosen** |

Originally C meant vector actors; once the generated art came back painterly with simple faces, vector people would have looked pasted on, so the actors are generated cut-outs too. Only Mitra is a featured face; other figures stay simple.

## Approaches considered (motion)

- Plain CSS + a hand-written scroll hook: no dependency, but pinning, scrubbing, resize/rotation refresh and path motion become fragile custom code.
- **GSAP + ScrollTrigger (+ MotionPath): chosen.** Free for commercial use (confirm the current licence before adding). Handles pinning, scrubbed timelines in both directions, refresh on resize/font load, and `matchMedia` for phone and reduced-motion setups.
- Lenis or other smooth-scroll: rejected (replaces native scrolling).
- GSAP is imported only by the landing page (dynamic import inside the client component), so the app's and desk's bundles do not grow.

## Art assets

Sources (as generated, PNG, carry a ✦ watermark bottom-right and some a cream poster border) are in `design/illustrations/source/poster/`:

| File | Use |
|---|---|
| `bg-hero.png` | Scene 1 backdrop: civic centre exterior, empty sky left for text |
| `bg-queue.png` | Scene 2 backdrop: crowded hall, clerk windows (4:3, has border) |
| `bg-queue-empty.png` | Same hall with the fan-holding woman removed: shown under her cut-out once she starts to leave |
| `bg-booth.png` | Scene 3 backdrop: help booth, empty tablet stand |
| `bg-inhand.png` | Scene 4 backdrop: view from inside the booth, centre clear |
| `bg-counter.png` | Scenes 5–6 backdrop: clerk's room, blank monitor, empty chair (4:3, has border) |
| `bg-counter-clerk.png`, `bg-counter-clerk-smile.png` | Scenes 5–6: the same room with the clerk in it |
| `bg-footer.png` | Scene 8 backdrop: same building at sunset |
| `citizen-sheet.png` | The citizen ("our woman"): 4 poses: tired fanning, walking right, touching tablet on stand, smiling with slip |
| `hands-tablet.png` | Scene 4: her two hands holding a tablet, white screen |
| `official-sheet.png` | The clerk: 3 poses: at computer, smiling with slip, stamping |
| `mitra-hero.png` | Scene 1: Mitra waist-up behind a desk, palm open to the right |
| `mitra-happy.png` | Scene 8: Mitra waving |
| `mitra-sheet.png`, `mitra-booth.png` | Reference only (optional use in scene 7) |

Processing (builder's tools, repeatable script kept in `scripts/` or `design/`):
- Crop the ✦ mark and the cream borders; crop backdrops to the frame each scene needs.
- Cut characters from their cream background into transparent images; one file per pose.
- Export to WebP (AVIF optional) at about 1920 px wide plus a ~960 px phone version; budget about 250 KB per backdrop and 120 KB per cut-out at desktop size. Output to `public/landing/`.
- Each cut-out's position in the scene is stored as numbers (percent of the scene box), so the layers line up at every screen size.
- **Scene 2 cut-out (my call):** in `bg-queue.png` she stands side-on facing right with no bag, unlike the sheet's front-facing pose 1. So her scene-2 layer is cut from `bg-queue.png` itself (it lines up by construction), shown over `bg-queue-empty`, so that when she moves no hole appears. As she turns to leave, the layer swaps to the sheet's walking pose (side-on, facing right); the bag appearing at that moment is acceptable.
- **Scenes 5–6 clerk:** the chair in `bg-counter.png` faces away from us and the monitor faces us, so no front-facing clerk cut-out fits. The clerk does not need to move, so scenes 5–6 use **two full generated scenes** of the same room with the clerk in it: `bg-counter-clerk.png` (looking at the monitor) and `bg-counter-clerk-smile.png` (smiling, holding the token slip). They crossfade on the token's landing. The monitor screen stays blank in both so the desk screen is placed on it in code. `official-sheet.png` becomes reference only.

## Look

- **Palette (tokens, added to `globals.css` under a landing/brand group):** sepia/peach base (page background a warm peach-cream, sections sit on their backdrops), deep brown in place of black for text, accents cobalt blue (primary actions), terracotta orange, mustard yellow, crimson (sparingly, e.g. "missing"). Exact hex values picked from the backdrops by the builder and checked for WCAG AA contrast on text.
- **Type:** Anek Latin / Anek Gujarati / Anek Devanagari via `next/font` (one family across three scripts; large, bold headings). Not yet in the codebase; add it for the landing page only now.
- **Corners and cards:** soft rounded cards on cream with a faint warm shadow; caption cards in scene 4 look like small paper slips.
- Text never sits directly on busy art: it is on the calm areas the backdrops left for it, or on a cream panel.

## The page, scene by scene

Desktop is a sequence of full-viewport scenes. Scenes 2–6 are **pinned**: the scene stays on screen while scrolling plays its timeline (scrubbed: scrolling back plays it backwards). Text is in a left column, art on the right, unless said otherwise.

```
┌ [icon] Form Mitra         [ગુ | हि | EN]   [Staff sign-in]  [Start a form] ┐
│ 1 HERO      headline, 2 lines, 2 CTAs     │ Mitra (palm →) + big tablet     │
│ 2 PROBLEM   [queue hall; she is lit]      │ problem text + 3 facts          │
│ 3 SOLUTION  solution text                 │ she walks → booth, taps tablet  │
│ 4 IN HAND   full width: her hands + tablet; app plays 3–4 steps → token     │
│ 5–6 COUNTER text: the clerk's side        │ token flies → clerk, desk screen│
│ 7 PROOF     three cards: citizens · centres · privacy                       │
│ 8 FOOTER    sunset building, Mitra waves, Start a form, links, ( ◉ ) button │
└─────────────────────────────────────────────────────────────────────────────┘
```

**Top bar (fixed).** App icon (`/icons/icon-192.png`) + "Form Mitra". Language switch (ગુ · हि · EN). Two buttons: Staff sign-in (secondary), Start a form (primary, cobalt). Transparent over the hero; once the hero has scrolled past, it becomes frosted glass (blur + translucent cream) so it stays readable over every backdrop. On phones: icon + name + language switch + Start a form; Staff sign-in moves into a small menu or the hero.

**1 · Hero** (backdrop `bg-hero`). Left: headline (e.g. "Fill any civic form by talking, in your own language"), two short lines (Gujarati, Hindi or English; one question at a time; a token for the counter), CTAs Start a form / Staff sign-in. Right: Mitra (`mitra-hero`) at her desk, palm open toward a **big tablet** standing beside her showing the app's greeting screen (built in code). Light motion: the tablet's greeting line types in once; Mitra does not animate beyond that.

**2 · Problem** (backdrop `bg-queue`, pinned). The hall fills the left; right: the problem text and three facts:
- about 10,000–12,000 visitors a day at Ahmedabad's 7 zonal civic centres;
- 31% of urban Gujarat residents aged 15–29 could search online, use email and bank online (NSO); older applicants fare worse;
- the barrier is the written form: the clerk explains the same steps all day, and incomplete forms come back.
Timeline: the hall dims and desaturates slightly except the fan-holding woman, who stays lit (a soft spotlight); a small label introduces her (e.g. "She came to correct her son's name. Second visit."). Facts reveal one by one with the scroll.

**3 · Solution** (backdrop `bg-booth`, pinned). Transition from 2: she turns and walks out of the queue (walking pose, moves along a path, slight bob), and the scene changes to the booth hall; she walks in from the left to the tablet stand, the pose switches to "touching the tablet", and the tablet (code-built, on the empty stand) lights up with Mitra's greeting. Left: solution text: speak Gujarati, Hindi or English; Mitra asks one question at a time, shows where to look on your papers, spells names back; voice leads, pictures and big buttons support, typing is last.

**4 · In her hands** (backdrop `bg-inhand`, pinned, full width). The tablet zooms up until it becomes `hands-tablet` (her two hands, booth softly behind). The white screen area holds the app, built in code with sample data, and steps through 3–4 screens as you scroll:
1. "What do you need?" → she says the service (birth-certificate name correction); heard-text chip.
2. Papers: the papers shown as pictures, one marked "I don't have it" with the alternative.
3. A question with the part of the paper highlighted, and the spell-back "R-U-D-R-A, Rudra Mahendrabhai Patel. Correct?"
4. Token screen: **4821**, with the papers-to-bring list.
Beside the tablet, one **caption card** per step explains what is happening (e.g. "Names are spelled back. Nothing is kept without a yes."). Each card connects to the screen element it talks about (a thin line or a pointer that actually points at it).
The tablet also has its own **Back / Next** buttons and dots, so a visitor can tap through the steps; tapping jumps the page scroll to that step so scroll and tap never disagree. A "Try it yourself" link opens the real app.

**5–6 · At the counter** (backdrop `bg-counter`, pinned). The token number lifts off the tablet as a small paper token and flies across (curved path) to the clerk's room; it lands on the monitor, which shows the **counter desk screen** (built in code: the token box, the waiting list with 4821 on top, the opened form with papers marked has / bringing another / missing). The clerk at the computer (`bg-counter-clerk`), then smiling with the slip (`bg-counter-clerk-smile`). Left: text for government: the clerk gets a structured, read-back-confirmed form instead of a form to explain; forms arrive within seconds; Mark done and Print are one tap; the desk works in three languages; papers to bring are listed, so fewer forms come back.

**7 · Proof** (static, no pin; light entrance per card). Three cards:
- Citizens: your language, your voice; see where to look on your papers; nothing kept without a yes.
- Civic centres: fewer explanations at the window, fewer returned forms, a checked form behind every token; runs on a token-desk tablet or the citizen's own phone.
- Privacy: no Aadhaar or mobile numbers in the QR or the link; the session wipes itself minutes after the token; forms are deleted within 24 hours.
Plus a strip: "2 services working today, 10 planned" with the service names.

**8 · Footer** (backdrop `bg-footer`). Mitra waving (`mitra-happy`), a happy closing line, a final Start a form button. Links: demo video, pitch deck (PDF), source code, "Demo with dummy data". A **round flipbook button** (book icon): for now it opens a small "Scenario flipbook: coming soon" note; the real flipbook popup is a later project.

## Phones, reduced motion, accessibility

- GSAP `matchMedia` sets up two modes:
  - **Full** (wide screen, motion allowed): pinned, scrubbed timelines.
  - **Still** (narrower than about 900 px, or `prefers-reduced-motion`): no pinning; scenes stack in normal scroll; each scene shows its final, meaningful frame (she's lit in the queue, she's at the tablet, token on the desk screen); scene 4 becomes a normal tap-through tablet; small entrance fades are allowed but nothing scrubs.
- All text is real HTML text (never baked into images), in reading order, with the art marked decorative or given one short `alt` per scene.
- Buttons are at least 44 px; visible focus states; the language switch is keyboard-operable.
- Images below the fold load lazily; the hero backdrop and Mitra load first.

## Languages

- All landing copy goes into `i18n/en.json`, `gu.json`, `hi.json` under a `landing.*` prefix (tested by `tests/i18n.test.ts`). Gujarati and Hindi marked machine-drafted.
- **Default language:** the browser's (`gu*` → Gujarati, `hi*` → Hindi, otherwise English). The visitor's choice is remembered in `localStorage` (only the language code).
- The chosen language carries into the app when the visitor taps Start a form (so the app opens in it). How it is passed is the builder's call; it must not break the app's existing language handling.
- The page's `lang` attribute follows the choice, so the right font and screen-reader voice are used.

## Doors and routes

- **`/`** becomes the landing page. The citizen app moves from `app/page.tsx` to **`/start`** (`app/start/page.tsx`, folder already exists and is empty). Every place that sends the citizen back to `/` (token page, print page, not-found link, and any others) is repointed to `/start`; the PWA manifest `start_url` becomes `/start` (a tablet installed as the app opens straight into the app).
- **Start a form** → `/start`.
- **Staff sign-in** → **`/desk-demo`**: a demo of the counter desk, clearly labelled "Demo with sample data".
  - It opens on a sign-in screen like the real one, with a password field and an **eye button** to show or hide what was typed. Any name and password are accepted (nothing is sent to a server); a line explains that this is the demo, plus a **"Request access"** note for centres that want the real desk.
  - After sign-in it shows the desk with sample forms (token 4821 and a few others), working locally: open a form, Mark done, Print (print uses sample data). No API calls, no real data.
  - **The real desk's code is not changed (my call).** `Desk.tsx` and `SignIn.tsx` call the private desk API directly, so the demo has its own small shell (sign-in with the eye button, list, open, mark done) that keeps sample data in memory. It reuses the desk's presentational pieces that take data as props (such as `RecordSheet.tsx`) and the desk's texts (`i18n/desk.*.json`, adding new keys there in all three languages). Some duplication of the list layout is accepted in exchange for leaving sign-in, the hidden-address rule and the desk tests untouched.
  - `scripts/check-chunks.mjs` treats `/desk-demo` as a desk route (it is allowed to carry the desk's texts). This is a deliberate change: the desk's look becomes public through the demo, while the real desk's address, sign-in and data stay as private as before.
  - Real staff keep using their private `COUNTER_PATH` address; nothing on the landing page links to it.

## Code shape

- Landing components in `components/landing/` (folder exists, empty): one component per scene, the top bar, the tablet and desk screen mock-ups, the caption card, and a `useStory` (or similar) module that owns GSAP setup and teardown (`gsap.context` + `revert` on unmount).
- Page styles in `app/landing.css` (or per-component CSS files), using tokens from `globals.css`.
- The tablet screens in scene 4 and the desk screen in 5–6 are **mock-ups built for the landing page** (sample data, new palette); they do not run the engine. **They are landing-only and do not set the future look (my call):** they use the shared tokens, but the app and desk restyles are designed in their own projects, after which these mock-ups are updated to match. So they can be built freely for how they read on the landing page.
- The demo desk lives in its own route folder and is the only new part outside the landing page.

## Tests

- i18n test covers the new keys automatically.
- A small test that every landing CTA points where it should (`/start`, `/desk-demo`) and that `/start` is the app.
- A test that the demo desk sends no network requests and accepts any sign-in.
- `check:chunks` passes with `/desk-demo` allowed.
- Manual check on a phone width and with reduced motion on.

## Left to the builder

- Exact copy (English draft first; it should be short and concrete); exact hex values; exact timings and easings.
- Image processing tools and script.
- How the tablet's tap-through and the scroll stay in step.
- How the language passes into `/start`.
- Fine layout of each scene at each breakpoint.

## Open

- Where "Request access" sends people (an email address, a form, or just a note) is not decided yet; until then it is a note with no link.
