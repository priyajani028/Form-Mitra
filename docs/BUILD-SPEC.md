# Form Mitra: Build Spec

> **Historical.** Written on 28 Nov 2026, before the counter hand-off, the encrypted store and the Claude model were added, and kept as a record of where the project started. For how the app works today, see the [README](../README.md) and the [docs index](README.md).

28 Nov 2026. Describes what is built and the rules it follows. Dummy data and illustrative Ahmedabad rules throughout.

## What we are building

A voice-led, visually guided assistant for people who struggle to fill civic forms and today depend on a middleman. It runs on a token-desk tablet or a citizen's phone. The first skill is birth-certificate name correction, in Gujarati, Hindi and English, including mixed speech.

The moment: a parent stands at the counter with an old certificate. Mitra asks, one question at a time, only what the form needs, shows which part of the document to read from, reads every answer back, and prints a completed sample form and a checklist of papers to bring. The clerk checks it; nothing is submitted by the app.

| In scope | Not in scope |
|---|---|
| Web app that works on a phone or tablet in Chrome or Edge | A native app |
| Fixed conversation: welcome, request, gates, documents, fields, review, print | Free-form chat |
| Gujarati, Hindi, English; reply in the person's language; explicit switching | Other languages (the skill and i18n format allow them) |
| Birth-certificate name correction; a second skill as a stub | Real submission to any office or portal |
| Read-back and explicit confirmation of every value | Storing anything about the person |
| A SAMPLE-marked printout with a QR of non-sensitive fields and a checklist | Official forms |

## Conversation

Steps run in a fixed order and only the engine (`lib/engine.ts`) moves between them.

`WELCOME → REQUEST → GATES → DOCS → FIELDS → REVIEW → PRINT`

- **WELCOME / REQUEST:** the person says what they need. Keyword matching in all three languages finds the skill; Mitra confirms before starting.
- **GATES:** yes/no eligibility questions. A failing answer explains why, in the person's language, and stops.
- **DOCS:** "Do you have these three papers?" One yes covers all; a no walks through each one. A missing paper goes on the checklist.
- **FIELDS:** one question per field, under 15 words, spoken and shown, with the document drawn and the asked part highlighted.
- **REVIEW:** the whole form, each row ticked when confirmed. Any row can be reopened by tap or by saying "change the name".
- **PRINT:** the declaration is read aloud, then the SAMPLE form is shown for printing.

### Anytime phrases

"What is this?", "Why do you need it?", "I don't have it", "Go back", "Repeat", "Slowly", a language name. These work in every step and every language, and are matched locally.

## Input handling

| Situation | Behaviour |
|---|---|
| Silence or noise | Ask again once. After two failures offer the large yes/no buttons or the keypad |
| Accent or mixed language | Local matching in all three languages; optional model labelling when a key is set |
| Misheard value | Every value is parsed and validated by code, read back, and kept only after a yes |
| Invalid value | Explain what was wrong and give an example |
| Unsupported language | Say so; never switch silently |
| Model slow or failing | Time out after 4 s, fall back to local matching |
| Aadhaar or mobile number | Never by voice. Keypad only; never logged, never in the QR |

Field rules: registration number `X/YYYY/NNNNN` (year 1950 to now); date must be real and not in the future; names are cleaned of filler words and spelled back letter by letter from their Latin transliteration.

## Skills

A form is `skills/<id>.json`: `titleKey`, `triggers`, `gates`, `documents`, `fields` (type `regno`, `person_name` or `date`, with ask/why/what texts and a visual), and `print` (QR fields and watermark). The engine contains no form-specific logic. All sentences live in `i18n/{gu,hi,en}.json`.

## Voice

| Job | No keys | With keys |
|---|---|---|
| Listen | Browser speech recognition, language set explicitly | Sarvam speech to text |
| Speak | Pre-recorded clip if present, else browser speech synthesis | Sarvam text to speech |
| Understand | Local matching | Gemini or Groq labels unclear speech; ignored below 0.6 confidence |

Silence ends a turn after 0.8 s (1.5 s while a name is spoken). Target: next question starts speaking within 1.5 s of the answer. This is a target, not yet measured on real voices.

## Privacy and safety

- The session is in `sessionStorage` only and is cleared after printing or when a new applicant starts.
- No database, accounts or analytics.
- Audio, transcripts and values are never written to logs.
- Keys are server-side only. The microphone is the only browser permission requested.
- The QR holds the service, registration number, name and date of birth only, plus a `sample` flag.

## The printout

A SAMPLE watermark across the page; the form fields; a QR of the non-sensitive fields; a checklist of papers (ticked or marked missing); the declaration; a note that nothing has been submitted.

## Demo bar

- A parent can go from "I want to fix the name" to the printout in under three minutes, by voice, in Gujarati.
- A wrong value is caught at read-back at least once in the demo.
- Works on a phone with the microphone, and still works by tapping.
- The app starts from a clean checkout with no keys.

## Measures worth recording in a pilot

Time to complete, completion rate, values corrected at read-back, steps where people asked for help, and language chosen. Counts only: no personal data.
