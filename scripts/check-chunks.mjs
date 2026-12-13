// After `next build`: checks that no browser file of the applicant's pages carries the counter desk's texts, and that no
// browser file at all carries the encryption at rest (lib/seal.ts) or node:crypto.
// The desk's words live in i18n/desk.<lang>.json and are imported only by components/desk/text.ts; if one leaked into a
// shared chunk, anyone could read the desk's screens from the applicant's pages' scripts.
// Run: npm run build && npm run check:chunks
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

const root = join(import.meta.dirname, '..');
const next = join(root, '.next');
const manifestPath = join(next, 'app-build-manifest.json');
if (!existsSync(manifestPath)) {
  console.error('check-chunks: no .next/app-build-manifest.json. Run `npm run build` first.');
  process.exit(1);
}

const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const main = ['en', 'gu', 'hi'].map((l) => read(`i18n/${l}.json`));
const desk = ['en', 'gu', 'hi'].map((l) => read(`i18n/desk.${l}.json`));
const mainText = JSON.stringify(main);

// What gives the desk away: its keys, and each of its sentences that the applicant's files do not also use.
const needles = new Set();
for (const d of desk) {
  for (const [k, v] of Object.entries(d)) {
    needles.add(k);
    const s = JSON.stringify(v).slice(1, -1); // as the string appears in a bundle
    if (s.length >= 10 && !mainText.includes(s)) needles.add(s);
  }
}

const { pages } = JSON.parse(readFileSync(manifestPath, 'utf8'));
// Only the desk page itself and the demo desk (/desk-demo, which shows the desk's words on purpose) may carry them:
// app/[desk]/[...rest] answers every unknown deep address, so it counts as the applicant's.
const REAL_DESK = '/[desk]/page';
const isDesk = (route) => route === REAL_DESK || route === '/desk-demo/page';
const applicant = Object.keys(pages).filter((r) => !isDesk(r));
if (!pages[REAL_DESK] || !applicant.length) {
  console.error(`check-chunks: expected desk and applicant routes in the manifest, found ${Object.keys(pages).join(', ')}`);
  process.exit(1);
}

const problems = [];
let checked = 0;
const seen = new Set();
for (const route of applicant) {
  for (const file of pages[route]) {
    if (!file.endsWith('.js') || seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(join(next, file), 'utf8');
    checked++;
    const hit = [...needles].find((n) => text.includes(n));
    if (hit) problems.push(`${file} (${route}) carries a desk text: ${hit.slice(0, 40)}`);
  }
}

// The desk's own chunks must carry them (otherwise this check proves nothing).
// Only the real desk route counts here: the demo desk may be absent or carry its words some other way.
const deskText = [REAL_DESK].flatMap((r) => pages[r].filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(next, f), 'utf8'))).join('\n');
if (!deskText.includes('desk.signin_title')) problems.push('the desk route chunks do not carry desk.signin_title: the check is looking in the wrong place');

// GSAP belongs to the landing page ('/page') alone. The page loads it by dynamic import, into an async chunk that no
// manifest lists, so read every built chunk on disk to find the chunks that carry it (there must be at least one, or
// this check is looking nowhere), then make sure no other route lists one of them, and no other route's own files
// carry a GSAP plugin either.
const landingOnly = ['ScrollTrigger', 'MotionPathPlugin'];
// a string only GSAP's own ScrollTrigger code carries (the landing page's own chunk names the ScrollTrigger property
// too, so the bare name would find a chunk even if GSAP's code were missing)
const GSAP_NEEDLE = 'Please gsap.registerPlugin(ScrollTrigger)';
const chunksDir = join(next, 'static', 'chunks');
const gsapChunks = new Set();
for (const rel of readdirSync(chunksDir, { recursive: true })) {
  const file = String(rel);
  if (!file.endsWith('.js')) continue;
  if (readFileSync(join(chunksDir, file), 'utf8').includes(GSAP_NEEDLE)) gsapChunks.add(`static/chunks/${file.split(sep).join('/')}`);
}
if (!gsapChunks.size) problems.push(`no built chunk carries GSAP's ScrollTrigger code: the landing page lost its moving story, or this check reads the wrong folder`);
const seenGsap = new Set();
for (const route of Object.keys(pages).filter((r) => r !== '/page')) {
  for (const file of pages[route]) {
    if (gsapChunks.has(file)) problems.push(`${file} carries GSAP and is listed by ${route}, which is not the landing page`);
    if (!file.endsWith('.js') || seenGsap.has(file)) continue;
    seenGsap.add(file);
    const text = readFileSync(join(next, file), 'utf8');
    const hit = landingOnly.find((n) => text.includes(n));
    if (hit) problems.push(`${file} (${route}) carries ${hit}, which only the landing page may load`);
  }
}

// Encryption at rest (lib/seal.ts) is server only: no file the browser can load may carry it, or node:crypto. The markers
// are strings of lib/seal.ts itself; the server build must carry them (otherwise this check proves nothing).
const SEAL_MARKERS = ['form-mitra seal v1', 'form-mitra/enc', 'form-mitra mac', 'aes-256-gcm', 'node:crypto', 'createDecipheriv'];
const jsUnder = (dir) =>
  existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => join(dir, f)) : [];
const browserFiles = jsUnder(join(next, 'static'));
for (const file of browserFiles) {
  const text = readFileSync(file, 'utf8');
  const hit = SEAL_MARKERS.find((n) => text.includes(n));
  if (hit) problems.push(`${file.slice(next.length + 1)} is a browser file and carries "${hit}": lib/seal.ts or node:crypto reached the client`);
}
const sealOnServer = jsUnder(join(next, 'server')).some((f) => readFileSync(f, 'utf8').includes('form-mitra seal v1'));
if (!sealOnServer) problems.push('no server file carries lib/seal.ts ("form-mitra seal v1"): the seal check is looking in the wrong place');

if (problems.length) {
  console.error(`check-chunks: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-chunks: ${checked} applicant script(s) across ${applicant.length} route(s) carry none of ${needles.size} desk texts; ${seenGsap.size} non-landing script(s) carry no GSAP plugin; GSAP is in ${gsapChunks.size} chunk(s) (${[...gsapChunks].join(', ')}), listed by no other route; ${browserFiles.length} browser file(s) carry none of lib/seal.ts or node:crypto.`);
