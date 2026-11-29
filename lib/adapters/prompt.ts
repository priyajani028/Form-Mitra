import { FAQ_IDS, isFaqId } from '../faq';
import { LLM_INTENTS, isLlmIntent } from '../thresholds';
import { CATALOGUE, READY_SKILLS, catalogueEntry, getSkill } from '../skills';
import type { InterpretContext, InterpretResult } from './types';

const FAQ_MEANING: Record<string, string> = {
  docs: 'which papers/documents to bring',
  eligibility: 'who can apply, the conditions, the rules',
  next: 'what happens next, the process, how it is submitted',
  privacy: 'is my data safe, stored, saved',
  official: 'is this a real/official form or a demo',
  services: 'which forms or services are available',
  capability: 'who are you, what can you do',
  unknown: 'anything else: fees, time taken, office hours, address, status, or anything not listed above',
};

/** Where the conversation is now. It changes every turn, so a provider that keeps its instruction stable sends this with the sentence. */
export const currentMoment = (ctx: InterpretContext): string =>
  `Current moment: step=${ctx.step}, waiting for=${ctx.awaiting}, service=${ctx.skillId ?? 'not chosen'}, current field=${ctx.fieldId ?? 'none'}.`;

/**
 * The instruction for the model. Built from the skill files, so a new service needs no prompt change.
 * `withMoment: false` leaves the per-turn moment out; `lists: true` describes "fields" and "docs" as lists of
 * {id, value} and {id, has}, for a provider whose JSON schema cannot hold free-form maps.
 */
export function buildSystemPrompt(ctx: InterpretContext, { withMoment = true, lists = false } = {}): string {
  const skill = getSkill(ctx.skillId);
  const services = READY_SKILLS.map((s) => `${s.id} (${s.triggers.any.join(', ')})`).join('; ');
  const planned = CATALOGUE.filter((e) => e.status === 'planned').map((e) => `${e.id} (${e.triggers.en.slice(0, 3).join(', ')})`).join('; ');
  const fields = skill ? skill.fields.map((f) => `${f.id} (${f.type})`).join(', ') : 'none yet';
  const docs = skill ? skill.documents.map((d) => `${d.id} (${d.aliases.slice(0, 4).join(', ')})`).join('; ') : 'none yet';
  const shape = lists
    ? {
        keys: '{"intent": string, "value": string, "fields": [{"id": string, "value": string}], "docs": [{"id": string, "has": boolean}], "service": string, "faq": string, "confidence": number}\n"fields" and "docs" are empty lists when there is nothing to put in them.',
        docs: 'lists {"id": paper id, "has": true (has) or false (does not have)}',
        aboutPaper: 'put {"id": that paper id, "has": true} in "docs"',
        field: '{"id": field id, "value": literal text}',
      }
    : {
        keys: '{"intent": string, "value": string, "fields": object, "docs": object, "service": string, "faq": string, "confidence": number}',
        docs: 'maps a paper id to true (has) or false (does not have)',
        aboutPaper: 'put that paper id in "docs" as true',
        field: '{field id: literal text}',
      };
  return `You label ONE short sentence from a person filling a government form at a city civic centre in India. They speak Gujarati, Hindi or English, often mixed.
Output JSON only, with exactly these keys:
${shape.keys}

intent is one of: ${LLM_INTENTS.join(', ')}, unknown.
- yes / no: an answer to a yes-or-no question.
- value: they are giving the answer to the current question. Put ONLY the answer in "value", without filler words ("the name is Aarav Patel" -> "Aarav Patel"), in the script they spoke.
- doc: they say which papers they have or do not have. "docs" ${shape.docs}, only for papers they clearly mention. Papers: ${docs}.
- partial: they say they have only some papers (for example "two out of three") without naming which.
- question: they ask something. Set "faq" to the best fit of: ${FAQ_IDS.map((f) => `${f} = ${FAQ_MEANING[f]}`).join('; ')}.
- service: they name a form they want. Set "service" to one of: ${services}. These are listed but not built yet; still use their id when asked for: ${planned}. If the sentence fits several forms equally (for example just "birth certificate"), leave "service" empty so the app can ask which one.
- why / what / where: they ask why something is needed, what it is or means, or where to find or get it. If it is about one specific paper, ${shape.aboutPaper}; if it is about one specific field, put the field id in "value". Otherwise leave both empty. A question about a paper is never "doc".
- change: they want to correct an earlier answer. repeat, slow, back, dont_have, skip, spell: as the words say.
- When waiting for=confirm and they correct the value just read back ("no, with two As", "the surname is Shah", "no, the 16th"), that is "no", not change: the app reads their own words to apply the fix.
${withMoment ? `${currentMoment(ctx)} ` : ''}Fields of this service: ${fields}.
If they also give values for OTHER fields in the same sentence (a name and a birth date, say), put them in "fields" as ${shape.field}.
Rules: never decide eligibility, never invent or complete data, never answer a question yourself (only pick "faq"). "value" and "fields" hold only what the person literally said. confidence is 0 to 1; use below 0.6 when unsure.`;
}

const clip = (v: unknown, n = 80): string => (typeof v === 'string' ? v.slice(0, n) : '');

/** Model output is untrusted input: keep only known intents, known ids, short strings and a confidence in 0..1. */
export function sanitize(raw: unknown, ctx?: Pick<InterpretContext, 'skillId'>): InterpretResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const skill = getSkill(ctx?.skillId ?? null);
  const fieldIds = new Set((skill ? skill.fields : READY_SKILLS.flatMap((s) => s.fields)).map((f) => f.id));
  const docIds = new Set(skill ? skill.documents.map((d) => d.id) : []);
  const fields: Record<string, string> = {};
  if (r.fields && typeof r.fields === 'object') {
    for (const [k, v] of Object.entries(r.fields as Record<string, unknown>)) if (fieldIds.has(k) && typeof v === 'string' && v.trim()) fields[k] = clip(v);
  }
  const docs: Record<string, boolean> = {};
  if (r.docs && typeof r.docs === 'object') {
    for (const [k, v] of Object.entries(r.docs as Record<string, unknown>)) if (docIds.has(k) && typeof v === 'boolean') docs[k] = v;
  }
  const service = typeof r.service === 'string' && catalogueEntry(r.service) ? r.service : '';
  const c = Number(r.confidence);
  return {
    intent: isLlmIntent(r.intent) ? r.intent : 'unknown',
    value: clip(r.value),
    fields,
    docs,
    service,
    faq: isFaqId(r.faq) ? r.faq : '',
    confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
  };
}
