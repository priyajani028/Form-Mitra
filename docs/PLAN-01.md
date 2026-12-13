# Plan 01: a working voice-led form, with no keys

> **Historical.** Written on 28 Nov 2026, before the counter hand-off, the encrypted store and the Claude model were added, and kept as a record of where the project started. For how the app works today, see the [README](../README.md) and the [docs index](README.md).

Written 28 Nov 2026 from the Build Spec. Goal: a clean checkout starts and walks one real form from request to printout, by voice or by tapping, with the repository set up the way a team would run it.

## Status on 28 Nov

| Piece | State |
|---|---|
| Conversation engine and the birth-certificate skill | Built; covered by tests |
| Gujarati, Hindi and English texts | Built; machine-drafted, needs native review |
| Local understanding (intents, numbers, dates, names, speller) | Built; phrase set 77 of 77 |
| Browser voice (listen, speak) | Built; tried only with typing and buttons so far, not with real voices |
| Optional Sarvam voice, Gemini and Groq labelling | Built behind adapters; contract-tested with a fake network, not tried with real keys |
| Screens: welcome, documents, field, review, print | Built |
| Tests, lint, CI, commit guard, security headers, health route | Built |
| Container build and start | Written and CI-checked; not yet run on the author's machine |

## Done when

- [ ] `docker compose up --build` on a clean checkout shows the main screen at http://localhost:3000 with no `.env`.
- [ ] `GET /api/health` answers `{"ok":true,...}`.
- [ ] On an Android phone in Chrome: tap the mic, say the request in Gujarati, and reach the printout.
- [ ] The same flow works by tapping only.
- [ ] `npm run typecheck`, `npm run lint` and `npm test` pass.
- [ ] With a Sarvam key set, listening and speaking use it; with it removed, they fall back to the browser.
- [ ] A native Gujarati speaker has read every sentence in `i18n/gu.json`; same for Hindi.

## Decisions

1. **Browser speech first.** It needs no key and works offline of any vendor. Sarvam is the upgrade for Gujarati accuracy.
2. **No database.** The privacy promise is that nothing is kept.
3. **Second skill.** The income certificate is wired as a second service; both still need a trial on a phone.

## What needs accounts or people

| What | Needed for |
|---|---|
| An Android phone with Chrome and mobile data | The microphone test and the demo recording |
| A Sarvam account and key | The optional better voice |
| A Gemini or Groq key | The optional labelling of unclear speech |
| A native Gujarati and a native Hindi speaker | Reviewing the sentences |

## Out of this plan

Real submission to any office, accounts, a database, other languages, a live pilot.
