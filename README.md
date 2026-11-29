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
| Understanding | Local matching of yes/no, numbers, dates, names and interruptions | Claude, Gemini or Groq understands every sentence except the fast path, and answers questions by rewording prepared texts |
| Anything else | Tap, type, keypad, date picker | – |

A feature that needs a key answers "key not set" and the app falls back by itself. `GET /api/health` shows which upgrades are on, and never shows a key.

## What it does

| Step | What happens |
|---|---|
| Welcome and request | Mitra greets; the person says what they need. With a model key, the model picks the form from the whole catalogue; without one, keywords in all three languages do. Either way the app confirms it, says honestly when a form is only listed, or asks which one when several fit |
| Gates | Yes/no eligibility questions. A "no" explains why and stops |
| Documents | One card with the three papers. "Do you have these?" A missing paper goes on the checklist |
| Fields | One question at a time, with the document drawn and the asked part highlighted. Registration number, child's name (shown in Gujarati and English, with two boxes to correct either by hand) and date of birth; for the income certificate also the amount and purpose. Every value is read back and needs a yes before it is kept. A value said early (a name and a date in one sentence) is remembered and read back when its turn comes |
| Review | The whole form with ticks. Tap or say "change the name" to go back to one field |
| Print | A SAMPLE-marked form with a box to sign (or a thumb impression), date and place, a QR code of non-sensitive fields, and a checklist of papers. Mitra says to take it to the counter. A two-minute countdown on screen then returns to the start and wipes the session (it pauses while the print dialog is open and starts again when it closes); "Start now" does it at once, and "Go back to edit" returns to the review with the answers kept. Only the sheet prints |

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
    store[("sessionStorage<br/>wiped 2 min after print")]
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
  ui -->|"every sentence but the fast path"| api
  api --> mw
  api --> ad
  ad --> sarvam["Sarvam<br/>speech to text, text to speech"]
  ad --> llm["Claude, Gemini or Groq<br/>understand each sentence"]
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
3. **Fast path: no model call.** Code answers at once (`lib/turn.ts` `routeTurn`): a plain yes or no where one is expected ("haan ji", "ના"; not "no, it is Aarav"), a bare language name ("Hindi", "ગુજરાતીમાં"; not "English medium school"), a command and nothing else (repeat, slowly, back, matched as whole words, so ધીરેન, धीरेंद्र, ફરીદા and "Backer" are names, not commands), start again, a request for the desk helper, print said plainly at the review (not "don't print yet"), keypad entries and taps (yes/no buttons, date picker), and a registration number, digit string, date or amount in digits that the field's parser accepts with only filler words around it ("B 2019 04821", "my number is B 2019 04821", "15 August 2019", "1,20,000"). Anything a person would call unclear goes to the model: names, free text, amounts in words, a value with anything else in the sentence, corrections, questions, papers talk. A sentence with a hidden Aadhaar or mobile number is never sent. `npm run doctor -- --routing` shows the path of about 100 sample sentences at every step.
4. **Everything else goes to the model** when a key is set (LLM-first): requests, names, free-form answers, mixed sentences, corrections, questions and papers talk, typed or spoken. The server builds the instruction from ids only: the catalogue, the chosen form's fields, papers and rule questions, and its prepared texts, in the session language. The model picks the form (from the whole catalogue, ready and planned), copies out the value for the current field and for other fields said in the same breath, and for a question writes a short answer that rewords only the prepared texts, citing their keys. Its output is untrusted (`sanitize()` in `lib/adapters/prompt.ts`): only known intents and ids are kept; an answer only if every cited key was supplied in that request and it passes the guards in `lib/adapters/guards.ts` (at most 45 words, in the session's script, no web address, no number the cited texts lack), else the prepared text is said (the guard also blocks money, time, date and verdict words by stem, loanwords included, and more than two words the cited texts lack); an acknowledgement is only an id from a fixed list (`ok`, `thanks`, `got_it`, `noted`, `good`), said from the language files. A sentence that answers and asks at once carries the question in `extra`, under the same guards; a change names its targets and new values in `fields`. With no key, on a timeout, an error or a refusal, or below a confidence of 0.6, the offline rules decide as before.
5. **Validate in code.** Registration numbers, dates (real, not in the future; also said in words in any of the three languages, such as "Pandar August, two thousand nineteen" or "પંદર ઓગસ્ટ બે હજાર ઓગણીસ", via `lib/numwords.ts`) and names are parsed and checked by code, including every value the model copied out. The model never fills, corrects or invents a value, and never moves the conversation: only `step()` in `lib/engine.ts` changes state.
6. **Read back and confirm.** Every value is spoken and shown from the language file's template (never in the model's words), and kept only after a yes. After two failed tries the screen offers large yes/no buttons or the keypad. Recognition confidence: Sarvam's REST speech to text returns none, so for spoken words with no recogniser confidence the model's confidence on a value turn stands in; below 0.85 the read-back is asked as "Did you say …?", then "please say it slowly", then typing or the desk helper. Typed text counts as sure.
7. **Speak the next question.** After an answer the model understood, the line may start with the acknowledgement it picked by id ("Got it.", "સમજાઈ ગયું.", from `ack.*` in the language files, so its audio is a fixed line); `LLM_ACK` in `lib/thresholds.ts` turns that off. Pre-recorded clip if present, else the server voice, else the browser voice, in the voice and speed picked in the top bar's voice sheet (saved on the device; with none picked, each language has its own default voice). The server audio for every line is requested at once and kept in memory, so the next line and repeated prompts start without waiting. Likely lines are made ready before they are needed: both replies to a yes/no question while the person answers, the reply the offline rules expect while the model works, and the greeting, the holding line and the five acknowledgements. A reply that follows the holding line does not open with another acknowledgement. Fixed lines (no value of the applicant's in them) stay in memory for the next applicant; every other line is forgotten on a wipe. A line of server voice that takes too long (2.5 s plus 15 ms a character, at most 8 s) is said in the browser voice.

Each turn's timings (end of speech, speech to text, interpretation, holding line, first sound) print as one `[turn]` line in the browser console in development, with the path the turn took and a reason code: `interpret=…ms(fast:yes_no)` when code answered at once (the rule: `yes_no`, `value`, `repeat`, `lang`, `tap`, …), `(llm:name)` when the model's label was used (why it was asked: `name`, `request`, `question`, `papers`, …), or `(local:timeout)` when the offline rules answered a turn the model was needed for (`no_model`, `masked`, `timeout`, `error`, `http`, `bad_reply`, `unknown`, `unsure`, `unfit`). Open the app with `?debug=1` to see the last 20 on screen, with the step and a count of each path since the page opened. Codes and numbers only, never what was said. The server logs only route, status and duration, and for a model call its token counts (`[llm] in=… out=… cache_read=… cache_write=…`), never the prompt or the answer.

**Latency.** One model call took a median of about 1.6 s warm on Claude Haiku 5.5 (3.7 to 4.8 s cold); the fast path takes none. Mitra shows its thinking face as soon as the person stops speaking (not once the words are back), and when a model call is still running after a moment (`HOLD_AFTER_MS` in `lib/turn.ts`) it says a short holding line once ("ઠીક છે…", "ठीक है…", "Okay…"), from memory, so the wait is not silent. The browser gives up on speech to text after 6 s and listens with its own recogniser instead. The instruction depends only on the form and the language, so Claude reads it from the prompt cache: it is sent as two cached system blocks (the rules and catalogue per language, then the chosen form), so choosing a form rewrites only the second; the cache lives an hour, so the next person's first turn is not cold; and `warmModel()` in `lib/llm.ts` loads a form's instruction when it is chosen (`{ warm: true }` on `/api/interpret`, rate-limited, at most once per form and language per cache lifetime). The step, field, value read back and sentence go in the turn message. The answer is a small fixed JSON schema at low effort, with thinking set by `ANTHROPIC_THINKING`.

## Why it is built this way

- **Code decides; the model reads and rewords.** Eligibility, validation, state changes, read-backs and the printout are plain, tested code. A model may label a sentence, copy out what was said, and reword prepared texts it cites; nothing more.
- **Works with no keys.** A civic-services tool should not stop because a vendor key expired or a quota ran out. Every upgrade has a fallback, and the fallback is the default.
- **Skills are data.** A new form is a JSON file and its sentences. The engine and screens do not change.
- **Private by design.** The session lives in `sessionStorage`, is wiped when the print page's two-minute countdown ends (or at once with "Start now"), after five idle minutes, or for a new applicant, and is never sent to a database. Audio and transcripts are never written to logs. Aadhaar and mobile numbers are keypad-only and are never put in the QR code.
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
| `RATE_LIMIT_STT_PER_MIN`, `RATE_LIMIT_SAY_PER_MIN`, `RATE_LIMIT_INTERPRET_PER_MIN` | Calls per minute per address, each route with its own bucket: listening (`/api/stt`), the server voice (`/api/say`, one call per line Mitra says) and the model (`/api/interpret`). The defaults cover one fast session on a tablet behind a shared address. The old shared `RATE_LIMIT_PER_MIN` is no longer read | `60`, `240`, `120` |

Keys stay on the server. Nothing here starts with `NEXT_PUBLIC_`.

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
                             # --set hard: about 30 messy turns from the audit (or --set all); --show-answers prints each setup's
                             # answers and acknowledgement ids per turn, and what the guards dropped and why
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
lib/turn.ts        fast path and the model call     lib/adapters/guards.ts  checks on model-written text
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

A person can ask anything at any step: "which papers do I need?", "is my data safe?", "how much is the fee?". The app answers and then asks the waiting question again (at the review only its last line; at the start "Which form do you need?"); nothing else changes. A question is never kept as a value ("kyon chahiye?" at the name question), and a question that holds a yes or no ("can I apply if the name is wrong?") is never taken as the answer. An answer and a question in one sentence ("yes, but why do you need it?", "Rudra Patel, is my data safe?", "હા, પણ આ કેમ જોઈએ?") are both handled: the answer as usual, and the question's answer is said before the next question (the model returns it as `extra`; offline the sentence is split at punctuation or "but").

The answers come from prepared texts in `i18n/`: the prepared answers (`faq.*`), the form's field help and paper texts, its rule texts and the catalogue's descriptions (`lib/adapters/sources.ts`). With a key, the model may reword the ones that fit into a short answer to the exact question, in the session language, and must cite their keys; the server keeps it only if every key was supplied and it passes the guards, otherwise the prepared text is said as written. Questions only the counter can answer truthfully (the fee, time taken, office hours, where exactly to go, an application's status, applying online, someone else applying, anything else) each get an honest prepared line that sends the person to the employee, said exactly as written, never in a model's words (`COUNTER_FAQ` in `lib/faq.ts`). Without a key, word lists in Gujarati, Hindi, English and Hinglish choose the prepared text.

The same holds for papers. "I have only two of the three" makes Mitra ask which one is missing; "I don't have the old certificate" is understood in one go; a tap on a paper tile marks it missing, and the tick confirms the rest.
