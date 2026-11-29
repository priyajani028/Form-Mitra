import { describe, expect, it } from 'vitest';
import { SKILLS } from '../lib/skills';
import { newSession, qrPayload } from '../lib/engine';
import type { Session, Skill } from '../lib/types';

/** A session for this pack with every field answered and confirmed. */
function filled(sk: Skill): Session {
  const s = newSession('en');
  s.skillId = sk.id;
  s.step = 'REVIEW';
  for (const f of sk.fields) s.answers[f.id] = { value: `${f.id}-value`, confirmed: true };
  return s;
}

/** The birth pack with a made-up private field, listed in the QR on purpose. */
function withMobile(): Skill {
  const base = SKILLS[0];
  return {
    ...base,
    fields: [...base.fields, { id: 'mobile', type: 'text', labelKey: 'x', askKey: 'x', whyKey: 'x', whatKey: 'x', sensitive: true, input: 'keypad' }],
    print: { ...base.print, qrFields: [...base.print.qrFields, 'mobile'] },
  };
}

describe('private numbers stay out of the QR (D2)', () => {
  it('skips a sensitive field even when the pack lists it in print.qrFields', () => {
    const sk = withMobile();
    const s = filled(sk);
    s.answers.mobile = { value: '9876543210', confirmed: true };
    const payload = qrPayload(s, sk);
    expect(Object.keys(JSON.parse(payload))).not.toContain('mobile');
    expect(payload).not.toContain('9876543210');
    expect(JSON.parse(payload).reg_no).toBe('reg_no-value');
  });

  it('no pack puts a sensitive field in the QR', () => {
    for (const sk of SKILLS) {
      const keys = Object.keys(JSON.parse(qrPayload(filled(sk))));
      for (const f of sk.fields.filter((x) => x.sensitive)) expect(keys, `${sk.id}: ${f.id}`).not.toContain(f.id);
    }
  });
});

describe('private numbers are keypad-only (D9)', () => {
  it('every sensitive field in every pack takes keypad input only, never voice', () => {
    for (const sk of [...SKILLS, withMobile()]) {
      for (const f of sk.fields) {
        if (f.input !== undefined) expect(['voice', 'keypad', 'voice_or_keypad'], `${sk.id}: ${f.id}`).toContain(f.input);
        if (f.sensitive) expect(f.input, `${sk.id}: ${f.id} is sensitive, so it must be keypad-only`).toBe('keypad');
      }
    }
  });
});
