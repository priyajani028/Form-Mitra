# How Mitra behaves

The [README](../README.md) gives the short version. This file has the detail: what Mitra does at each step of a form, how
one turn is handled, and how each kind of sentence is answered, with examples in Gujarati, Hindi, English and Hinglish.
The code that does each part is named beside it.

Everything here works with no keys, unless it says "with a key". All conversation state changes in the engine
([`lib/engine/`](../lib/engine)); the screens and the model only feed it.

- [The steps of a form](#the-steps-of-a-form)
- [At any step](#at-any-step): questions, check-ins, "wait", typing
- [One turn, step by step](#one-turn-step-by-step)

## The steps of a form

A form moves through fixed steps: `WELCOME → REQUEST → GATES → DOCS → FIELDS → REVIEW → PRINT` (`lib/engine/index.ts`).

### Welcome and request

Mitra greets, and the person says what they need. With a model key, the model picks the form from the whole catalogue
(`skills/index.json`); without one, keywords in all three languages do. Either way the app confirms the form, says
honestly when a form is only listed and cannot be filled yet, or asks which one when several fit (`lib/engine/switch.ts`).

### Rule questions (gates)

Short yes/no questions that decide whether this form fits ("Is the child's birth registered in Ahmedabad?"). The answer
that does not fit stops the form, and Mitra says why. For most rules that is a "no"; for a few it is a "yes" ("Was the
name on this certificate corrected before?"). Mitra offers the desk helper and lets the person change the answer (`gatesStep` in
`lib/engine/step.ts`).

### Papers

**The card.** One card shows the form's two or three papers, each drawn as a SAMPLE specimen: "Do you have these?" The
"?" on a paper says what it is, why this form needs it and where to get it.

**Saying what you have and lack.**

- "I have only two of the three" makes Mitra ask which one is missing.
- "I don't have the old certificate" is understood in one go.
- A tap on a paper tile marks it missing, and the tick confirms the rest.

**A missing paper.** Mitra deals with one paper at a time (`lib/engine/docs-step.ts`):

1. First, in one sentence, why the form asks for it and what it proves (the paper's `needKey`): "The electricity bill is
   asked for as proof of your address."
2. Then what the form lists in its place, said as papers that show the same and shown as tiles: "Do you have one of
   these?" (a ration card or a water bill for the light bill).
3. One said or tapped covers the paper. That paper's tile then shows it, ticked ("Ration card, instead of address
   proof"), and the checklist reads "Ration card (instead of address proof)". A tap on it means "not this after all" and
   marks the paper missing again.
4. A "no", or a paper with nothing listed in its place, goes on the checklist. For the second, Mitra gives the reason,
   then "nothing else is listed, so it goes on your checklist".

The reason is not said again in the very next reply ("what else?" or "why?" straight after the offer); "repeat" says it
all again. Several papers said missing at once are only noted; ask about any of them to hear what else it takes.

**Questions about a paper.** "Why do you need the light bill?", "what is the income proof?", "where do I get it?" and
"what is an index copy?" are answered from the paper's prepared texts (`lib/kb.ts`). The paper's panel opens beside the
conversation: its picture, what it is, why, where to get it, and what may be brought instead.

**What can be brought instead.** "I don't have the bill, what else?", "is there any other option?" and "રેશન કાર્ડ
ચાલશે?" ask about alternatives (`lib/engine/alternatives.ts`).

- At the papers step Mitra offers them once, whatever label the model gave the sentence. One paper just said to be
  missing gets the same offer in one short line; several at once are only noted.
- At a rule question, a detail or the review, Mitra says them and asks the waiting question again. The tiles can be
  tapped there too.
- "I have a ration card instead" is noted in place of that paper.
- Only what [`docs/papers-sources.md`](papers-sources.md) lists is offered, always with "the counter decides". A paper
  with nothing listed says so plainly.
- "I have a voter ID instead of the light bill", with the voter ID not on its list, is said to be not on the list and
  never marks the bill as had. A question never changes what is marked.
- The model sends the kind of paper as `alt`: an id from `skills/papers.json`, or `any` for "what else?". It is checked
  like every other id. Offline, word lists in all three languages find the same (`lib/intents/papers-said.ts`).

### Details (fields)

One question at a time, with the paper drawn and the part to read from highlighted (`lib/engine/fields.ts`). Each form
asks three to five details: a registration number, a name, a date, an amount, a number read digit by digit (such as a
tenement number) or a short text. A name is shown in
Gujarati and English, with two boxes to correct either by hand.

Every value is read back and needs a yes before it is kept. A value said early (a name and a date in one sentence) is
remembered and read back when its turn comes. The person can change any detail later (`lib/engine/change.ts`).

### Review

The whole form with ticks. Tap a row, or say "change the name", to go back to one field.

### Sending to the counter

**What counts as "send".** The "Send to the counter" button, or saying send, submit, done or print in any of the three
languages, as a short command or a plain confirmation such as "no changes, send it". Not a question, "read it again
first", "send me a copy" or "don't send yet".

**The check and the token.** The confirmed answers and the papers list go to `/api/submit` (`lib/submit/`). The server
checks them again: a known form, only its fields, only confirmed values, each parsed again by the engine's parsers, and
no private number (`lib/submit/check.ts`). It answers with a 4-digit token, unique among the forms waiting.

**The token screen** (`app/token/`) shows the token and says it digit by digit, lists the papers with the missing ones
marked, and returns to the start after three minutes, wiping the session.

- "Go back to edit" is offered for the first minute only, so the next person cannot reopen the form. It returns to the
  review. Sending again keeps the same token and tells the counter the form changed.
- A random id kept in `sessionStorage` makes a repeat send (a reload, a double tap, a retry) update the same record
  instead of making a second one (`lib/submit/send.ts`).
- If saving fails, the screen says why (no connection, a fault on our side, too many sends) and offers Try again and
  Print instead. When no answer came back in time, it says the form may not have been saved and that trying again is
  safe.

### Printing

The fallback, and the way for centres without the counter desk (`app/print/`). A SAMPLE-marked form with a box to sign
(or a thumb impression), date and place, a QR code of non-sensitive fields, and a checklist of papers. Only the sheet
prints.

A two-minute countdown then returns to the start and wipes the session. It pauses while the print dialog is open and
starts again when it closes. "Start now" does it at once, and "Go back to edit" returns to the review with the answers
kept.

### The counter desk

For the staff, at `/<COUNTER_PATH>` (`app/[desk]/`, `lib/desk/`, `components/desk/`):

- Sign in, then type the token or pick from the waiting forms. The list is fetched again every 3 s, with filters New,
  All and Done, a "2 new" badge and an optional chime.
- An open form shows every field with its label, the papers, the language, the times and who handled it, then Mark done
  or Print.
- Opening a form marks it seen; the 3 s refresh never does.
- If the applicant sent the form again after the clerk opened it, Mark done is refused, and the desk shows the new
  version with "changed since you opened it".
- English by default, Gujarati and Hindi from the desk's own language files (`i18n/desk.*.json`).

## At any step

At any point the person can say "what is this?", "why?", "I don't have it", "go back", "repeat" or "slowly", switch
language, or check in with Mitra herself. Aadhaar and mobile numbers are never asked for by voice.

### Questions

A person can ask anything at any step: "which papers do I need?", "is my data safe?", "how much is the fee?". The app
answers, then asks the waiting question again: at the review only its last line, at the start "Which form do you
need?". Nothing else changes (`lib/engine/questions.ts`).

- A question is never kept as a value ("kyon chahiye?" at the name question).
- A question that holds a yes or no ("can I apply if the name is wrong?") is never taken as the answer.
- An answer and a question in one sentence ("yes, but why do you need it?", "Rudra Patel, is my data safe?", "હા, પણ આ
  કેમ જોઈએ?") are both handled: the answer as usual, and the question's answer said before the next question. The model
  returns the question as `extra`; offline, the sentence is split at punctuation or "but".

**Where the answers come from.** Prepared texts in `i18n/`: the prepared answers (`faq.*`), the form's field help and
paper texts, its rule texts and the catalogue's descriptions (`lib/adapters/citableTexts.ts`).

- With a key, the model may reword the ones that fit into a short answer to the exact question, in the session language,
  and must cite their keys. The server keeps the answer only if every key was supplied and it passes the guards
  (`lib/adapters/guards.ts`). Otherwise the prepared text is said as written.
- Without a key, word lists in Gujarati, Hindi, English and Hinglish choose the prepared text.

**Questions only the counter can answer truthfully.** The fee, the time taken, office hours, where exactly to go, an
application's status, applying online, someone else applying, and anything else. Each gets an honest prepared line that
sends the person to the employee, said exactly as written and never in a model's words (`COUNTER_FAQ` in `lib/faq.ts`).

### Check-ins

People check in with Mitra herself, at any moment:

| They say | For example |
|---|---|
| Can you hear me? | "meri awaaz aa rahi hai kya?", "mari avaj aave che?", "tame mane sambhlo cho?" |
| Are you there? | "hello?", "Mitra?", "kya aap wahan ho?" |
| Understood? | "samjha?" |
| Thank you | "dhanyavad", "shukriya", "aabhar" |
| What is your name? How are you? | "kem cho" (how are you?) |
| A greeting | "namaste" |
| I can't hear you | "awaaz kam hai", "zor se bolo" |
| Wait | "ek minute", "ruko", "થોભો" |

Each gets a short, fixed line (`faq.<id>` in `i18n/`, said as written and never reworded by a model: `CHECKIN_FAQ` in
`lib/faq.ts`). Then the question that was waiting is asked again: the rule, the paper offer, the read-back, or the last
line of the review. Nothing else changes.

- "Yes, I can hear you clearly" is true: it is said only when words came in. No words get "I didn't hear that".
- "I can't hear you" asks the person to turn up the volume (on a phone, a tablet or the centre's laptop) or tap the
  speaker button to hear it again, then says the question again, like a repeat.
- "Who are you?" and "are you a robot?" get the `capability` answer.
- A check-in leaves an open paper panel open.

**How they are recognised.** Offline, in `lib/checkin.ts`, so the reply is immediate and no model is called, when every
word of the sentence is a check-in word. "Rudra Patel" or "school admission" is never one, and a check-in is never kept
as a name or an address (the engine checks again if a model labels one a value).

**A check-in with something else.**

- Answered alone when the rest of the sentence says nothing where the person is ("this is Pooja, can you hear me?" at a
  rule question). When the rest does say something ("naam galat hai, samjha?"), the whole sentence is read as usual.
- A yes or no said with one ("haan, sun rahe ho?", "ok wait") is not taken as the answer, because it may confirm a
  value, pass a rule or send the form. The check-in is answered and the same question asked again.
- Thanks or a greeting with an answer ("yes, thank you", "Rudra Patel, thank you") is just the answer.
- An answer with another check-in ("Rudra Patel, can you hear me?") is both: the answer as usual, and the check-in's line
  before the read-back.
- "Mitra" or "Mike" alone, where a name is asked, may be the name, so there it is left to the usual read-back. "Mike
  Patel" and "voice training course" are a name and a purpose like any other.

**Tags and near-misses.**

- A "na", "ne" or "ki nahi" at the end asks "right?" and is not a no ("awaaz aa rahi hai na?", "aap ho na?", "avaj aave
  che ke nahi?"). Mic checks count too ("mic chal raha hai?", "is the mic working?", "testing testing").
- A sentence about hearing, the voice or the mic that the check-in words miss ("mic mein kuch problem hai?") is no answer
  either. Its "hai" or "che" is never "I have the papers" or a yes, and it is never a name or a text. It goes to the
  model, or offline to "I didn't catch that".
- On the same grounds, a "no" that is only that tag ("theek hai na?") never fails a rule or refuses a value.
- "I didn't understand" ("samajh nahi aaya", "સમજાયું નહીં") says the question again. It is never taken as a "no",
  which could fail a rule question.

### Wait

After "ek minute", "ruko" or "hold on", Mitra says "Of course, take your time. Tap the mic or type when you're ready."
and stops listening (`pause` on the engine's reply, `Out` in `lib/types.ts`). Listening on would end in "I didn't hear
that" after a few seconds of silence, and the room's voices could be taken as an answer while the person looks for a
paper.

- A tap on the mic brings her back: she asks the waiting question again (`askedAgain` in `lib/engine/prompts.ts`) and
  listens.
- Typing, or tapping Yes or No, goes on directly.
- The five-minute idle wipe still applies.
- While she waits, the mic's label says "Tap and speak", not the question's "Say yes or no".

**A wait, or "Mitra", that opens a longer sentence** is how people begin, not a request. "wait, change the name",
"ek minute, aadhaar nahi hai", "hold on, the spelling is wrong" and "Mitra, naam Rudra Patel hai" are read as "change
the name", "aadhaar nahi hai" and so on, with no "take your time", no pause and no "I'm here" (`waitOpener` in
`lib/checkin.ts`; a model's wait label for such a sentence is not followed, in `lib/turn/merge.ts`).

- A wait said alone, or after an answer ("Rudra Patel, ek minute"), is a wait.
- Words that also say other things do not open a sentence ("waiting for admission", "I hold a ration card", "main rah
  raha hoon"), nor does a span of time tied to what follows ("one minute walk from the station", "ek minute ka kaam",
  "be minute no kaam").
- A no that ends it is said with the wait ("ek minute, no", "one second no").

**"No, wait".** Where a value is read back, and at the review, "no wait", "wait no", "nahi ruko" and "no, wait" are a
"no": Mitra asks which part is wrong, or what should change, with no pause. At a rule question or the papers they stay a
wait, so a rule is never failed and a paper never marked missing on them.

- The "na" that softens a wait ("ruko na", "ek minute na bhai", "થોભો ના") is not a "no": it stays a wait everywhere.
- "Listen, no" and "suno nahi" are a no, not "I can't hear you". "listen, too soft" and "suno, dheemi hai" still ask to
  turn up the volume.

### Typing

On every step a small, unhighlighted keyboard button in the corner of the dock opens and closes the typing box, so every
answer and question can be typed too (`components/start/useKeyboardMode.ts`). While it is open it stays for each next
question, already focused, and Mitra does not listen by herself until the mic is tapped again. A paper's panel never
takes focus from it, and taps go through the panel's backdrop.

## One turn, step by step

The browser runs the turn: `components/start/useTurnLoop.ts` listens, `lib/turn/` routes the sentence, and the engine
takes it. The map of the files is at the top of [`lib/turn/index.ts`](../lib/turn/index.ts).

### 1. Listen

One tap opens the microphone. Silence ends the turn: 0.6 s for a yes/no question, 0.8 s by default, 1.5 s while a name
is spoken, or a field's own `silenceMs` (all in `lib/thresholds.ts`). Browser recognition decides its own end of speech.

### 2. Hear

Browser recognition, or Sarvam when its key is set (`lib/voice/listen.ts`). The language is always sent explicitly,
because letting a vendor guess can pick the wrong script.

### 3. The fast path: no model call

Code answers at once (`routeTurn` in `lib/turn/route.ts`) for:

- a plain yes or no where one is expected ("haan ji", "ના"; not "no, it is Aarav");
- a bare language name ("Hindi", "ગુજરાતીમાં"; not "English medium school");
- a command and nothing else (repeat, slowly, back), matched as whole words, so ધીરેન, धीरेंद्र, ફરીદા and "Backer" are
  names, not commands;
- start again, and "I didn't understand" (a repeat, never a "no");
- a check-in said to Mitra herself ("can you hear me?", "thank you", "ek minute"; see [Check-ins](#check-ins));
- a request for the desk helper, and print said plainly at the review (not "don't print yet");
- keypad entries and taps (yes/no buttons, the date picker);
- a registration number, digit string, date or amount in digits that the field's parser accepts, with only filler words
  around it ("B 2019 04821", "my number is B 2019 04821", "15 August 2019", "1,20,000").

Anything a person would call unclear goes to the model: names, free text, amounts in words, a value with anything else in
the sentence, corrections, questions, papers talk. A sentence with a hidden Aadhaar or mobile number is never sent
(`lib/privacy.ts`). `npm run doctor -- --routing` shows the path of about 100 sample sentences at every step.

### 4. The model, for everything else

With a key set, every other sentence goes to the model, typed or spoken: requests, names, free-form answers, mixed
sentences, corrections, questions and papers talk.

**The instruction** is built on the server from ids only (`lib/adapters/prompt.ts`): the catalogue, the chosen form's
fields, papers and rule questions, and its prepared texts, in the session language. The model:

- picks the form, from the whole catalogue;
- copies out the value for the current field, and for other fields said in the same breath;
- for a question, writes a short answer that rewords only the prepared texts, citing their keys.

**Its output is untrusted** (`sanitize()` in `lib/adapters/sanitize.ts`). Only known intents and ids are kept.

- An answer is kept only if every cited key was supplied in that request and it passes the guards in
  `lib/adapters/guards.ts`: at most 45 words, in the session's script, no web address, and no number the cited texts
  lack. The guard also blocks money, time, date and verdict words by stem, loanwords included, and more than two words
  the cited texts lack. Otherwise the prepared text is said.
- An acknowledgement is only an id from a fixed list (`ok`, `thanks`, `got_it`, `noted`, `good`), said from the language
  files.
- A sentence that answers and asks at once carries the question in `extra`, under the same guards. A change names its
  targets and new values in `fields`.

**When the model is not used.** With no key, on a timeout, an error or a refusal, or below a confidence of 0.6, the
offline rules decide (`lib/intents/`). The model's label replaces the offline one only where it fits
(`lib/turn/merge.ts`).

### 5. Validate in code

Registration numbers, dates and names are parsed and checked by code (`lib/parsers.ts`), including every value the model
copied out. Dates must be real and not in the future; they may also be said in words in any of the three languages, such
as "Pandar August, two thousand nineteen" or "પંદર ઓગસ્ટ બે હજાર ઓગણીસ" (`lib/numwords.ts`). The model never fills,
corrects or invents a value, and never moves the conversation: only the engine changes state (`step()` in
`lib/engine/step.ts`).

### 6. Read back and confirm

Every value is spoken and shown from the language file's template, never in the model's words, and kept only after a
yes. After two failed tries the screen offers large yes/no buttons or the keypad.

Recognition confidence: Sarvam's REST speech to text returns none, so for spoken words with no recogniser confidence the
model's confidence on a value turn stands in. Below 0.85 the read-back is asked as "Did you say …?", then "please say it
slowly", then typing or the desk helper. Typed text counts as sure.

### 7. Speak the next question

After an answer the model understood, the line may start with the acknowledgement it picked by id ("Got it.", "સમજાઈ
ગયું.", from `ack.*` in the language files, so its audio is a fixed line). `LLM_ACK` in `lib/thresholds.ts` turns that
off. A reply that follows the holding line does not open with another acknowledgement.

The line is a pre-recorded clip if present, else the server voice, else the browser voice (`lib/voice/speak.ts`), in the
voice and speed picked in the top bar's voice sheet. The choice is saved on the device; with none picked, each language
has its own default voice.

- The server audio for every line is requested at once and kept in memory, so the next line and repeated prompts start
  without waiting (`lib/voice/serverAudio.ts`).
- Likely lines are made ready before they are needed: both replies to a yes/no question while the person answers, the
  reply the offline rules expect while the model works, and the greeting, the holding line and the five
  acknowledgements.
- Fixed lines (no value of the applicant's in them) stay in memory for the next applicant; every other line is forgotten
  on a wipe.
- A line of server voice that takes too long (2.5 s plus 15 ms a character, at most 8 s) is said in the browser voice.

### Speed

One model call took a median of about 1.6 s warm on Claude Haiku 5.5 (3.7 to 4.8 s cold); the fast path takes none.

- Mitra shows her thinking face as soon as the person stops speaking, not once the words are back.
- When a model call is still running after a moment (`HOLD_AFTER_MS` in `lib/turn/modelCall.ts`), she says a short
  holding line once ("ઠીક છે…", "ठीक है…", "Okay…"), from memory, so the wait is not silent.
- The browser gives up on speech to text after 6 s and listens with its own recogniser instead.
- The instruction depends only on the form and the language, so Claude reads it from the prompt cache. It is sent as two
  cached system blocks (the rules and catalogue per language, then the chosen form), so choosing a form rewrites only the
  second. The cache lives an hour, so the next person's first turn is not cold.
- `warmModel()` in `lib/turn/warm.ts` loads a form's instruction when it is chosen (`{ warm: true }` on
  `/api/interpret`, rate-limited, at most once per form and language per cache lifetime).
- The step, field, value read back and sentence go in the turn message. The answer is a small fixed JSON schema at low
  effort, with thinking set by `ANTHROPIC_THINKING`.

### The turn log

Each turn's timings (end of speech, speech to text, interpretation, holding line, first sound) print as one `[turn]` line
in the browser console in development (`lib/turnlog.ts`), with the path the turn took and a reason code:

- `interpret=…ms(fast:yes_no)` when code answered at once (the rule: `yes_no`, `value`, `repeat`, `lang`, `tap`, …);
- `(llm:name)` when the model's label was used (why it was asked: `name`, `request`, `question`, `papers`, …);
- `(local:timeout)` when the offline rules answered a turn the model was needed for (`no_model`, `masked`, `timeout`,
  `error`, `http`, `bad_reply`, `unknown`, `unsure`, `unfit`, or `skipped` while a model that hung is skipped).

Open the app with `?debug=1` to see the last 20 on screen, with the step and a count of each path since the page opened.
Codes and numbers only, never what was said. The server logs only route, status and duration, and for a model call its
token counts (`[llm] in=… out=… cache_read=… cache_write=…`), never the prompt or the answer.
