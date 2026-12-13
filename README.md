<div align="center">

# Form Mitra · ફોર્મ મિત્ર · फ़ॉर्म मित्र

**A voice-first form helper for India's civic centres.**
Speak in Gujarati, Hindi or English. Mitra asks one question at a time, shows you where to look on your papers, spells every name back to you, and sends the confirmed form to the counter with a 4-digit token (or prints it), with the list of papers to bring.

[**Try it live**](https://form-mitra-alpha.vercel.app/) · [Demo video](https://youtu.be/jXG3mmYQz1Q) · [Pitch deck (PDF)](docs/Form-Mitra-Pitch-Deck.pdf) · [Run it in one command](#run-it-in-one-command) · [Read the code in 10 minutes](#reading-the-code-in-10-minutes)

![Next.js 14](https://img.shields.io/badge/Next.js-14-000?logo=nextdotjs) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white) ![Tests](https://img.shields.io/badge/tests-2538%20passing-2ea44f) ![Docker](https://img.shields.io/badge/docker%20compose-up-2496ed?logo=docker&logoColor=white) ![No keys needed](https://img.shields.io/badge/keys-none%20required-f5a623) ![License: MIT](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/images/welcome.jpg" alt="Form Mitra welcome screen in Gujarati: Mitra says Namaste, with one large microphone button" width="820">

</div>

## The problem

Civic centres are where people correct a child's name on a birth certificate, pay property tax or transfer a property. The paperwork is confusing, the terms are unfamiliar and the instructions are written. So people ask the clerk, out loud, and the clerk explains the same steps all day while the queue grows and incomplete forms come back.

- Ahmedabad's **7 zonal civic centres** see about **10,000 to 12,000 visitors a day**.
- An NSO survey found only **31% of urban Gujarat residents aged 15 to 29** could search online, use email and bank online. Older applicants fare worse.
- The barrier is the written form. A portal or a text menu only moves that problem to a screen.

## The solution

Form Mitra puts the conversation people already have with the clerk into their own language, on a token-desk tablet or their own phone. **Voice leads; pictures and big buttons support it; typing is the last resort.**

<img src="docs/images/flow.jpg" alt="Four phone screens: papers shown as pictures, the name spelled back R-U-D-R-A, the whole form reviewed with ticks, and the declaration read aloud" width="100%">

1. **Say what you need.** "મારે જન્મ દાખલામાં નામ સુધારવું છે." Mitra recognises the service and confirms it.
2. **Check you can apply.** Short yes/no rules. If one fails, Mitra says why, offers the desk helper, and lets you change your answer.
3. **See the papers.** Each required paper is drawn as a SAMPLE specimen. Say or tap the one you don't have: Mitra says in one sentence why the form asks for it, then offers what the form takes in its place (a ration card or a water bill for the light bill), or puts it on the checklist. The "?" on a paper says what it is, why this form needs it and where to get it.
4. **One question at a time.** The part of the paper to read from is highlighted. Answer aloud, or use the keypad or date picker.
5. **Hear it back.** Every value is read back, and names are spelled: *"R-U-D-R-A, Rudra Mahendrabhai Patel. Correct?"* Nothing is kept without a yes. The name is shown in Gujarati and English, each correctable.
6. **Interrupt any time.** "Why do you need this?", "I don't have the old certificate", "change the name", "slowly", "Hindi" all work mid-form.
7. **Declaration, aloud.** Read before signing.
8. **Send to the counter.** The confirmed form goes to the counter and Mitra shows and says a 4-digit token: *"Your token number is 4, 8, 2, 1."* The person tells the clerk the number; the clerk opens the whole form on the counter desk. The screen lists the papers to bring (missing ones in red) and wipes the session three minutes later. If sending fails, Mitra says so plainly and offers to try again or to print instead.
9. **Or print.** A SAMPLE-marked form with a box for a signature or thumb impression, a QR code for the clerk (no Aadhaar or mobile numbers), and the papers checklist.

### In Gujarati and Hindi

Every question, help text, read-back and printout follows the citizen's language. Names are kept in both scripts, so the certificate is right in each.

<img src="docs/images/languages.jpg" alt="Four phone screens from the live app: in Gujarati, the papers question and the read-back R-U-D-R-A, રુદ્ર મહેન્દ્રભાઈ પટેલ. બરાબર?; in Hindi, the income certificate papers and the read-back M-I-N-A, मीना रमेशभाई शाह। सही है?" width="100%">

### The printout

<p align="center"><img src="docs/images/print.jpg" alt="The print page: the filled sample application form with QR code, papers checklist and signature box, beside a two-minute countdown" width="820"></p>

**For the clerk:** a structured, read-back-confirmed application to verify, instead of a form to explain.

### At the counter

The clerk keeps the **counter desk** open on a laptop or tablet: a box to type the token, the waiting forms newest first (new ones appear within seconds, with an optional soft chime), and each form in full with its papers marked has / bringing another / missing, the applicant's language and the time. **Mark done** and **Print** are one tap each. The desk is in English, Gujarati or Hindi and needs a staff sign-in. It lives at an unlisted address that each centre picks (`COUNTER_PATH`), is linked from nowhere, and does not exist at all unless both `COUNTER_USERS` and `COUNTER_PATH` are set: until then its address answers exactly like any unknown page.

## Services: all 12 forms work

Every form in the catalogue is filled end to end, in all three languages.

| Area | Service | Where | Form pack |
|---|---|---|---|
| Birth and death | Birth certificate name correction | Civic centre | [`birth-cert-name-correction`](skills/birth-cert-name-correction.json) |
| | Copy of a birth certificate | Civic centre | [`birth-certificate-copy`](skills/birth-certificate-copy.json) |
| | Add a child's name to a birth certificate | Civic centre | [`birth-cert-add-name`](skills/birth-cert-add-name.json) |
| | Copy of a death certificate | Civic centre | [`death-certificate-copy`](skills/death-certificate-copy.json) |
| | Non-availability certificate | Civic centre | [`non-availability-certificate`](skills/non-availability-certificate.json) |
| Property | Property tax name transfer | Civic centre | [`property-name-transfer`](skills/property-name-transfer.json) |
| | Property tax payment | Civic centre | [`property-tax-payment`](skills/property-tax-payment.json) |
| Water | Water or drainage connection | Civic centre | [`water-drainage-connection`](skills/water-drainage-connection.json) |
| Licences | Shop registration (Gumasta) | Civic centre | [`shop-establishment-registration`](skills/shop-establishment-registration.json) |
| Marriage | Marriage registration | Ward office | [`marriage-registration`](skills/marriage-registration.json) |
| Welfare | Old-age pension | Seva Setu | [`welfare-schemes`](skills/welfare-schemes.json) |
| State | Income certificate | Jan Seva Kendra | [`income-certificate`](skills/income-certificate.json) |

Each service is a pack in [`skills/`](skills) (rules, papers, fields, help texts, print layout) plus its sentences in [`i18n/`](i18n). Adding a form needs no change to the engine or the screens. Services and offices follow public Ahmedabad (AMC) and Surat (SMC) information from November 2026 and must be checked with the corporation before real use.

## How it works

<img src="docs/images/architecture.svg" alt="Diagram of one turn and the hand-off. The citizen speaks; Mitra listens by mic, keyboard or keypad, with Sarvam speech as an option. A fast path sends plain yes/no, numbers and dates straight to the engine; other sentences go to /api/interpret, where Claude labels them, or the offline rules do when there is no key or the call times out. The engine, the only place state changes, sends the next question to be spoken back. When all is confirmed, /api/submit checks the form again and encrypts it into Supabase or memory for 24 hours; the token screen says a 4-digit token, the clerk types it on the counter desk. Print is the fallback." width="100%">

Each turn, Mitra listens. Plain answers (a yes or no, a number, a date) take the **fast path** straight to the engine; everything else goes to `/api/interpret`, where a model labels it, or to the offline rules when there is no key or the call times out.
The **engine** checks every value in code, reads it back and asks the next question.
When the whole form is confirmed, `/api/submit` checks it again, encrypts it and stores it, and the person gets a **4-digit token** to tell the clerk at the **counter desk**. Printing is the fallback.
Source: [`docs/architecture.excalidraw`](docs/architecture.excalidraw).

## Code map

| Where | What is in it |
|---|---|
| [`skills/`](skills) | One JSON pack per form; `index.json`, the catalogue on the welcome screen; `papers.json`, the kinds of paper that may be brought instead |
| [`i18n/`](i18n) | Every sentence Mitra says or shows, in `gu.json`, `hi.json` and `en.json`; the counter desk's own sentences in `desk.*.json` |
| [`app/`](app) | Pages and API routes: the landing page, `/start`, the end screens `/token` and `/print`, the staff desk `app/[desk]/`, the demo desk, and `app/api/` (health, stt, say, interpret, submit) |
| [`lib/engine/`](lib/engine) | The conversation's state machine, and the only place its state changes: one turn (`step.ts`), papers, details, changes, questions, choosing a form, and what the screens read (`view.ts`) |
| [`lib/intents/`](lib/intents) | Offline understanding: the word lists and rules that label a sentence (yes/no, commands, papers, questions, the review) in three languages and Hinglish |
| [`lib/turn/`](lib/turn) | One turn in the browser: hide private numbers, take the fast path or call the model, and merge the model's label with the offline one |
| [`lib/adapters/`](lib/adapters) | Vendors behind interfaces, each with a no-key version and a test double: speech to text, text to speech, the model (Claude, Gemini or Groq) with its prompt, `sanitize()` and guards, and `store/` for sent forms (Supabase or memory, sealed) |
| [`lib/voice/`](lib/voice) | The browser's voice: listening, speaking, the server-audio cache, the voice settings and Mitra's lip sync |
| [`lib/submit/`](lib/submit) | A confirmed form on its way to the counter: the payload, the server's check, the 4-digit token and the send |
| [`lib/desk/`](lib/desk) | The counter desk's server side: staff sign-in, the hidden address, and what the list and an open form show |
| `lib/*.ts` | One job per file: parsers, the name speller, check-ins, prepared answers, papers, privacy, sealing (`seal.ts`), settings (`env.ts`), timings (`thresholds.ts`), shared types (`types.ts`) |
| [`components/start/`](components/start) | The parts of `/start`: header, welcome, Mitra's stage, field and review cards, dock, typing sheet, and the turn loop (`useTurnLoop.ts`) |
| [`components/desk/`](components/desk) | The counter desk's screen parts, shared by the real desk and the demo |
| [`components/landing/`](components/landing) | The landing page: its scenes, art placement and scroll story |
| `components/*.tsx` | Shared widgets: Mitra, the paper tiles and panel, keypad, catalogue, hand-offs, print sheet |
| [`middleware.ts`](middleware.ts), [`next.config.mjs`](next.config.mjs) | The origin check on every API call; CSP, HSTS and the microphone-only permissions policy |
| [`tests/`](tests) | Vitest: unit, contract and phrase-set tests ([`tests/eval/phrases.json`](tests/eval/phrases.json)) |
| [`scripts/`](scripts) | `npm run doctor` (`scripts/doctor.mjs`), the commit guard, password hashing, the build's chunk check |
| [`public/`](public) | Paper pictures (`public/docs/`), Mitra's art, icons and the service worker (`sw.js`) |
| [`supabase/`](supabase) | The SQL migrations for the counter's table |
| [`design/`](design) | The landing page's source art (`npm run landing:images` turns it into `public/landing/`) |
| [`docs/`](docs) | [Behaviour in detail](docs/behaviour.md), the papers' sources, the diagram and the pitch deck |

## Reading the code in 10 minutes

Each file starts with a comment that says what it does and where to begin. Read these in order:

1. **A form, as data.** [`skills/birth-cert-name-correction.json`](skills/birth-cert-name-correction.json): its rule questions (`gates`), papers (`documents`), details (`fields`) and print layout. Each `…Key` names a sentence in [`i18n/en.json`](i18n/en.json) and its Gujarati and Hindi twins.
2. **The shared shapes.** [`lib/types.ts`](lib/types.ts): `Skill` (a pack), `Session` (the conversation so far), `Interp` (what a sentence meant) and `Out` (the engine's reply: the new session and the lines to say).
3. **The engine.** [`lib/engine/index.ts`](lib/engine/index.ts) lists the steps and modules. [`lib/engine/step.ts`](lib/engine/step.ts) has `step()`, which takes one turn and returns the new session and the lines to say.
4. **One turn.** [`lib/turn/index.ts`](lib/turn/index.ts) maps the path a sentence takes. [`lib/turn/route.ts`](lib/turn/route.ts) labels it with the offline rules (`lib/intents/`) and picks the fast path or the model.
5. **What is kept of the model's answer.** [`lib/adapters/sanitize.ts`](lib/adapters/sanitize.ts) keeps only known labels and ids, and passes any words the model wrote through [`lib/adapters/guards.ts`](lib/adapters/guards.ts).
6. **The start page.** [`app/start/page.tsx`](app/start/page.tsx) puts the screen together. [`components/start/useTurnLoop.ts`](components/start/useTurnLoop.ts) runs the loop: listen, understand, let the engine take the turn, speak.
7. **Sending.** [`app/api/submit/route.ts`](app/api/submit/route.ts) and [`lib/submit/check.ts`](lib/submit/check.ts): the server checks the form again, stores it sealed ([`lib/adapters/store/`](lib/adapters/store)) and returns the token.
8. **The counter desk.** [`lib/desk/server.ts`](lib/desk/server.ts) keeps the desk hidden unless it is set up. [`app/[desk]/Desk.tsx`](app/%5Bdesk%5D/Desk.tsx) is the clerk's screen.

## Glossary

| Word | Meaning | In the code |
|---|---|---|
| **Skill, pack** | One form, as data: its gates, papers, fields and print layout. No form has code of its own | `skills/*.json`, `lib/skills.ts` |
| **Gate** | A yes/no rule question that decides whether the form fits ("Is the child's birth registered in Ahmedabad?"). A "no" stops and says why | `gates`, the `GATES` step |
| **Field** | One detail the form asks for: a registration number, a name, a date, an amount or a short text | `fields`, the `FIELDS` step, `lib/engine/fields.ts` |
| **Papers, docs** | The documents the person brings to the counter. Not this repo's `docs/` folder | `documents`, the `DOCS` step, pictures in `public/docs/` |
| **Alternative** | A paper the counter may take in place of a listed one (a ration card for an electricity bill as address proof). Offered only if [`docs/papers-sources.md`](docs/papers-sources.md) lists it | `alternatives`, `skills/papers.json`, `lib/engine/alternatives.ts` |
| **Read-back** | Mitra says a value back ("R-U-D-R-A, Rudra Mahendrabhai Patel. Correct?") and keeps it only after a yes | `readback.*` in `i18n/`, `lib/engine/prompts.ts` |
| **Fast path** | A turn that code answers at once with no model call: a plain yes or no, a language name, a bare command, a tap, or a number or date the field's parser accepts | `routeTurn` in `lib/turn/route.ts` |
| **Check-in** | A sentence said to Mitra herself ("can you hear me?", "thank you", "wait"). She answers with a fixed line and asks the waiting question again | `lib/checkin.ts`, `CHECKIN_FAQ` in `lib/faq.ts` |
| **Hand-off, desk helper** | Mitra hands the person to a member of staff at the centre: after a failed rule, a missing paper the form cannot do without, repeated misses, or on request. The screen shows "Helper needed"; nothing is sent anywhere | `components/Handoffs.tsx` |
| **Token** | The 4-digit number the person tells the clerk. It finds their form on the counter desk | `lib/submit/token.ts`, `app/token/` |
| **Counter desk** | The clerk's screen, at an unlisted address (`COUNTER_PATH`) with a staff sign-in | `app/[desk]/`, `lib/desk/`, `components/desk/` |
| **Sealing** | Encrypting a sent form on the server before it is stored (AES-256-GCM). Only the desk's signed-in routes open it | `lib/seal.ts`, `lib/adapters/store/sealing.ts` |

## Run it in one command

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` and no keys are needed. Without Docker: `npm install && npm run dev` (Node 22).

Use Chrome or Edge and allow the microphone. Press the big mic and speak, or tap a service from the list. Everything also works by tapping, the keypad and the typing box. A small keyboard icon in the corner of every step opens the typing box; while it is open it stays for each next question, already focused, and Mitra stops listening by herself until the mic is tapped again.

To try the counter desk too, make a password hash (type a password of 12 or more characters; it is not shown), then start with it:

```bash
node scripts/hash-password.mjs          # or: npm run hash-password. Prints scrypt:<salt>:<hash>
COUNTER_USERS='desk1:scrypt:<salt>:<hash>' COUNTER_PATH='<your-own-segment>' docker compose up --build
```

`COUNTER_PATH` is the desk's address, one segment of 8 to 64 letters, digits, `-` or `_` that you make up (say `desk-` and a few random characters). Then sign in at **http://localhost:3000/&lt;your-own-segment&gt;** as `desk1` with that password. Without Supabase settings the sent forms are kept in the server's memory (lost on restart); see [Counter desk and Supabase](#counter-desk-and-supabase).

To see the desk without setting anything up, open **http://localhost:3000/desk-demo**: sample forms, any sign-in works, and nothing is saved.

## Install on a phone

Form Mitra installs like an app: its own icon on the home screen, full screen, no browser bar.

- **Android, or a laptop with Chrome or Edge:** on the first screen, tap the small **Add to home screen** button in the top bar (**Install app** on a laptop), or use the browser's menu.
- **iPhone or iPad:** open it in Safari and tap the same button for the two steps: **Share**, then **Add to Home Screen**. iOS has no install prompt a page can open.
- **Long-press the icon** to start straight in Gujarati, Hindi or English.

After one visit the first screen opens even with no internet; listening, Mitra's server voice and sending the form still need it. Installing needs https, or this computer (`npm start`, `docker compose up` at http://localhost:3000). Opened over plain http from another device on the network, the app works as a web page but does not install.

## What it depends on, and what happens if it goes away

Every vendor is an optional upgrade behind an adapter in [`lib/adapters/`](lib/adapters). **The default is the fallback**, so a missing key, an expired quota or an outage never stops a citizen mid-form.

| Job | With no keys (default) | With an optional key | If the vendor fails or gets costly |
|---|---|---|---|
| Listening | Browser speech recognition | [Sarvam](https://www.sarvam.ai) `saaras` speech to text, tuned for Indian languages | Falls back to the browser after 6 s; swapping vendor is a one-file change |
| Speaking | Browser speech synthesis | Sarvam `bulbul` voices per language | Slow lines are said in the browser voice; fixed lines are cached for the next applicant |
| Understanding | Local rules: yes/no, numbers, dates, names, commands, questions, in all three languages and Hinglish | Claude (Haiku 5.5 by default), Gemini or Groq, chosen by `LLM_PROVIDER` | Timeout, error or low confidence: the local rules answer. Plain yes/no, numbers and dates never call a model |

A feature with no key says "key not set" and the app carries on. `GET /api/health` shows which upgrades are on and never shows a key.

A vendor that hangs rather than failing fast would make every turn wait the full timeout. So after two failures in a row (no answer in time, no connection, or a server error), the browser tab skips that service for two minutes and uses the fallback at once, then tries it once more: an answer brings it back, another failure skips it again ([`lib/breaker.ts`](lib/breaker.ts)). The "not reachable right now" note shows meanwhile.

**Keys in practice.** The [live demo](https://form-mitra-alpha.vercel.app/) runs with the Sarvam and model keys set in the host's environment, and the team uses a local `.env` with real values. Neither is ever committed: git ignores `.env`, a pre-commit check blocks secrets, and [`.env.example`](.env.example) lists every variable with an empty placeholder. To turn the upgrades on, copy it to `.env` and fill in your own keys.

**The model never decides.** It may label a sentence, copy out what was said and reword prepared answers it cites. Eligibility, validation, every state change, the read-backs and the printout are plain, tested code in [`lib/engine/`](lib/engine). Model output is checked by [`sanitize()`](lib/adapters/sanitize.ts) and the [guards](lib/adapters/guards.ts) before anything is said.

## Stack, tests, privacy and security

| | |
|---|---|
| **Stack** | Next.js 14 (App Router), TypeScript, plain CSS. Supabase (optional, over its REST API) holds forms waiting at the counter; without it they are kept in the server's memory |
| **Tests** | 2538 tests in 106 files: engine, parsers, speller, every form pack, translation completeness, adapter contracts (the Supabase store against exact PostgREST requests), the counter's sign-in and routes, privacy, routing, paper help and alternatives, keyboard mode. A 670-phrase Gujarati/Hindi/English set must pass 90% (668 pass) |
| **CI** | Typecheck, lint, tests, a production build with no environment, a check that no browser file carries the encryption code (or, on the applicant's pages, the desk's texts), and the Docker container started with no `.env` |
| **Privacy** | The conversation lives in `sessionStorage`, wiped after the token or print screen, after 5 idle minutes or for a new applicant. Only the confirmed answers and the papers list go to the counter, encrypted on the server before they are stored (AES-256-GCM, `FORM_DATA_KEY`) and decrypted only for a signed-in clerk, and they are deleted within 24 hours (an hour after the clerk marks them done). Audio, transcripts and personal values are never logged. Aadhaar and mobile numbers are keypad-only and never sent to the counter, put in the QR or URL, or logged. The service worker keeps only the app's static files and pages, the same for everyone: no answers, no API replies, nothing of the desk |
| **Security** | Keys only on the server, an origin check on API routes, per-route rate limits, CSP and a microphone-only permissions policy. Every sent form is checked again on the server. The counter desk needs a staff sign-in (scrypt or constant-time password check, rate-limited, a signed httpOnly cookie), and its table has row level security with no policies, so only the server's key can read it |

## Demo

▶ **Demo video:** https://youtu.be/jXG3mmYQz1Q · 🔗 **Live:** https://form-mitra-alpha.vercel.app/

## Pitch deck

📄 [Form Mitra pitch deck (PDF)](docs/Form-Mitra-Pitch-Deck.pdf): problem and solution, who it is for and how many, what it depends on, and the launch plan.

## The team

**Team Pijjo-bhaave**

- Kunj Kanzariya
- Priya Jani
- Anurag Bansal

## License

MIT. See [LICENSE](LICENSE).

---

# Engineering notes

The rest of this file is for people working on the code.

## What it does

| Step | What happens |
|---|---|
| Welcome and request | Mitra greets; the person says what they need. The model (or, with no key, keywords in all three languages) picks the form, and Mitra confirms it, or asks which one when several fit |
| Gates | Yes/no rule questions. A "no" says why and stops; Mitra offers the desk helper and the answer can still be changed |
| Papers | One card with the form's papers. For a missing one, Mitra says why the form asks for it, then what may be brought instead, or puts it on the checklist |
| Fields | One question at a time, with the paper drawn and the part to read highlighted. Every value is read back (names spelled) and kept only after a yes |
| Review | The whole form with ticks. Tap a row or say "change the name" to go back to one field |
| Send | The confirmed answers and the papers list go to `/api/submit`, which checks them again and answers with a 4-digit token. The token screen says it digit by digit and wipes the session three minutes later. If sending fails, Mitra offers to try again or to print |
| Print | The fallback: a SAMPLE-marked form with a box to sign, a QR code of non-sensitive fields and the papers checklist, then a two-minute countdown back to the start |
| Counter desk | Staff sign in at `/<COUNTER_PATH>`, type the token or pick from the waiting forms, see the whole form, then Mark done or Print |

At any step the person can ask a question, check in with Mitra ("can you hear me?"), ask her to wait, ask what else can be brought instead of a paper, change an answer, or switch language. Mitra answers and asks the waiting question again. Aadhaar and mobile numbers are never asked for by voice.

**How each kind of sentence is handled, with examples in all three languages, is in [docs/behaviour.md](docs/behaviour.md).**

## Architecture

One Next.js app. The browser does the conversation; the server wraps optional vendors and keeps sent forms for the counter. Where each part lives is in the [code map](#code-map).

```mermaid
flowchart LR
  subgraph browser["Browser (phone or tablet)"]
    ui["Screens<br/>app/start/page.tsx, components/start"]
    turn["One turn<br/>lib/turn/ (fast path or model)"]
    engine["Conversation engine<br/>lib/engine/ (state machine)"]
    local["Local understanding<br/>lib/intents/, parsers, speller"]
    voice["Voice layer<br/>lib/voice/"]
    store[("sessionStorage<br/>wiped after the token screen")]
  end
  subgraph server["Next.js server"]
    mw["middleware.ts<br/>origin check"]
    api["API routes<br/>health, stt, say, interpret"]
    sub["/api/submit<br/>checks the form again"]
    capi["/COUNTER_PATH/api/*<br/>staff sign-in"]
    ad["Adapters<br/>lib/adapters/"]
  end
  desk["Counter desk at /COUNTER_PATH<br/>app/[desk] (staff)"]
  ui --> turn
  turn --> local
  turn --> engine
  engine --> local
  ui --> voice
  engine --> store
  voice -->|"browser speech, or"| api
  turn -->|"every sentence but the fast path"| api
  api --> mw
  api --> ad
  ad --> sarvam["Sarvam<br/>speech to text, text to speech"]
  ad --> llm["Claude, Gemini or Groq<br/>understand each sentence"]
  ui -->|"confirmed form"| sub
  sub --> ad
  desk --> capi
  capi --> ad
  ad --> db[("Supabase table, or memory<br/>deleted within 24 h")]
```

### What happens in one turn

1. **Listen.** One tap opens the microphone. Silence ends the turn: 0.6 s after a yes/no question, 0.8 s by default, 1.5 s for a name (`lib/thresholds.ts`).
2. **Hear.** Browser recognition, or Sarvam when its key is set. The language is always sent, never guessed.
3. **Fast path: no model call.** Code answers at once when the sentence is plain: a yes or no where one is expected, a language name, a bare command, a check-in, a tap or keypad entry, or a number or date the field's parser accepts (`routeTurn` in `lib/turn/route.ts`). A sentence with a hidden Aadhaar or mobile number is never sent.
4. **The model, for everything else.** With a key, the model labels the sentence, copies out values and rewords prepared answers it cites. Its reply passes `sanitize()` (`lib/adapters/sanitize.ts`) and the guards (`lib/adapters/guards.ts`). With no key, on a timeout, an error or low confidence, the offline rules (`lib/intents/`) decide.
5. **Validate in code.** Registration numbers, dates and names are parsed and checked by code (`lib/parsers.ts`), including every value the model copied out. Only the engine changes state (`step()` in `lib/engine/step.ts`).
6. **Read back and confirm.** Every value is said from the language file's template, names spelled, and kept only after a yes. After two failed tries the screen offers big yes/no buttons or the keypad.
7. **Speak the next question.** A pre-recorded clip if present, else the server voice, else the browser voice. Likely next lines are made ready before they are needed.

**Latency.** One model call took a median of about 1.6 s warm on Claude Haiku 5.5 (3.7 to 4.8 s cold); the fast path takes none. When a model call runs long, Mitra says a short holding line ("Okay…") so the wait is not silent, and Claude reads the form's instruction from the prompt cache.

Every rule and threshold of the turn, the speed work and the per-turn timing log (`?debug=1`) are in [docs/behaviour.md](docs/behaviour.md#one-turn-step-by-step).

## Why it is built this way

- **Code decides; the model reads and rewords.** Eligibility, validation, state changes, read-backs and the printout are plain, tested code. A model may label a sentence, copy out what was said, and reword prepared texts it cites; nothing more.
- **Works with no keys.** A civic-services tool should not stop because a vendor key expired or a quota ran out. Every upgrade has a fallback, and the fallback is the default.
- **Skills are data.** A new form is a JSON file and its sentences. The engine and screens do not change.
- **Private by design.** The conversation lives in `sessionStorage` and is wiped when the token or print screen's countdown ends (or at once with "Start now"), after five idle minutes, or for a new applicant. What reaches the counter is only what the person confirmed: the answers (never an Aadhaar or mobile number), the papers list, the language and the token. No audio, no transcript, nothing unconfirmed. It is deleted within 24 hours (`SUBMISSION_TTL_HOURS`, at most 24), or an hour after the clerk marks it done, and only the server and signed-in staff can read it. Audio and transcripts are never written to logs. Aadhaar and mobile numbers are keypad-only and are never put in the QR code.
- **One question at a time, always confirmed.** A wrong spelling on a certificate is expensive, so nothing is stored until it is read back and confirmed.
- **Vendors behind adapters.** Swapping a vendor, or testing without one, is a one-file change.

Considered and not chosen: accounts for applicants, or keeping forms longer than a day (the counter needs a form only until the person reaches it, so nothing else is kept), letting the browser write to the database (it would need a key in the page; the server writes, with row level security shutting everyone else out), a real-time voice agent (each turn is one short request, which survives poor mobile data), a model that fills the form itself (it could invent a value), and letting the browser call vendors directly (it would expose keys).

## Before this goes live

The demo shape is the one to keep. These should change before real centres rely on it:

1. **Real rules.** Gates, documents and the registration-number format are illustrative. Replace them with the municipal corporation's published rules, and get the Gujarati and Hindi wording reviewed by native speakers.
2. **Measure on real voices.** The phrase set is typed text. Record real speakers in a noisy hall and grow the set from those.
3. **Per-centre limits and alerts** on the speech and model routes, and error reporting.
4. **Consent notice** before the microphone opens, in the person's language.
5. **Accessibility audit** with real users: low literacy, low vision, older adults.
6. **Optional record of completions** (counts only, no personal data) to measure time saved and corrections avoided.
7. **Counter desk for real centres.** Serve it over https only, give each clerk their own name in `COUNTER_USERS` (hashed with `npm run hash-password`), and give each centre its own deployment or table, since every signed-in clerk sees every waiting form. The rate limits are per server process: behind several instances, put limits at the proxy too.

## Setup and environment

Nothing is required. To turn on the optional upgrades, copy `.env.example` to `.env` and fill in any of:

| Variable | Needed for | Default |
|---|---|---|
| `SARVAM_API_KEY` | Better Gujarati and Hindi listening, and a better voice | none: browser speech |
| `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL` | Choosing the vendor's models | built-in defaults; check the vendor's current docs |
| `SARVAM_TTS_SPEAKER`, `SARVAM_TTS_SPEAKER_GU`, `SARVAM_TTS_SPEAKER_HI`, `SARVAM_TTS_SPEAKER_EN` | The voice used when none was picked in the app's voice sheet. `SARVAM_TTS_SPEAKER` sets one voice for every language; a per-language setting must be a voice listed in `lib/voices.json` and wins over it | one per language from `lib/voices.json`: `pooja_gu_conversational`, `aparna_hi_customer`, `aparna_en_companion` |
| `SARVAM_TTS_TEMPERATURE` | How expressive the Sarvam voice is, 0.01 to 1 | the vendor's default (0.6) |
| `LLM_PROVIDER` | `none`, `gemini`, `groq` or `anthropic` | `none` |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Claude understanding of every sentence but the fast path, with prompt caching. The model must accept `effort` and a JSON schema (structured outputs) | `claude-haiku-5-5` |
| `ANTHROPIC_MODEL_SMART` | An optional second Claude model (for example `claude-sonnet-5-5`, with the server-side refusal fallback) for questions, changes and long sentences only; every other turn stays on `ANTHROPIC_MODEL` | none: off |
| `ANTHROPIC_THINKING`, `ANTHROPIC_EFFORT`, `ANTHROPIC_CACHE_TTL` | Claude's thinking (`off` or `adaptive`; off sends `disabled` to Haiku 5.5 and `between_tools` to Sonnet 5.5), effort (`low` or `medium`) and how long the cached instruction lives (`5m` or `1h`). Compare settings with `npm run doctor -- --turns --compare`; the defaults are `ANTHROPIC_DEFAULTS` in `lib/env.ts` | `adaptive`, `low`, `1h` |
| `ANTHROPIC_TIMEOUT_MS` | How long one Claude call may take before the offline rules answer; at most `LLM_TIMEOUT_MS` | `LLM_TIMEOUT_MS` |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_THINKING` | Gemini understanding of every sentence but the fast path. Use a fast model (`npm run doctor -- --models` times them) | `gemini-flash-lite-latest` |
| `GROQ_API_KEY`, `GROQ_MODEL` | Groq understanding of every sentence but the fast path | `openai/gpt-oss-20b` |
| `LLM_TIMEOUT_MS` | How long the server waits for the model before falling back to local matching. The browser reads it from `/api/health` and waits 1 s longer | `6000` |
| `RATE_LIMIT_STT_PER_MIN`, `RATE_LIMIT_SAY_PER_MIN`, `RATE_LIMIT_INTERPRET_PER_MIN` | Calls per minute per address, each route with its own bucket: listening (`/api/stt`), the server voice (`/api/say`, one call per line Mitra says) and the model (`/api/interpret`). The defaults cover one fast session on a tablet behind a shared address. A single `RATE_LIMIT_PER_MIN` for every route is not read (`npm run doctor` says so if it is set) | `60`, `240`, `120` |
| `TRUST_PROXY` | How many proxies in front of the app add themselves to `X-Forwarded-For`, 0 to 5. The per-address limits count the address that many hops from the right, never the left one a client can write; see [Behind a proxy](#behind-a-proxy) | `1` on Vercel, else `0` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Keeping forms sent to the counter in a Supabase table (both or neither). The URL is `https://<project>.supabase.co`; the key is the project's secret (service-role) key, server only | none: kept in the server's memory |
| `FORM_DATA_KEY` | The key every form kept for the counter is encrypted with: 32 random bytes in base64, made with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Required with Supabase**: without a valid one nothing is saved (the person is told the form could not be saved), so no form is ever stored unencrypted. See [Encryption at rest](#encryption-at-rest) | none: the in-memory store makes a random key at start |
| `FORM_DATA_KEY_PREVIOUS` | Only while rotating `FORM_DATA_KEY`: the old key, used to read forms written with it, never to write | none |
| `COUNTER_USERS` | Staff who can sign in to the desk: `desk1:scrypt:...,desk2:scrypt:...`, each hash from `npm run hash-password`. A password written out in place of a hash must be at least 12 characters; a shorter one cannot sign in | none: no counter desk |
| `COUNTER_PATH` | The desk's unlisted address, `/<COUNTER_PATH>`: one segment of 8 to 64 letters, digits, `-` or `_`, picked by you and kept out of commits (the commit guard treats it as a secret). The desk exists only when this and `COUNTER_USERS` are both set; otherwise that address, and every other one, is an ordinary 404 | none: no counter desk |
| `COUNTER_SESSION_SECRET` | Signs the desk's sign-in cookie; at least 32 characters | derived from `COUNTER_USERS` |
| `SUBMISSION_TTL_HOURS` | How long a sent form is kept, 1 to 24 hours (a form marked done goes an hour later) | `24` |

Keys stay on the server. Nothing here starts with `NEXT_PUBLIC_`.

### Counter desk and Supabase

The token screen and the counter desk work with no setup: forms are kept in the server's memory. That is fine for a demo or one container, but they are lost on a restart and not shared between server instances (a serverless host runs several). For anything else, use Supabase:

1. Create a Supabase project. In the SQL editor, run [`supabase/migrations/20261209000000_counter_submissions.sql`](supabase/migrations/20261209000000_counter_submissions.sql), then [`supabase/migrations/20261212000000_counter_sealed.sql`](supabase/migrations/20261212000000_counter_sealed.sql) (or `supabase db push`, which runs them in that order). The first makes the `counter_submissions` table with a unique token, row level security on and no policies, and the `pg_cron` purge that keeps the 24-hour promise (see [Deleting forms](#deleting-forms)); the second adds the encrypted form and the `counter_submit_sealed` function that saves one in one transaction (only the secret key may call it). Run them again after updating the app: they are safe to repeat.
2. In Project Settings → API Keys, copy the project URL and the **secret** key (`sb_secret_…`, or the legacy `service_role` key). Never the publishable or anon key, and never in a variable starting with `NEXT_PUBLIC_`.
3. Make the encryption key once: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
4. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `FORM_DATA_KEY`, `COUNTER_USERS` and `COUNTER_PATH` in `.env` or the host's environment, and restart. Without `FORM_DATA_KEY` every send fails on purpose.
5. Run `npm run doctor`: it reads the table once with the key (no row is printed), checks that the `counter_submit_sealed` function is there and that `FORM_DATA_KEY` is a valid key, and checks `COUNTER_USERS` and `COUNTER_PATH` (without printing any of them).
6. Open `/<COUNTER_PATH>` and sign in. Send a form from the main screen; it appears on the desk within a few seconds.

### Encryption at rest

Every form kept for the counter is encrypted on the server before it is stored, in Supabase and in memory alike (`lib/seal.ts`, used only by `lib/adapters/store/sealing.ts`):

- **What is sealed:** everything about the person, as one AES-256-GCM envelope per form: which form it is, the language, every answer (both spellings of a name) and the papers. A fresh random IV for every write; the envelope names its key by a short fingerprint (`kid`) and is bound to its row's submit key, so it cannot be moved to another row. Two keys are derived from `FORM_DATA_KEY` with HKDF: one encrypts, one makes the content MAC.
- **What stays plain:** only what the database needs to work: the row id, the submit key (a SHA-256 of the browser's random id), the 4-digit token (random, to find the form), the status, the times, the clerk's name (staff, not the applicant), "sent again", and `content_mac`, a keyed HMAC of the sealed content with which the database tells "the same form sent again" from a changed one without decrypting. The form and language are sealed too: the desk's list is decrypted on the server (at most 300 rows), so nothing needs them in the clear.
- **Who decrypts:** only the desk's signed-in routes (list, open, mark done). Saving never decrypts and never returns the form. A form that cannot be decrypted (changed in storage, or written with a key the server no longer has) shows on the desk as "This form can't be opened", with its token and times; it can still be marked done. Logs carry codes only.
- **No key:** with Supabase set and no valid `FORM_DATA_KEY`, nothing is saved and the desk cannot open forms (`npm run doctor` says why); a form is never stored unencrypted. Without Supabase, the in-memory store uses a random key made at start, so the app works with no settings at all.
- **Rotating the key:** make a new key; set it as `FORM_DATA_KEY` and the old one as `FORM_DATA_KEY_PREVIOUS`, and deploy. New forms use the new key; forms still kept are read with the old one. Remove `FORM_DATA_KEY_PREVIOUS` 25 hours later (every older form is gone by then). If a key is lost, only the forms waiting at that moment are lost: the person fills the form again.
- **Rows from before encryption** (the 24 hours before the switch) are still read from their plain columns. The migration says when those columns can be dropped.

### Behind a proxy

The per-address limits (listening, voice, model, sending a form, signing in) need the address the request really came from. A client can put anything in `X-Forwarded-For`, so the app never reads its left end: `middleware.ts` sets the header aside, Next fills it with the connection's own address, and `TRUST_PROXY` says how many proxies in front of the app each appended the address they saw. The app counts the address that many hops from the right.

- Reached directly (`next start`, `docker compose up` with the port published): leave `TRUST_PROXY` unset (`0`). With Docker Desktop's port publishing every client may arrive from the same gateway address; the per-address limits then act as one shared limit.
- Behind one reverse proxy (nginx, Caddy, a cloud load balancer) that appends to `X-Forwarded-For`: `TRUST_PROXY=1`, and make sure the app can be reached only through the proxy. Two proxies in a row: `2`.
- On Vercel the default is `1`.

Some limits do not depend on the address at all: wrong passwords per staff name and for all names together (20 and 100 in 10 minutes), and sent forms for all addresses together (100 a minute, 1,000 an hour). They are per server process, like the others.

### Deleting forms

"Deleted within 24 hours" depends on a purge that runs whether or not anyone uses the app. The migration sets it up: it turns on `pg_cron` where the database allows it (Supabase does) and schedules a delete of expired rows every 15 minutes (job `form-mitra-purge`). Where `pg_cron` cannot be turned on, the SQL editor shows a notice instead: turn it on in Database → Extensions and run the migration again. Without it, expired rows are deleted only when the desk is used (its list or a token lookup), so a form sent before a quiet weekend could stay longer than promised. The in-memory store (no Supabase) deletes on use too, and loses everything on a restart.

Backups are outside this promise. Supabase's backups (daily backups and point-in-time recovery, on the plans that have them) keep copies of the database for their own retention period, so a deleted form can still sit in a backup for that long. Check your plan's retention, say so in the centre's privacy notice, and keep this table in a project of its own if other data needs longer backups.

The desk is meant for https: over https the sign-in cookie is `Secure`; on plain http (local development, a LAN demo) it cannot be, so it is left off there.

## Checks

```bash
npm run doctor     # tests the keys in .env against the real services
npm run doctor -- --voices   # asks Sarvam to speak with every voice listed in lib/voices.json
npm run doctor -- --routing  # offline, no key: which of ~100 sample sentences (gu/hi/en, Hinglish) at every step the app answers in code and which go to the model, and why
npm run doctor -- --turns    # sends 13 dummy sentences (gu/hi/en) through the app's own model adapter: label, value, cited texts, time, cache reads
                             # add --show-text to print the model's answers for those dummy sentences
                             # Claude settings: --model <id> --thinking off|adaptive --effort low|medium --smart <id>
npm run doctor -- --turns --compare   # about 25 labelled dummy turns on several Claude setups, interleaved, after a warm-up:
                             # accuracy, median and p90 time, answers kept, tokens and cache reads per setup, side by side
                             # --configs "haiku:off:low,sonnet:adaptive:low,haiku:off:low+sonnet" picks the setups; --repeat 3; --no-warm
                             # --set hard: about 30 messy turns (or --set all); --show-answers prints each setup's
                             # answers and acknowledgement ids per turn, and what the guards dropped and why
npm run hash-password        # asks for a counter password and prints the scrypt hash to put in COUNTER_USERS
npm run typecheck
npm run lint
npm test
npm run eval                 # the phrase set alone, with each miss listed
```

`npm test` runs the logic tests, the translation checks (every key present in all three languages, with the same placeholders, and every text a skill refers to), the adapter contract tests with a fake network (the Supabase store against exact PostgREST requests), the counter's sign-in and routes, the origin check, and the phrase set. CI runs these plus a production build with no environment and `npm run check:chunks` on it, and starts the container.

The doctor's code is in `scripts/doctor.mjs`, with `scripts/doctor-routing.ts` and `scripts/doctor-turns.ts`.

### The phrase set

`tests/eval/phrases.json` holds 670 phrases in Gujarati, Hindi and English with what each should produce: requests, yes/no, interruptions, language switches, papers, registration numbers (typed, spoken, keyed, in Gujarati and Devanagari digits), dates and names. It must pass at least 90%, and 668 of 670 pass today. `npm run eval` runs it alone and lists each miss. The phrases are typed, so grow them from real recordings.

Two git hooks switch on with `npm install`: a secret check before each commit, and typecheck, lint and tests before each push.

## Add a form

1. Add `skills/<form>.json` (gates, documents with the words people use for them, fields, print layout) and its texts in `i18n/`. A document may list `alternatives`: kinds of paper from `skills/papers.json` the counter may take in its place, only as [`docs/papers-sources.md`](docs/papers-sources.md) records them, and said with a `kb.<paper>.alt` text that ends "the counter decides". Every document has a `needKey`: one sentence that says what the form asks it for ("…is asked for as proof of your address."), said before what can be brought instead or that nothing is; papers asked for the same reason in the same words share one (`need.aadhaar`).
2. Register it in `lib/skills.ts`.
3. List it in `skills/index.json`, the catalogue on the welcome screen: category, office, `status` and the words people use for it. A service that is only listed (`"planned"`, no pack) gets an honest "I can't fill this yet; the counter can help", never rules or papers. The welcome screen shows the categories first and a category's forms on a tap; a new category needs an `icon` (a name from `CATEGORY_ICONS` in `components/Catalogue.tsx`) and a `descriptionKey`, the one line on its card, and an existing category's line may need a word for the new form.
4. Add its sentences to `i18n/gu.json`, `hi.json` and `en.json`. `npm test` fails if one is missing.
5. Give each paper a picture and each field a box to look at, as below.

## Document pictures

"Show where it is" and the paper tiles use one picture per kind of paper, kept in `public/docs/` and listed in `public/docs/index.json`:

```json
"birth_certificate": { "file": "birth_certificate.svg", "width": 1000, "height": 1000 }
```

- **Add or replace a picture.** Put the file in `public/docs/` (SVG, PNG, JPEG or WebP, a lower-case name such as `pan_card.jpg`, under 400 KB: about 1200 px on the long side is plenty) and point the entry at it with the file's real width and height in pixels. No code changes. `npm test` checks that the file exists and that its size matches the entry, because the highlight box is placed by it.
- **Specimens only.** A photo must be a published specimen or have every personal detail covered: never a real person's name, number, address or face. No State Emblem and no government or company logos. The app stamps SAMPLE over every picture, and the drawings carry a faint SAMPLE of their own.
- **Which picture a paper shows.** A document in a skill shows the picture with its own id, or the one named by its `"picture"` (both Aadhaar papers use `aadhaar_card`). A paper with neither shows `generic`.
- **Point a field at the right spot.** Give the field `"where": { "doc": "<document id>", "box": [left, top, width, height] }`, in percent of the picture: measure the spot in pixels and divide by the picture's width (left, width) or height (top, height). A field with nothing to look up has no `where`. After replacing a picture, check the boxes that point at it. `npm test` fails if a box leaves its picture or names a paper the skill does not list.

## Service worker and privacy

`public/sw.js` makes the app installable and quick to open, and opens it offline after one visit. It is registered only by a production build, only over https or on localhost, and only from the app's first screen (`components/ServiceWorker.tsx`, inside `components/InstallApp.tsx`). The rules (tested on the real file in `tests/app/service-worker.test.ts`):

- **It answers only what it knows:** GET requests from this site for the applicant's pages, opened directly (`/start`, `/token`, `/print`), and the static files under `/_next/static` (code, styles, fonts), `/icons`, `/mitra`, `/audio` and `/docs`.
- **Everything else goes straight to the network, untouched:** every POST, `/api/...`, the counter desk at `/<COUNTER_PATH>` and its API, the landing page `/`, `/desk-demo`, and any request marked no-store or for a byte range. No address the worker answers can be a `COUNTER_PATH` (`lib/env.ts` refuses them).
- **Only files that are the same for everyone are kept:** a reply is kept only if it is a 200 from this site, not redirected and not marked no-store, and only if one of the applicant's pages asked for it, so the landing page's and the desk's own files never enter Cache Storage. The pages are static and kept without their query; the person's answers live in `sessionStorage` and never pass through the worker.
- **Pages: the network first.** If it fails, or is slower than 4 seconds while a copy is kept, the kept copy opens; a page never kept opens the kept `/start`. **Static files: the cache first.**
- **One cache per build** (`form-mitra-<build id>`, from `/sw.js?v=<build id>`, set in `next.config.mjs`). A new build's worker waits while the old one serves open pages, so nobody is cut off mid-form; the next fresh load of `/start` lets it take over, and the old caches are deleted. `sw.js` is served with `no-cache`, and the CSP allows it (`worker-src 'self'`).
- **To take it away,** replace `public/sw.js` with a worker that deletes its caches and calls `self.registration.unregister()`: deleting the file alone leaves installed copies running.

`app/manifest.ts` keeps `id` `/` (copies already installed keep their identity), `scope` `/`, no orientation lock (tablets at a desk stand in landscape), the palette's page and navy colours, a shortcut per language and two screenshots of the first screen (`public/screenshots/`, to take again when that screen changes).

## Routes

| Route | What it is |
|---|---|
| `/` | The landing page: the story of one visit, in Gujarati, Hindi or English, with two doors (Start a form, Staff sign-in). It reads with JavaScript off; wide screens with motion allowed get the scroll story |
| `/start` | The app (`/start?lang=gu`, `hi` or `en` opens it in that language) |
| `/token` | The end screen after sending: the 4-digit token, said aloud, and the papers to bring |
| `/print` | The print sheet, the fallback |
| `/desk-demo` | A demo of the counter desk with sample forms: any sign-in works, nothing is sent and no form data is saved |
| `/<COUNTER_PATH>` | The real counter desk, for staff. One top-level segment, `app/[desk]`, that answers 404 unless it equals `COUNTER_PATH`; its API is under it (`app/[desk]/api`) and its words are in `i18n/desk.{gu,hi,en}.json`, loaded only there |
| `/api/health`, `/api/stt`, `/api/say`, `/api/interpret`, `/api/submit` | Which upgrades are on, listening, the server voice, the model, and sending a form to the counter |

## Rules that hold everywhere

- Vendor keys live only in server environment variables.
- Audio and transcripts are never written to logs.
- Conversation state changes only in the engine (`lib/engine/`).
- A model's output is untrusted input; it can never change state, validation or eligibility.
- Aadhaar and mobile numbers are never asked by voice, never put in the QR and never sent to the counter.
- What the counter keeps is deleted within 24 hours, and only the server can read the table.
- Each vendor sits behind one adapter, so a fallback or a test double is a one-file swap.

See [CONTRIBUTING.md](CONTRIBUTING.md) for commits and branches, and [docs/](docs) for the behaviour in detail, the papers' sources and the project's history.
