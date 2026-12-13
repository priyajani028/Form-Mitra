# Notes for AI coding assistants

Read `README.md` (the code map, the architecture and the rules) and `CONTRIBUTING.md` first. `docs/behaviour.md` says
how each kind of sentence is handled.

- **Next.js 14, App Router, TypeScript.** Plain CSS: the tokens are in `app/globals.css`. Most components keep their look in their own `.css` file beside them; shared pieces stay in `globals.css`. No Tailwind.
- **The app must start and work with no environment variables.** Never make a key required. A missing key means "key not set" and a fallback to the browser.
- **State changes only in `lib/engine/`.** Model output never changes state, validation or eligibility. It is checked by `sanitize()` in `lib/adapters/sanitize.ts` and the guards in `lib/adapters/guards.ts` before anything uses it.
- **A form is data.** Add `skills/<form>.json`, register it in `lib/skills.ts`, list it in `skills/index.json`, and add its sentences in all three `i18n/*.json` files. Do not add form-specific code to the engine or screens.
- **Offline understanding is in `lib/intents/`.** The end of a word list's name says how it is matched (`_TOKENS`, `_PHRASES`, `_TERMS`, `_PATTERN(S)`; see `lib/intents/text.ts`). Two exceptions: as commands, `REPEAT_PHRASES`, `SLOW_PHRASES` and `BACK_PHRASES` are matched as whole words in a row (`holdsPhrase`), and `CANCEL_TERMS` has a matcher of its own. After changing it, run `npm run eval` and add phrases to `tests/eval/phrases.json` for what you fixed.
- **Every sentence needs Gujarati, Hindi and English.** `tests/content/i18n.test.ts` enforces it, including `{placeholders}`.
- **Never log audio, transcripts, or personal values.** Never put Aadhaar or mobile numbers in the QR, the URL or storage other than `sessionStorage`.
- **Vendors live behind `lib/adapters/`.** Add a mock for any new one and a contract test.
- **Run `npm run typecheck && npm run lint && npm test` before saying a change is done.**
- Gujarati and Hindi wording is machine-drafted and needs native review: do not present it as final.
