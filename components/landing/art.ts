/**
 * Where each layer sits in its scene: boxes are [x, y, w, h] in percent of the scene's art frame (the backdrop),
 * so layers line up at every screen size. `src` is the image name in public/landing/ ('' for a layer built in code).
 * Measured on the processed art (design/illustrations/landing-images.json, npm run landing:images).
 */
export type Box = [x: number, y: number, w: number, h: number];

export const ART: Record<string, { src: string; box: Box }> = {
  // 1 · Hero (bg-hero, 16:9): Mitra at her desk, palm open toward the big tablet on its stand.
  'hero-mitra': { src: 'cut-mitra-hero', box: [46, 50.3, 25, 49.7] },
  'hero-tablet': { src: '', box: [71, 46, 20, 26.7] },
  // 2 · Problem (bg-queue, 4:3): the fan-holding woman, cut from the same frame, laid over the hall.
  'queue-citizen': { src: 'cut-citizen-queue', box: [0, 0, 100, 100] },
  // Only in the moving story: her walking pose, standing where she stands in the queue (feet on the same line).
  'queue-walk': { src: 'cut-citizen-walk', box: [43.6, 56.2, 13, 37.4] },
  // 3 · Solution (bg-booth, 16:9): her stand lines up with the booth's empty stand (holder top-left ≈ 47.7%, 54.5%).
  'booth-citizen': { src: 'cut-citizen-tablet', box: [42.6, 45.8, 9.2, 36.1] },
  'booth-tablet': { src: '', box: [48.75, 55.7, 2.9, 4.6] },
  // 3 · The wide hall (bg-hall-wide, 2400 × 992, seen from high up; measured on the processed image). A typical figure,
  // the grey-shirted man last in the counter queue, has his feet at 56.5% and is 22.5% of the painting tall.
  'hall-figure-h': { src: '', box: [45.3, 34, 3, 22.5] },
  // Where she starts in the wide view: her walking cut-out at the end of that queue, by the benches (feet at 60.3%).
  'hall-queue-spot': { src: 'cut-citizen-walk', box: [48.4, 37.8, 4.33, 22.5] },
  // The tablet stand's screen (the device spans 64.9-67.6% x, 50.3-57.7% y; its base 64.6-68.1% x, 70.5-74.5% y). The
  // screen is a 1.29 × 4.68 box turned 21.5° clockwise about its centre (66.27%, 53.72%).
  'hall-stand': { src: '', box: [65.62, 51.38, 1.29, 4.68] },
  // Her touching pose beside the stand: a little nearer than the queue, so 25.3% tall; her fingertip (72%, 31% of the
  // cut-out) on the screen's left edge, feet just behind the stand's base. Her cut-out's own stand is clipped away
  // (in CSS).
  'hall-touch': { src: 'cut-citizen-tablet', box: [62.19, 45.16, 4.735, 25.3] },
  // 4 · In her hands (cut-hands-tablet, its own frame): the white screen, from the manifest's `screen`.
  'hands-tablet': { src: 'cut-hands-tablet', box: [0, 0, 100, 100] },
  'hands-screen': { src: '', box: [25.9, 4.73, 48.2, 59.79] },
  // 5 · Counter (bg-counter-clerk-smile, 4:3): the token card in his hand, over the slip drawn there (25.8-30.8% x,
  // 41.1-48.1% y), so the printed "TOKEN" never shows; the card's height follows its width (app/landing.css).
  'counter-card': { src: '', box: [22.8, 40.6, 11, 8.3] },
  // 8 · Footer (bg-footer, 16:9): Mitra waving in front of the building.
  'footer-mitra': { src: 'cut-mitra-happy', box: [50, 52.3, 19, 47.7] },
};

/** Pixel widths of each image's two sizes (desktop, phone), from the manifest's width / smWidth after trimming. */
export const IMG: Record<string, [w: number, sm: number]> = {
  'bg-hero': [1600, 800], 'bg-queue-empty': [1600, 800], 'bg-hall-wide': [2400, 1200], 'bg-booth': [1600, 800],
  'bg-inhand': [1600, 800], 'bg-counter-clerk': [1600, 800], 'bg-counter-clerk-smile': [1600, 800], 'bg-footer': [1600, 800],
  'cut-citizen-queue': [1400, 700], 'cut-citizen-walk': [615, 400], 'cut-citizen-tablet': [593, 400],
  'cut-hands-tablet': [1200, 600], 'cut-mitra-hero': [800, 400], 'cut-mitra-happy': [800, 400],
};

/** `srcSet` for an image name: the phone size and the desktop size, with their real widths. */
export function srcSet(name: string): string {
  const [w, sm] = IMG[name] ?? [1600, 800];
  return `/landing/${name}-sm.webp ${sm}w, /landing/${name}.webp ${w}w`;
}

/** Inline style that places a layer at its box. */
export function place(box: Box): { left: string; top: string; width: string; height: string } {
  const [x, y, w, h] = box;
  return { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` };
}
