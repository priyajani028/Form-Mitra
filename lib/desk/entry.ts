import type { Submission } from '../adapters/store';
import { paperCounts } from '../submit';

/**
 * A sent form as the desk shows it: EntrySummary for a line of the list (no answers, only what the list shows) and
 * EntryDetail for an opened form. The desk's API routes build them from the forms the store decrypted for a signed-in
 * clerk; the desk page rebuilds a summary from an opened form to keep its list in step. No server-only imports, so the
 * desk page can use it too.
 */

/** What a list line is made from: a decrypted form, or an opened one. */
type EntryFields = Pick<Submission, 'id' | 'token' | 'skillId' | 'lang' | 'status' | 'createdAt' | 'updatedAt' | 'resubmitted' | 'handledBy' | 'papers'> & {
  unreadable?: boolean;
};

/**
 * One line of the counter's list. `unreadable` (only when true): the form could not be decrypted; its form, language
 * and papers are then empty, and the desk says it cannot be opened.
 */
export function toEntrySummary(s: EntryFields) {
  return {
    id: s.id,
    token: s.token,
    skillId: s.skillId,
    lang: s.lang,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    resubmitted: s.resubmitted,
    handledBy: s.handledBy,
    papers: paperCounts(s.papers),
    ...(s.unreadable ? { unreadable: true as const } : {}),
  };
}
export type EntrySummary = ReturnType<typeof toEntrySummary>;

/** The whole form, for the detail view. */
export function toEntryDetail(s: Submission) {
  return { ...toEntrySummary(s), answers: s.answers, papers: s.papers, seenAt: s.seenAt, doneAt: s.doneAt, expiresAt: s.expiresAt };
}
export type EntryDetail = ReturnType<typeof toEntryDetail>;
