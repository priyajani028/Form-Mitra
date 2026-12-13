/**
 * A confirmed form sent to the counter (POST /api/submit). Shared by the browser and the server.
 * - papers.ts: the form's papers as the counter keeps them, their names and counts.
 * - payload.ts: what the browser sends (buildPayload) and what the server keeps.
 * - check.ts: the server's check of a sent form (checkSubmission). Server code calls it; it has no server-only imports.
 * - token.ts: the four-digit token, as shown and as said.
 * - send.ts: the token screen's send (sendSession), with the submission id kept in sessionStorage.
 */
export { PAPER_STATUSES, paperCounts, paperLabel, papersForRecord, type PaperRecord, type PaperStatus } from './papers';
export { buildPayload, newSubmissionId, type CleanSubmission, type StoredAnswer, type SubmitPayload } from './payload';
export { checkSubmission, MAX_BODY_BYTES, type Rejection } from './check';
export { spacedToken, spokenToken, TOKEN_MAX, TOKEN_MIN, TOKEN_RE } from './token';
export {
  EDIT_WINDOW_SECS, editOpen, loadSubmitState, payloadSig, saveSubmitState, sendForm, sendSession,
  type SendFailure, type SendResult, type SessionSend, type SubmitState,
} from './send';
export { SUBMIT_KEY } from '../tabStorage';
