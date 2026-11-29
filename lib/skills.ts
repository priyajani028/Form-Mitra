import birth from '../skills/birth-cert-name-correction.json';
import income from '../skills/income-certificate.json';
import birthCopy from '../skills/birth-certificate-copy.json';
import addName from '../skills/birth-cert-add-name.json';
import propertyTransfer from '../skills/property-name-transfer.json';
import type { Skill } from './types';

export const SKILLS: Skill[] = [
  birth as unknown as Skill,
  income as unknown as Skill,
  birthCopy as unknown as Skill,
  addName as unknown as Skill,
  propertyTransfer as unknown as Skill,
];
export const READY_SKILLS: Skill[] = SKILLS.filter((s) => s.status === 'ready');

export function getSkill(id: string | null): Skill | null {
  if (!id) return null;
  return SKILLS.find((s) => s.id === id) ?? null;
}

/** Returns the id of a ready skill whose trigger words appear in the text, or null. */
export function matchSkill(text: string): string | null {
  const low = text.toLowerCase();
  for (const s of READY_SKILLS) {
    const anyHit = s.triggers.any.some((w) => low.includes(w.toLowerCase()));
    const alsoHit = s.triggers.also.length === 0 || s.triggers.also.some((w) => low.includes(w.toLowerCase()));
    if (anyHit && alsoHit) return s.id;
  }
  return null;
}
