/** Pure helpers for the print page. */

/* ------------------------------- the sheet ------------------------------- */

/**
 * The note after a paper on the printed checklist: none when the person has it, "(if you have it)" for a paper the form
 * marks optional, else "(missing)". Reads `optional` defensively, so it works before and after the engine sets it.
 */
export function paperNoteKey(p: { have: boolean; optional?: boolean }): string | null {
  if (p.have) return null;
  return p.optional === true ? 'print.optional' : 'print.missing';
}
