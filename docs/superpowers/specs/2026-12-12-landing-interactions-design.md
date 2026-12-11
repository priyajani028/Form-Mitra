# Landing page, round 2: interactions and storytelling

Date: 2026-12-12 · Branch: `feature/brand-revamp` · Builds on `2026-12-11-landing-page-design.md` (still binding where not changed here).

## Why

The user reviewed the built page. The story reads as a set of framed boxes with dead scrolling between them, the citizen's walk goes back and forth, the desk screen doesn't sit on the monitor, and the page has too little life. The reference for liveliness is bol-ke-order-site.vercel.app (sticker buttons with hard shadows, small animated drawings, a marquee footer, things popping in).

## Decided by the user

- **Scene 2 → 3 is a diagonal camera pan (option A).** The queue hall and the booth sit on one big canvas, the booth down-right of the hall. As you scroll, the view glides down-right from the hall to the booth while she walks, in one continuous direction, from her place in the queue to the tablet stand. There is no fade-out and fade-in, and she never reverses.
- Buttons in the reference's style; the hero tablet animated; the desk screen fitting the monitor; more animation and interaction across the page; small animated vector pieces, footer included.
- Do not push; the user checks first.

## Correction from the user (2026-12-12, after seeing R1)

Only the **buttons** take the reference's look: a solid border with a hard offset shadow that makes them feel raised (3D). **Nothing is tilted**: not the buttons, not the cards, not the text panels. **No small sticker doodles.** They add no value, and the site is for government and officials, so it must not look childish. Calls 1, 2 and 6 below are amended to match: the cards go back to calm, untilted panels, and the doodles are removed. Liveliness should come from the story motion itself, not from decoration.

## Calls made by Claude (correct any)

1. **Sticker buttons.** 3 px ink border, 14 px radius, hard shadow `4px 4px 0 var(--lp-ink)` with no blur, a slight tilt (alternating about ±1°). On hover the button lifts (`translate(-1px,-1px)`, shadow 5 px) and wiggles its tilt a little; on press it sinks into the shadow (`translate(3px,3px)`, shadow 1 px). Primary is a cobalt fill with cream text; secondary is a cream fill with ink text. The same sticker treatment goes on the language switch, the caption cards, the fact cards and the proof cards. The poster art stays unframed.
2. **Hero tablet loop.** A short demo conversation that loops: the greeting types, the mic button shows listening rings, a "heard" chip appears ("I want to correct my son's name on his birth certificate"), Mitra's reply appears, then a pause and it starts again. Mitra herself gets a slow breathing bob. With reduced motion it shows one still frame.
3. **One continuous story stage.** Problem → solution → in hand → counter become one pinned stage, so there is no unpinned scroll between them. The camera pan (above) does 2 → 3. The tablet zoom does 3 → 4. Then the token visibly lifts off the tablet and flies to the clerk, which fixes the earlier "token appears at the counter" shortcut. The text column swaps its copy at each beat. Every beat is scrubbed and reversible. Still mode (phones, reduced motion, no JS, failed GSAP load) keeps today's stacked scenes.
4. **Full-bleed in full mode.** On wide screens with motion allowed the scenes fill the viewport with no rounded frames or cream gaps. Text sits on cream sticker panels over the calm parts of the art.
5. **Desk screen fits the monitor.** The screen is placed on the monitor's four measured corners with a CSS perspective transform, so it follows the monitor's angle. Its content is reduced to what reads at that size (title bar, the token list with 4821 on top, three paper rows, and the Mark done and Print buttons). The token slip lands in the clerk's hand beside the monitor, not over the screen.
6. **Small vector pieces.** Simple flat SVG doodles in the poster palette: a paper form, a token slip, a rubber stamp, a speech wave, a tick and a mic. They float or wiggle gently near the edges of scenes and pop in as their scene arrives. They carry no text and only decorate where they relate to the scene: forms and stamps near the counter, speech waves near the tablet. They stay away from the art's main subjects.
7. **Footer.** A large outlined marquee, "Form Mitra · ફોર્મ મિત્ર · फ़ॉर्म मित्र", scrolls slowly across, in the reference's footer style. Mitra waves with a gentle bob, and doodles pop in. The flipbook button gets the sticker style.
8. **Motion rules.** Animations that don't follow the scroll (button feedback, doodles, marquee, the hero tablet loop) are CSS and run on all screen sizes. Scroll-driven motion stays GSAP and runs only on wide screens with motion allowed. `prefers-reduced-motion` turns all of it off. All text stays real, reachable HTML (opacity only, never visibility).

## Unchanged constraints

These carry over from the 2026-12-11 design:
- no Tailwind;
- the page works with no environment variables;
- three languages, with the Gujarati and Hindi text marked for review;
- only `formmitra.lang` is stored;
- no desk words or GSAP outside their routes (check-chunks);
- the real desk is untouched;
- `npm run typecheck && npm run lint && npm test && npm run build && npm run check:chunks` all pass.
