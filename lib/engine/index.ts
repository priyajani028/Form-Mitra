/**
 * The conversation engine: the one place where conversation state changes. A form moves through the steps
 * WELCOME → REQUEST (is this the form?) → GATES (rule questions) → DOCS (papers) → FIELDS (details) → REVIEW → PRINT.
 *
 * Entry points: step() for a sentence (its label arrives as an Interp, from the offline rules or a model), and the taps
 * toggleDoc, pickAlt, pickNamePart, helperDone and reopenReview. Each one clones the session, then mutates the copy.
 * The rest of the exports are selectors the screens read (promptFor, progress, checklist, ...); they change nothing.
 *
 * step() runs one turn, then four passes over its reply, in this order:
 *   turn → withAck (the model's "Got it") → withQuestion (a question asked along with the answer)
 *        → withAlts (which paper's alternatives the screen shows) → withReason (remember a paper's reason was said).
 *
 * Modules: core (shared helpers), view (selectors), prompts (what Mitra asks), questions (answers), step (one turn),
 * switch (choosing or switching a form), docs-step and alternatives (papers), fields (details), change (changing a detail).
 * Short names: s / s0 Session (s0 is the one passed in, s its clone), i / i0 Interp, sk Skill, f a field, d a paper.
 * reply() builds an Out; line() builds one Say from an i18n key.
 */
export { newSession, skillOf, currentField } from './core';
export {
  type ValueView,
  describeValue,
  rowDisplay,
  missingDocs,
  missingFields,
  progress,
  expectsYesNo,
  expectsInput,
  offersTyping,
  failedGate,
  paperStop,
  nameFix,
  changeChoices,
  paperStatus,
  checklist,
  qrPayload,
} from './view';
export { promptFor, askedAgain } from './prompts';
export { step, pickAlt, helperDone, reopenReview } from './step';
export { pickNamePart } from './fields';
export { toggleDoc } from './docs-step';
