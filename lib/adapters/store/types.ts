import 'server-only';
import type { Lang } from '../../types';
import type { CleanSubmission, PaperRecord, StoredAnswer } from '../../submit';

/**
 * What every counter store offers (SubmissionStore) and what it gives back: a form's meta, which the store keeps in the
 * clear, and the whole Submission, decrypted for a signed-in clerk. StoreError is how a store says it cannot be used.
 */

export type SubmissionStatus = 'new' | 'seen' | 'done';

/** What the store keeps in the clear: nothing about the person. */
export interface SubmissionMeta {
  id: string;
  token: string;
  status: SubmissionStatus;
  createdAt: string;
  updatedAt: string;
  seenAt: string | null;
  doneAt: string | null;
  handledBy: string | null;
  expiresAt: string;
  /** Sent again after "Go back to edit": the same record and token, with the new answers. */
  resubmitted: boolean;
}

/**
 * A form as the counter sees it, decrypted on the server for a signed-in clerk. `unreadable`: it could not be decrypted (it
 * was changed in storage, or written with a key this server does not have); the form's own fields are then empty and only
 * the token, status and times are known.
 */
export interface Submission extends SubmissionMeta {
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
  unreadable: boolean;
}

/** `created`: a new record and token. `updated`: an earlier record took changed answers. Neither: the same form again. */
export interface SubmitResult {
  /** The token and times only: saving never decrypts, so nothing of the form comes back. */
  submission: SubmissionMeta;
  created: boolean;
  updated: boolean;
}

/**
 * Mark done, for the version the clerk saw. 'done': it is done now (or already was). 'changed': it was sent again since the
 * clerk opened it, so it was not marked, and `submission` is the new version to look at. 'gone': no such live form.
 */
export type DoneResult = { status: 'done' | 'changed'; submission: Submission } | { status: 'gone' };

export interface ListQuery {
  /** Only rows changed after this moment (ISO). Used by the counter's poll. */
  since?: string;
  /** Only rows sent at or after this moment (ISO): the start of the counter's day. */
  from?: string;
  limit?: number;
}

export interface SubmissionStore {
  readonly kind: 'supabase' | 'memory' | 'test';
  /**
   * Saves a checked form. The same submission id (the browser's) updates its record and keeps the token, with the status
   * back to new and the record marked as sent again; otherwise a new record gets a fresh token.
   */
  submit(form: CleanSubmission, now?: Date): Promise<SubmitResult>;
  list(q: ListQuery, now?: Date): Promise<Submission[]>;
  byToken(token: string, now?: Date): Promise<Submission | null>;
  byId(id: string, now?: Date): Promise<Submission | null>;
  /** Opened at the counter: new becomes seen (a done one stays done), and who opened it is kept. */
  markSeen(id: string, by: string, now?: Date): Promise<Submission | null>;
  /** Marks done only if the form is still the version the clerk saw (`seenUpdatedAt`, its updatedAt then). */
  markDone(id: string, by: string, seenUpdatedAt: string, now?: Date): Promise<DoneResult>;
  /** Deletes expired rows. Returns how many went, or -1 when the store cannot tell. */
  purgeExpired(now?: Date): Promise<number>;
}

/**
 * Thrown when the store cannot be used. `code` only: never a value from a form. 'seal_key': Supabase is set but
 * FORM_DATA_KEY is missing or not a valid key, so nothing is saved or opened (nothing is ever stored unencrypted).
 */
export type StoreCode = 'unavailable' | 'key' | 'schema' | 'full' | 'bad_reply' | 'seal_key';
export class StoreError extends Error {
  constructor(public readonly code: StoreCode, public readonly status?: number) {
    super(`store ${code}${status ? ` ${status}` : ''}`);
    this.name = 'StoreError';
  }
}
