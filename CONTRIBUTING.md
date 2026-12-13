# Contributing

Rules that keep `main` working, keep keys out of the repository, and keep every change explainable later.

## The rules

1. **Never commit a secret.** Keys live in `.env` (git ignores it). `.env.example` lists names with no values.
2. **Work on a branch.** `main` changes only by merging one. Name it `<kind>/<short-description>`, for example `feature/second-skill` or `fix/date-parsing`.
3. **One change per commit**, with a subject that says what ("Add", "Fix"), under about 60 characters, and a body when the reason is not obvious. The app still works after every commit.
4. **Run the checks before anything reaches `main`:**

   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```

5. **Never rewrite `main`.** Undo a mistake with `git revert`.
6. **A commit written with an AI assistant keeps its `Co-Authored-By` line.**

## What runs by itself

| When | What | Stops |
|---|---|---|
| Before a commit | `scripts/check-staged.mjs` reads what is staged | An env file other than `.env.example`; a secret given a value in `.env.example`; the value of a variable named `*KEY*`, `*SECRET*`, `*TOKEN*` or `*PASSWORD*` in your own `.env` (model and voice names may be committed); a string shaped like a well-known key |
| Before a push | Typecheck, lint and tests | A push while any of them fails |
| Every pull request and push to `main` | CI runs the same three, a production build with no environment, `npm run check:chunks` on that build, and starts the container | Reports a failure |

`npm install` switches the hooks on (it sets `core.hooksPath` to `.husky`). `--no-verify` skips a hook: use it only for a false alarm on a commit, never for a push to `main`.

## Which extra checks, when

| If you changed | Also do |
|---|---|
| Dependencies, `next.config.mjs` or `lib/env.ts` | `npm run build`, with no `.env` present |
| `lib/intents/`, `lib/parsers.ts`, `lib/speller.ts`, `lib/checkin.ts` or a skill | `npm run eval`: it must stay at 90% or better. Add phrases to `tests/eval/phrases.json` for what you fixed |
| Text on a screen | Add it to all three files in `i18n/`. `npm test` fails if one is missing |
| The voice flow | Say three requests through to the token or print page, on a phone |
| The Dockerfile or compose file | `docker compose up --build` and open http://localhost:3000 |
| `public/sw.js`, `app/manifest.ts` or the install button | `npm run build && npm start`; in Chrome's DevTools, Application: no manifest errors and the worker active; after one visit, `/start` reloads offline |

## Translations

Gujarati and Hindi text is machine-drafted until a native speaker has reviewed it. Still waiting for review: the landing page's `landing.*` texts in `i18n/gu.json` and `i18n/hi.json`. Keep numbers in the same order as in English (`tests/landing/text.test.ts` checks the facts' digits).

## If a secret is committed

Treat it as leaked even if the repository is private. In this order: replace the key at the provider, put the new one in `.env`, and only then remove it from the files. Deleting the commit alone does not make a key safe again.

## What never goes in the repository

`.env` or any file holding a real key; real people's data (names, numbers, voice clips, transcripts); `node_modules/`, `.next/`; large files that are not needed to build or run the app.
