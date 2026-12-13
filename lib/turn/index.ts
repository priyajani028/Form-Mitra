/**
 * One turn, from the words that came in to the label the engine acts on. Every sentence goes to the language model, which
 * picks the form, copies out values and answers questions from prepared texts, except the fast path, which code answers at
 * once with no call. With no model, a timeout, an error, a refusal, or a label below ASK_BELOW, the offline rules decide.
 * Either way the engine validates, reads back and waits for a yes: a label never changes state by itself.
 *
 *   app/start/page.tsx  listen() (lib/voice), or typed text, keypad and taps
 *   → prepareTurn()     route.ts       hide private numbers, label with the offline rules, fast path or model
 *   → interpretTurn()   modelCall.ts   POST /api/interpret, skipped on the fast path
 *       → app/api/interpret → lib/adapters (Claude, Gemini or Groq) → sanitize() (lib/adapters/sanitize.ts)
 *   → mergeReply()      merge.ts       the model's label where it fits, else the offline one
 *   → step()            lib/engine.ts  validates, reads back, moves the conversation
 *   → speakAll()        lib/voice      says the reply
 */
export {
  prepareTurn, routeTurn, stepCode,
  type FallbackReason, type FastReason, type ModelReason, type PreparedTurn, type Route, type TurnReason, type TurnSource,
} from './route';
export { labelFits, mergeReply } from './merge';
export { HOLD_AFTER_MS, afterHold, asksModel, interpretTurn, modelContext, type ModelDeps, type TurnResult } from './modelCall';
export { readReply, type ModelReply } from '../modelReply';
export { WARM_AGAIN_MS, resetWarmed, warmModel } from './warm';
