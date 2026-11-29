import { describe, expect, it } from 'vitest';
import { digitsSaid, groundedIn } from '../lib/grounding';

/** A value the model copied out counts only if it is in the sentence. */
describe('values grounded in the sentence', () => {
  it('numbers: the digits appear in order in the digits said, in any script or as digit words', () => {
    expect(digitsSaid('B 2019 04821')).toBe('201904821');
    expect(digitsSaid('બી ૨૦૧૯ ૦૪૮૨૧')).toBe('201904821');
    expect(digitsSaid('two zero one nine')).toBe('2019');
    expect(groundedIn('regno', 'B/2019/04821', 'the number is B 2019 04821')).toBe(true);
    expect(groundedIn('regno', 'B/2019/04821', 'बी दो शून्य एक नौ शून्य चार आठ दो एक')).toBe(true);
    expect(groundedIn('regno', 'B 2019 04821', 'I do not remember the number')).toBe(false);
    expect(groundedIn('regno', 'B 2019 04822', 'B 2019 04821')).toBe(false);
    expect(groundedIn('digits', '061407123456', 'zero six one four, 0712 3456')).toBe(true);
    expect(groundedIn('amount', '1 lakh 20 thousand', 'income is about 1 lakh 20 thousand a year')).toBe(true);
    expect(groundedIn('amount', '200000', 'income is about 1 lakh 20 thousand a year')).toBe(false);
  });
  it('dates: day, month and year were all said', () => {
    expect(groundedIn('date', '15 August 2019', 'she was born on the 15th of August 2019')).toBe(true);
    expect(groundedIn('date', '15 August 2019', '૧૫ ઓગસ્ટ ૨૦૧૯ના રોજ')).toBe(true);
    expect(groundedIn('date', '15 August 2019', '15/8/19')).toBe(true);
    expect(groundedIn('date', '15 August 2019', 'she was born in August')).toBe(false);
    expect(groundedIn('date', '15 August 2019', 'on the 15th of August 2018')).toBe(false);
  });
  it('names and text: every word was said, whatever the case or script', () => {
    expect(groundedIn('person_name', 'Aarav Patel', "my son's name is aarav patel")).toBe(true);
    expect(groundedIn('person_name', 'Aarav Patel', 'મારા દીકરાનું નામ આરવ પટેલ છે')).toBe(true);
    expect(groundedIn('person_name', 'આરવ પટેલ', 'aarav patel')).toBe(true);
    expect(groundedIn('person_name', 'Mahendrabhai', 'Mahendra bhai')).toBe(true);
    expect(groundedIn('person_name', 'Aarav Patel', 'his name is Aarav')).toBe(false);
    expect(groundedIn('person_name', 'Rahul Sharma', 'I forgot')).toBe(false);
    expect(groundedIn('text', 'scholarship', 'for the scholarship form')).toBe(true);
    expect(groundedIn('text', 'school admission', 'for the scholarship form')).toBe(false);
    expect(groundedIn('person_name', '', 'Aarav')).toBe(false);
  });
  it('compares loosely across scripts, where the usual Latin spelling differs from the speller\'s', () => {
    expect(groundedIn('person_name', 'Rishi', 'મારા દીકરાનું નામ ઋષિ છે')).toBe(true);
    expect(groundedIn('person_name', 'Harshvardhan Solanki', 'હર્ષવર્ધન સોલંકી')).toBe(true);
    expect(groundedIn('person_name', 'Priyanka Chaudhary', 'बेटी का नाम प्रियंका चौधरी है')).toBe(true);
    expect(groundedIn('person_name', 'Zaveri Falguni', 'ઝવેરી ફાલ્ગુની')).toBe(true);
    // A different name is still a different name.
    expect(groundedIn('person_name', 'Rahul', 'ઋષિ')).toBe(false);
    expect(groundedIn('person_name', 'Priya', 'प्रियंका')).toBe(false);
    expect(groundedIn('person_name', 'Harshvardhan Shah', 'હર્ષવર્ધન સોલંકી')).toBe(false);
  });
  it('keeps the person\'s own spelling in the same script: a model\'s "correction" is not grounded', () => {
    expect(groundedIn('person_name', 'Rudra', 'my son is Rudhra')).toBe(false);
    expect(groundedIn('person_name', 'Rudhra', 'my son is Rudhra')).toBe(true);
    expect(groundedIn('person_name', 'Priyanka', 'Prianka')).toBe(false);
  });
});
