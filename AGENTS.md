# Notes for AI coding assistants

Read `README.md` (architecture and rules) and `CONTRIBUTING.md` first.

- **Next.js 14, App Router, TypeScript.** Plain CSS with tokens in `app/globals.css`. No Tailwind.
- **The app must start and work with no environment variables.** Never make a key required. A missing key means "key not set" and a fallback to the browser.
- **State changes only in `lib/engine.ts`.** Model output never changes state, validation or eligibility, and is sanitized in `lib/adapters/interpret.ts`.
- **A form is data.** Add `skills/<form>.json` and sentences in all three `i18n/*.json` files. Do not add form-specific code to the engine or screens.
- **Every sentence needs Gujarati, Hindi and English.** `tests/i18n.test.ts` enforces it, including `{placeholders}`.
- **Never log audio, transcripts, or personal values.** Never put Aadhaar or mobile numbers in the QR, the URL or storage other than `sessionStorage`.
- **Vendors live behind `lib/adapters`.** Add a mock for any new one and a contract test.
- **Run `npm run typecheck && npm run lint && npm test` before saying a change is done.**
- Gujarati and Hindi wording is machine-drafted and needs native review: do not present it as final.
