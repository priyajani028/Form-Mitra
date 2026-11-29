import { describe, expect, it } from 'vitest';
import { gujaratiToDevanagari, toGujarati, toLatin } from '../lib/speller';
import { nameForms } from '../lib/parsers';

describe('speller: the -bhai and -ben endings of Gujarati names', () => {
  it('writes them in Gujarati as a word joined to the name', () => {
    expect(toGujarati('Mahendrabhai')).toBe('મહેન્દ્રભાઈ');
    expect(toGujarati('Rameshbhai Patel')).toBe('રમેશભાઈ પટેલ');
    expect(toGujarati('Kiranben')).toBe('કિરનબેન');
    expect(toGujarati('Hiraben Shah')).toBe('હિરાબેન શાહ');
    expect(toGujarati('bhai')).toBe('ભાઈ');
    expect(toGujarati('ben')).toBe('બેન');
    expect(nameForms('Rudra Mahendrabhai Patel').local).toBe('રુદ્ર મહેન્દ્રભાઈ પટેલ');
  });

  it('gives the same endings in Devanagari for a name said in Hindi', () => {
    expect(gujaratiToDevanagari(toGujarati('Mahendrabhai'))).toBe('महेन्द्रभाई');
    expect(gujaratiToDevanagari(toGujarati('Hiraben'))).toBe('हिराबेन');
  });

  it('reads them back from Gujarati and Hindi without an extra a before the ending', () => {
    expect(toLatin('રમેશભાઈ પટેલ')).toBe('RAMESHBHAI PATEL');
    expect(toLatin('રમેશભાઇ')).toBe('RAMESHBHAI');
    expect(toLatin('મહેન્દ્રભાઈ')).toBe('MAHENDRABHAI');
    expect(toLatin('કિરણબેન')).toBe('KIRANBEN');
    expect(toLatin('હીરાબેન')).toBe('HIRABEN');
    expect(toLatin('હીરાબહેન')).toBe('HIRABEN');
    expect(toLatin('रमेशभाई')).toBe('RAMESHBHAI');
    expect(toLatin('महेंद्रभाई')).toBe('MAHENDRABHAI');
    expect(toLatin('किरणबेन')).toBe('KIRANBEN');
    expect(toLatin('ભાઈ')).toBe('BHAI');
  });

  it('round-trips between the two scripts', () => {
    for (const name of ['Mahendrabhai', 'Rameshbhai', 'Kiranben', 'Hiraben']) expect(toLatin(toGujarati(name)), name).toBe(name.toUpperCase());
  });
});
