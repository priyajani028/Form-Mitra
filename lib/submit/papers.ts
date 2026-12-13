import type { Lang, Session } from '../types';
import { getSkill, paperKind, SKILLS } from '../skills';
import { t } from '../i18n';
import { paperStatus } from '../engine';
import { kindLabel } from '../papers';

/**
 * The form's papers as the counter keeps them. Shared by the browser and the server.
 * - papersForRecord: every paper of the form with what the person said about it.
 * - paperLabel: a paper's name in a language. paperCounts: how many are missing or come as another paper.
 * - paperNoteKey: the note after a paper on the printed checklist (components/PrintSheet.tsx).
 */

export type PaperStatus = 'have' | 'alt' | 'missing' | 'unknown';
/** One paper as the counter sees it: has it, brings `alt` instead, does not have it, or was never asked. */
export interface PaperRecord {
  id: string;
  status: PaperStatus;
  /** With 'alt': the paper brought instead, as a paper id (lower-case letters, digits and underscores; ALT_ID in check.ts). */
  alt?: string;
  /** A paper the form needs only if the person has one: never counted as missing. */
  optional?: true;
}
export const PAPER_STATUSES: readonly PaperStatus[] = ['have', 'alt', 'missing', 'unknown'];

/**
 * Every paper of the form, with what the person said about it. The one place the session's papers become the counter's
 * record: when the papers step learns "bring this other paper instead", map it here (and only here).
 */
export function papersForRecord(s: Session): PaperRecord[] {
  const sk = getSkill(s.skillId);
  if (!sk) return [];
  // The papers step's own view (lib/engine/view.ts paperStatus): has it, brings a listed alternative instead, missing, or never asked.
  const byId = new Map(paperStatus(s).map((p) => [p.id, p]));
  return sk.documents.map((d) => {
    const p = byId.get(d.id);
    const status: PaperStatus = p?.status ?? 'unknown';
    return { id: d.id, status, ...(status === 'alt' && p?.alt ? { alt: p.alt } : {}), ...(d.required === false ? { optional: true as const } : {}) };
  });
}

/** A paper's name in a language: a paper id of any form, else a text key, else the words as they came. */
export function paperLabel(lang: Lang, id: string): string {
  for (const sk of SKILLS) {
    const d = sk.documents.find((x) => x.id === id);
    if (d) return t(lang, d.labelKey);
  }
  // A kind of paper brought instead (skills/papers.json): its own name.
  if (paperKind(id)) return kindLabel(lang, id);
  // Anything else: its id, readable ("electricity_bill" as "electricity bill").
  const text = t(lang, id);
  return text === id ? id.replace(/_/g, ' ') : text;
}

/** How many papers are missing (an optional one never is) and how many come as another paper. */
export function paperCounts(papers: readonly PaperRecord[]): { missing: number; alt: number; total: number } {
  return {
    missing: papers.filter((p) => p.status === 'missing' && !p.optional).length,
    alt: papers.filter((p) => p.status === 'alt').length,
    total: papers.length,
  };
}

/**
 * The note after a paper on the printed checklist: none when the person has it, "(if you have it)" for a paper the form
 * marks optional, else "(missing)". Reads `optional` defensively, so it works before and after the engine sets it.
 */
export function paperNoteKey(p: { have: boolean; optional?: boolean }): string | null {
  if (p.have) return null;
  return p.optional === true ? 'print.optional' : 'print.missing';
}
