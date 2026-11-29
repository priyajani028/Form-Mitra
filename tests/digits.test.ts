import { describe, expect, it } from 'vitest';
import { parseByType, parseDigits } from '../lib/parsers';
import { describeValue, newSession } from '../lib/engine';
import type { SkillField } from '../lib/types';

const field: SkillField = { id: 'number', type: 'digits', labelKey: 'x', askKey: 'x', whyKey: 'x', whatKey: 'x' };

describe('digits: a number read out digit by digit', () => {
  it('reads typed, spoken and Indian-script digits, ignoring spaces, dashes and filler words', () => {
    expect(parseDigits('0614 0712 34')).toBe('0614071234');
    expect(parseDigits('the number is 0614-0712')).toBe('06140712');
    expect(parseDigits('zero six one four')).toBe('0614');
    expect(parseDigits('શૂન્ય છ એક ચાર')).toBe('0614');
    expect(parseDigits('शून्य छह एक चार पांच')).toBe('06145');
    expect(parseDigits('टेनामेंट०६१४')).toBe('0614');
    expect(parseByType('digits', '૦૬૧૪૦૭')).toEqual({ value: '061407' });
  });

  it('takes the longest run of digits joined by spaces or dashes, not every digit in the sentence', () => {
    expect(parseDigits('my tenement is 0614 0712 3456 since 2015')).toBe('061407123456');
    expect(parseDigits('0614 0712 3456.')).toBe('061407123456');
    expect(parseDigits('number 0614-0712, bill of 2025')).toBe('06140712');
    expect(parseDigits('bill 2025 and the number is zero six one four seven two')).toBe('061472');
  });

  it('joins digit groups that speech recognition separates with commas, but not unrelated numbers', () => {
    expect(parseDigits('tenement number 0614, 0712, 3456')).toBe('061407123456');
    expect(parseDigits('0614, 0712, 3456.')).toBe('061407123456');
    expect(parseDigits('zero, six, one, four')).toBe('0614');
    expect(parseDigits('ટેનામેન્ટ નંબર ૦૬૧૪, ૦૭૧૨, ૩૪૫૬')).toBe('061407123456');
    expect(parseDigits('my tenement is 0614, 0712, 3456, since 2015')).toBe('061407123456');
    expect(parseDigits('0614. 0712 3456')).toBe('07123456');
  });

  it('refuses too few or too many digits, and text with none', () => {
    expect(parseDigits('12')).toBeNull();
    expect(parseDigits('1'.repeat(17))).toBeNull();
    expect(parseDigits('no idea')).toBeNull();
  });

  it('is shown in groups of four and read back digit by digit', () => {
    const v = describeValue(newSession('en'), field, { value: '061407123456' });
    expect(v.display).toBe('0614 0712 3456');
    expect(v.parts).toEqual(['0614', '0712', '3456']);
    expect(v.spoken).toBe('0 6 1 4, 0 7 1 2, 3 4 5 6');
    expect(describeValue(newSession('en'), field, { value: '12345' }).display).toBe('1234 5');
  });
});
