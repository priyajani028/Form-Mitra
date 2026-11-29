import { describe, expect, it } from 'vitest';
import { t } from '../lib/i18n';
import { paperNoteKey } from '../lib/printpage';

describe('printed checklist', () => {
  it('says nothing for a paper the person has, "if you have it" for an optional one, "missing" otherwise', () => {
    expect(paperNoteKey({ have: true })).toBeNull();
    expect(paperNoteKey({ have: true, optional: true })).toBeNull();
    expect(paperNoteKey({ have: false })).toBe('print.missing');
    expect(paperNoteKey({ have: false, optional: false })).toBe('print.missing');
    expect(paperNoteKey({ have: false, optional: true })).toBe('print.optional');
    expect(t('en', 'print.optional')).toBe('if you have it');
    expect(t('gu', 'print.optional')).not.toBe('print.optional');
    expect(t('hi', 'print.optional')).not.toBe('print.optional');
  });
});
