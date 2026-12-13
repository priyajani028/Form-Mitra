/**
 * The form packs in skills/: every form Mitra knows, and the shared list of papers a form may take in place of one of its own.
 *
 * SKILLS lists every pack; READY_SKILLS are the ones Mitra fills today (the rest are 'planned').
 * The catalogue of services and the routing of a request to a form live in lib/catalogue.ts.
 */
import birth from '../skills/birth-cert-name-correction.json';
import income from '../skills/income-certificate.json';
import birthCopy from '../skills/birth-certificate-copy.json';
import addName from '../skills/birth-cert-add-name.json';
import propertyTransfer from '../skills/property-name-transfer.json';
import marriage from '../skills/marriage-registration.json';
import deathCopy from '../skills/death-certificate-copy.json';
import nonAvailability from '../skills/non-availability-certificate.json';
import taxPayment from '../skills/property-tax-payment.json';
import waterConnection from '../skills/water-drainage-connection.json';
import shopRegistration from '../skills/shop-establishment-registration.json';
import welfareSchemes from '../skills/welfare-schemes.json';
import papers from '../skills/papers.json';
import type { PaperKind, Skill } from './types';

export const SKILLS: Skill[] = [
  birth,
  income,
  birthCopy,
  addName,
  propertyTransfer,
  marriage,
  deathCopy,
  nonAvailability,
  taxPayment,
  waterConnection,
  shopRegistration,
  welfareSchemes,
] as unknown as Skill[];
export const READY_SKILLS: Skill[] = SKILLS.filter((s) => s.status === 'ready');

export function getSkill(id: string | null): Skill | null {
  if (!id) return null;
  return SKILLS.find((s) => s.id === id) ?? null;
}

/** Every kind of paper a form may take in place of one of its own (skills/papers.json), shared by all forms. */
export const PAPER_KINDS: PaperKind[] = (papers as unknown as { kinds: PaperKind[] }).kinds;

export function paperKind(id: string | null | undefined): PaperKind | null {
  if (!id) return null;
  return PAPER_KINDS.find((k) => k.id === id) ?? null;
}

// TEMP re-export: callers move in the cross-area pass
// (It makes an import cycle with lib/catalogue.ts, which reads SKILLS. That is safe: neither uses the other's values while loading.)
export { CATALOGUE, catalogueEntry, routeRequest, type CatalogueEntry } from './catalogue';
