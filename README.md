# Form Mitra

A voice-led, visually guided helper that fills civic-centre forms with people who find forms hard: it asks one question at a time in Gujarati, Hindi or English, shows the right part of the document, reads every answer back, and prints a ready-to-sign sample form with a checklist of papers to bring.

Two services so far: **birth-certificate name correction** and **income certificate** (Ahmedabad). Each is one JSON file. Built for the Scaler × Wispr "India Runs on Voice" hackathon, Track 1.

> Demo only. All data is dummy, the rules are illustrative, and nothing is submitted anywhere. The printout is marked SAMPLE.

## Try it (no keys needed)

```bash
docker compose up --build
```

Open http://localhost:3000. Without Docker: `npm install && npm run dev`.

Use Chrome or Edge, and allow the microphone. Press the big mic and say what you want ("મારે જન્મ દાખલામાં નામ સુધારવું છે"), or use the buttons, the keypad and the typing box. Everything works by tapping too.

The app starts and works with **no `.env` file**:

| Feature | With no keys | With optional keys |
|---|---|---|
| Listening | Browser speech recognition | Sarvam speech to text |
| Speaking | Pre-recorded clips if present, else browser speech synthesis | Sarvam text to speech |
| Understanding | Local matching of yes/no, numbers, dates, names and interruptions | Gemini, Groq or Claude for unclear speech |
| Anything else | Tap, type, keypad, date picker | – |

A feature that needs a key answers "key not set" and the app falls back by itself. `GET /api/health` shows which upgrades are on, and never shows a key.

## What it does

| Step | What happens |
|---|---|
| Welcome and request | Mitra greets; the person says what they need. Understood by keywords in all three languages |
| Gates | Yes/no eligibility questions. A "no" explains why and stops |
| Documents | One card with the three papers. "Do you have these?" A missing paper goes on the checklist |
| Fields | One question at a time, with the document drawn and the asked part highlighted. Registration number, child's name (shown in Gujarati and English, with two boxes to correct either by hand) and date of birth; for the income certificate also the amount and purpose. Every value is read back and needs a yes before it is kept. A value said early (a name and a date in one sentence) is remembered and read back when its turn comes |
| Review | The whole form with ticks. Tap or say "change the name" to go back to one field |
| Print | A SAMPLE-marked form, a QR code of non-sensitive fields, and a checklist of papers |

At any point the person can say "what is this?", "why?", "I don't have it", "go back", "repeat" or "slowly", or switch language. Aadhaar and mobile numbers are never asked for by voice.

## Architecture

One Next.js app. The browser does the conversation; the server only wraps optional vendors.

```mermaid
flowchart LR
  subgraph browser["Browser (phone or tablet)"]
    ui["Screens<br/>app/page.tsx, components"]
    engine["Conversation engine<br/>lib/engine.ts (state machine)"]
    local["Local understanding<br/>intents, parsers, speller"]
    voice["Voice layer<br/>lib/voice.ts"]
    store[("sessionStorage<br/>cleared after print")]
  end
  subgraph server["Next.js server (optional features only)"]
    mw["middleware.ts<br/>origin check"]
    api["API routes<br/>health, stt, say, interpret"]
    ad["Adapters<br/>lib/adapters"]
  end
  ui --> engine
  engine --> local
  ui --> voice
  engine --> store
  voice -->|"browser speech, or"| api
  ui -->|"unclear speech only"| api
  api --> mw
  api --> ad
  ad --> sarvam["Sarvam<br/>speech to text, text to speech"]
  ad --> llm["Gemini, Groq or Claude<br/>label unclear speech"]
```

| Part | Where | Job |
|---|---|---|
| Engine | `lib/engine.ts` | The fixed state machine `WELCOME → REQUEST → GATES → DOCS → FIELDS → REVIEW → PRINT`. The only place conversation state changes |
| Skills | `skills/*.json` | Each form is data: gates, documents, fields, validators, print layout. No form-specific app code |
| Text | `i18n/{gu,hi,en}.json` | Every spoken and shown sentence |
| Understanding | `lib/intents.ts`, `lib/parsers.ts`, `lib/speller.ts` | Offline matching and the Gujarati/Hindi to Latin name speller |
| Voice | `lib/voice.ts` | Browser listening and speaking, with the server voices as an upgrade and the browser as the fallback |
| Adapters | `lib/adapters` | One file per vendor job (`stt`, `tts`, `interpret`), each with an interface, a no-key version and a test double |
| Config | `lib/env.ts` | Typed, validated environment. Every value optional |
| Guard | `middleware.ts`, `next.config.mjs` | Origin check on API calls; CSP, HSTS and a microphone-only permission policy |

### What happens in one turn

1. **Listen.** One tap opens the microphone. Silence ends the turn: 0.6 s for a yes/no question, 0.8 s by default, 1.5 s while a name is spoken, or a field's own `silenceMs` (all in `lib/thresholds.ts`). Browser recognition decides its own end of speech.
2. **Hear.** Browser recognition, or Sarvam when its key is set. The language is always sent explicitly, because letting a vendor guess can pick the wrong script.
3. **Match locally first.** Code recognises yes, no, repeat, slow, back, why, what, "I don't have it", language names and the form request in all three languages. Most turns finish here with no network call.
4. **Ask the model only when stuck.** If local matching returns nothing and a key is set, the server asks Gemini, Groq or Claude to label the sentence. The answer is untrusted: only a known intent is kept, and below a confidence of 0.6 it is ignored and the person is asked again.
5. **Validate in code.** Registration numbers, dates (real, not in the future) and names are parsed and checked by code. The model never fills, corrects or invents a value.
6. **Read back and confirm.** Every value is spoken and shown, and kept only after a yes. After two failed tries the screen offers large yes/no buttons or the keypad.
7. **Speak the next question.** Pre-recorded clip if present, else the server voice, else the browser voice, in the voice and speed picked in the top bar's voice sheet (saved on the device). The server audio for every line is requested at once and kept in memory, so the next line and repeated prompts start without waiting.

Each turn's timings (end of speech, speech to text, interpretation, first sound) print as one `[turn]` line in the browser console in development; open the app with `?debug=1` to see the last 20 on screen. The server logs only route, status and duration.

## Why it is built this way

- **Code decides; the model only reads.** Eligibility, validation, state changes and the printout are plain, tested code. A model may label a sentence, nothing more.
- **Works with no keys.** A civic-services tool should not stop because a vendor key expired or a quota ran out. Every upgrade has a fallback, and the fallback is the default.
- **Skills are data.** A new form is a JSON file and its sentences. The engine and screens do not change.
- **Private by design.** The session lives in `sessionStorage`, is cleared after printing or a new applicant, and is never sent to a database. Audio and transcripts are never written to logs. Aadhaar and mobile numbers are keypad-only and are never put in the QR code.
- **One question at a time, always confirmed.** A wrong spelling on a certificate is expensive, so nothing is stored until it is read back and confirmed.
- **Vendors behind adapters.** Swapping a vendor, or testing without one, is a one-file change.

Considered and not chosen: a database or user accounts (the promise is that nothing is kept), a real-time voice agent (each turn is one short request, which survives poor mobile data), a model that fills the form itself (it could invent a value), and letting the browser call vendors directly (it would expose keys).

## Before this goes live

The demo shape is the one to keep. These should change before real centres rely on it:

1. **Real rules.** Gates, documents and the registration-number format are illustrative. Replace them with the municipal corporation's published rules, and get the Gujarati and Hindi wording reviewed by native speakers.
2. **Measure on real voices.** The phrase set is typed text. Record real speakers in a noisy hall and grow the set from those.
3. **Per-centre limits and alerts** on the speech and model routes, and error reporting.
4. **Consent notice** before the microphone opens, in the person's language.
5. **Accessibility audit** with real users: low literacy, low vision, older adults.
6. **Optional record of completions** (counts only, no personal data) to measure time saved and corrections avoided.

## Setup and environment

Nothing is required. To turn on the optional upgrades, copy `.env.example` to `.env` and fill in any of:

| Variable | Needed for | Default |
|---|---|---|
| `SARVAM_API_KEY` | Better Gujarati and Hindi listening, and a better voice | none: browser speech |
| `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` | Choosing the vendor's model and the default voice (people can pick another listed voice in the app) | built-in defaults; check the vendor's current docs |
| `SARVAM_TTS_TEMPERATURE` | How expressive the Sarvam voice is, 0.01 to 1 | the vendor's default (0.6) |
| `LLM_PROVIDER` | `none`, `gemini`, `groq` or `anthropic` | `none` |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Claude labelling of unclear speech. The model must accept `effort` and a JSON schema (structured outputs) | `claude-haiku-5-5` |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_THINKING` | Gemini labelling of unclear speech. Use a fast model (`npm run doctor -- --models` times them) | `gemini-flash-lite-latest` |
| `GROQ_API_KEY`, `GROQ_MODEL` | Groq labelling of unclear speech | `openai/gpt-oss-20b` |
| `LLM_TIMEOUT_MS` | How long the server waits for the model before falling back to local matching. The browser reads it from `/api/health` and waits 1 s longer | `6000` |
| `RATE_LIMIT_PER_MIN` | Calls per minute per address on the speech and model routes | `30` |

Keys stay on the server. Nothing here starts with `NEXT_PUBLIC_`.

## Checks

```bash
npm run doctor     # tests the keys in .env against the real services
npm run doctor -- --voices   # asks Sarvam to speak with every voice listed in lib/voices.json
npm run typecheck
npm run lint
npm test
```

`npm test` runs the logic tests, the translation checks (every key present in all three languages, with the same placeholders, and every text a skill refers to), the adapter contract tests with a fake network, the origin check, and the phrase set. CI runs these plus a production build with no environment, and starts the container.

### The phrase set

`tests/phrases.json` holds 77 phrases in Gujarati, Hindi and English with what each should produce: requests, yes/no, interruptions, language switches, registration numbers (typed, spoken, keyed, in Gujarati and Devanagari digits), dates and names. It must pass at least 90%, and passes all 77 today. `npm run eval` runs it alone and lists each miss. The phrases are typed, so grow them from real recordings.

Two git hooks switch on with `npm install`: a secret check before each commit, and the three checks above before each push.

## Add a form

1. Add `skills/<form>.json` (gates, documents with the words people use for them, fields, print layout) and its texts in `i18n/`.
2. Register it in `lib/skills.ts`.
3. List it in `skills/index.json`, the catalogue on the welcome screen: category, office, `status` and the words people use for it. A service that is only listed (`"planned"`, no pack) gets an honest "I can't fill this yet; the counter can help", never rules or papers.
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

## Layout

```
app/               screens (page.tsx, print/), manifest, API routes (app/api)
components/        Mitra character, Waveform, field and document widgets, shared UI, icons
lib/engine.ts      the state machine
lib/intents.ts     offline intent matching          lib/parsers.ts   numbers, dates, names
lib/speller.ts     Gujarati/Hindi to Latin          lib/voice.ts     browser voice layer
lib/adapters/      one file per vendor job          lib/env.ts       typed environment
skills/            one JSON file per form           i18n/            sentences per language
tests/             unit, contract and phrase-set tests
scripts/           commit guard and hook setup      docs/            build spec and plan
```

## Rules that hold everywhere

- Vendor keys live only in server environment variables.
- Audio and transcripts are never written to logs.
- A model's output is untrusted input; it can never change state, validation or eligibility.
- Aadhaar and mobile numbers are never asked by voice and never put in the QR.
- Each vendor sits behind one adapter, so a fallback or a test double is a one-file swap.

See [CONTRIBUTING.md](CONTRIBUTING.md) for commits and branches, and [docs/](docs) for the build spec and the plan.

## Questions at any time

A person can ask anything at any step: "which papers do I need?", "is my data safe?", "how much is the fee?". The app answers and then asks the current question again; nothing else changes. The answers are prepared texts in `i18n/` (`faq.*`). A language model, when a key is set, only chooses which prepared answer fits. It never writes one. Anything the app has no verified answer for (fees, time taken, office hours, addresses) gets "please ask the employee". Without a key, a word list does the choosing.

The same holds for papers. "I have only two of the three" makes Mitra ask which one is missing; "I don't have the old certificate" is understood in one go; a tap on a paper tile marks it missing, and the tick confirms the rest.
