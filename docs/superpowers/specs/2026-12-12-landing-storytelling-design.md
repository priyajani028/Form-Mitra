# Landing page, round 3: elegant storytelling

Date: 2026-12-12 · Branch: `feature/brand-revamp` (not pushed until the owner checks) · Replaces the button and "life" parts of `2026-12-12-landing-interactions-design.md`. `2026-12-11-landing-page-design.md` still binds where not changed here.

## Why

The owner wants the landing page to tell the story through animation and interaction while staying elegant and serious, because government officials are part of the audience. Two earlier attempts fell short:
- The first was disjointed: framed boxes with dead scroll between them, a walk that went back and forth, and a desk screen that didn't sit on the monitor.
- The second, modelled on bol-ke-order, looked childish. Its tilts and stickers have since been removed.

The new reference is **sahayak-voice.netlify.app**. What makes it work:
- **The product is the hero.** One device stays fixed while short steps scroll past it, and its screen changes with each step.
- **Progress is visible.** Dots show where you are; the active step is sharp and the rest fade and blur.
- **Small result cards float off the device**, such as "what you said" and "form is ready".
- **It is restrained:** serif headings, generous white space, and soft layered shadows. Every screen is the product itself.

## Goals

- A visitor follows one person's story from the queue to the counter, and **sees the product working at every step**.
- Motion carries meaning: each animation shows something happening in the product or the story. Nothing is decorative.
- It looks calm, precise and trustworthy: suitable to show a municipal commissioner.

## Non-goals and anti-goals

- No tilted elements, stickers or doodles, and no cartoon effects (from the owner's correction; see the memory "official tone").
- No scroll hijacking or smooth-scroll library.
- Don't restyle the app or the desk here. The tablet and desk screens are landing-only mock-ups in the new palette, to be replaced by real screenshots once the app is restyled. Owner agreed to this recommendation.

## The page, beat by beat

1. **Hero.** Mitra (the poster cut-out) stands beside the big tablet, as today, on the civic-centre backdrop. Two result cards float off the tablet in turn and loop slowly. First the heard card: *"I want to correct my son's name on his birth certificate."* Then the ready card: *"Birth certificate name correction: form ready."* Each card fades and rises in, holds, then gives way to the next. The tablet keeps today's CSS conversation loop, calmed if needed so the two don't compete. Mitra's gentle bob stays.

2. **Problem.** The queue scene, with the woman with the fan highlighted (spotlight). The three facts are a vertical list of steps that scroll past. The step being read is full strength and the others are dimmed and slightly blurred, as on Sahayak.
   - Numbers count up once when they arrive: "10,000–12,000" a day and "31%".
   - Count-ups use tabular figures, so the text does not jump.

3. **Walk: diagonal camera pan** (option A, the owner's choice). The queue hall and the booth sit on one large canvas, the booth down-right of the hall, with a soft diagonal blend where the two pictures meet. As you scroll, the view glides down-right while she walks one way, from her place in the queue to the tablet stand:
   - queue pose → walking pose → touching the tablet;
   - she never reverses or fades out;
   - the solution text replaces the problem text in the same calm panel.

4. **How it works: the centrepiece** (sticky device, steps scrolling past, as on Sahayak). On the right, the tablet in her hands (`cut-hands-tablet` over `bg-inhand`) stays pinned. On the left, six steps scroll past (from the README's real flow):
   1. *Say what you need* — heard chip in the visitor's language (Gujarati: "મારે જન્મ દાખલામાં નામ સુધારવું છે."); Mitra confirms the service.
   2. *Check you can apply* — two yes/no rules with ticks.
   3. *See the papers* — the paper pictures; one marked "I don't have it" with its alternative.
   4. *One question at a time* — the paper with the area to read highlighted.
   5. *Hear it back* — "R-U-D-R-A, Rudra Mahendrabhai Patel. Correct?" with Yes / No.
   6. *Get your token* — **4821** and the papers to bring.

   How the steps behave:
   - The screen cross-fades per step, and a result card floats off the tablet for some steps (e.g. "Heard: …", "Spelled back", "Token 4821").
   - Progress dots sit under the tablet.
   - The active step is sharp and the rest are dimmed and blurred.
   - Clicking a step or a dot scrolls to it. The tablet's Back/Next stay.
   - The entry is the zoom: the booth tablet from beat 3 grows into the hands-tablet, so beat 3 flows into beat 4 with no gap.

5. **Counter.** The token card lifts off the tablet's token screen and flies to the clerk's room (`bg-counter-clerk` → `-smile` as it lands). The real desk is **not** pasted onto the drawn monitor. Instead a clean **browser-window mock-up** of the counter desk floats in front of the illustration, offset so the clerk stays visible, with a soft layered shadow:
   - Its window bar reads "Counter desk".
   - The token types into its search box ("4821"), and the 4821 row in the waiting list highlights.
   - The detail panel shows the form's papers: has / bringing another / missing.
   - Mark done and Print are visible as mock buttons.

   The token card then settles beside the window. The government copy sits on the left panel.

6. **Proof.** The three cards (citizens · civic centres · privacy) rise in one after another. The services strip marks the 2 working services, and the 10 planned ones fade in after them. A row of four product screens follows (the tablet mock-ups at small size: question, read-back, token, desk). It is horizontally scrollable with snap on phones and shown side by side on desktop, as in Sahayak's "on your phone" section.

7. **Footer.** Stays as today: Mitra waving, the closing line, Start a form, links, the flipbook button, and the restrained marquee band.

**Top bar.** Today's bar, plus:
- Section links "How it works · Privacy · Services" (anchors to beats 4, 6 and the services strip). The current section's link is highlighted as you scroll, and the links collapse on phones.
- A thin reading-progress line along the bar's bottom edge (cobalt, 2px).

## Look

- **Buttons** (replacing the hard-shadow buttons):
  - Primary: cobalt pill, cream text, layered soft shadow, e.g. `inset 0 1px 0 rgba(255,255,255,.18), 0 1px 2px rgba(31,27,22,.3), 0 4px 8px rgba(31,27,22,.16), 0 12px 24px rgba(31,27,22,.14)`.
  - Secondary: quiet text button with an underline in the terracotta accent, or a cream pill with a soft shadow.
  - Hover lifts 1–2px with a deeper shadow; press settles back down.
  - No border outline and no tilt.
- **Cards and panels:** calm cream panels with a soft layered shadow and generous padding. Result cards are small white cards with an icon and one line, like Sahayak's.
- **Type:** keep Anek for body and UI, because it covers Gujarati and Devanagari. Headings may use a serif display face for Latin, like Sahayak's editorial headings, only if one covers our need. The builder evaluates this and records the decision. Anek stays where a serif lacks Gujarati or Devanagari, so a heading must never mix faces within one script.
- **Motion vocabulary:**
  - fade + 8–16px rise for entries;
  - cross-fade for screens;
  - blur/dim for inactive steps;
  - count-up for numbers;
  - the camera pan and token flight as the two big moves;
  - easing `power2.out` or similar, durations 0.3–0.6s for non-scrubbed motion;
  - no bounce or overshoot.

## Modes and constraints (unchanged)

- **Full mode** (≥900px wide, motion allowed, GSAP loaded) runs pinned and scrubbed timelines.
- **Still mode** (phones, reduced motion, no JS, failed load) shows every beat at its meaningful final frame, stacked. The how-it-works steps become a list with the matching screen beside each step on phones. CSS-only micro-motion (card fades, count-ups, the hero loop) may run on phones but stops under `prefers-reduced-motion`.
- **Accessibility:** all text is real HTML, opacity only, never visibility for content; focus is visible; buttons are ≥44px; three languages (Gujarati/Hindi machine-drafted, marked for review).
- **Privacy:** only `formmitra.lang` is stored.
- **Bundles:** GSAP only by dynamic import on `/` when FULL_MQ matches; desk words only on desk routes (check-chunks).
- **Untouched:** the real desk and the app.
- **Checks:** `npm run typecheck && npm run lint && npm test && npm run build && npm run check:chunks`.

## Left to the builder

- Exact copy for new lines, in three languages.
- Timings and easings within the vocabulary.
- The canvas layout for the pan.
- The serif evaluation.
- How the sticky steps and the existing InHand component share code.

## Update (owner approved, 2026-12-12)

Approved by the owner. The owner supplied one wide painting of the hall and the booth (`design/illustrations/source/poster/bg-hall-wide.png`, 3061×1312, cream poster border and ✦ mark to crop). It is drawn from a high viewpoint with small figures.

Beat 3 uses it as the pan canvas instead of blending two pictures:
1. The problem beat stays at eye level (`bg-queue-empty` plus her cut-out).
2. As she leaves the queue, the view dissolves into the wide painting, zoomed toward its queue side, as an establishing shot.
3. The camera glides down-right across the painting while a small version of her walking pose crosses the floor to the tablet stand.
4. The camera then pushes in on the stand, handing over to the hands-tablet zoom of beat 4.

Her cut-out is scaled to match the painting's figure size during the glide.
