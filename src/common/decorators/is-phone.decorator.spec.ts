import {
  PHONE_INPUT_REGEX,
  PHONE_REGEX,
} from '@/common/validation/limits';
import { toPhone } from './is-phone.decorator';

describe('toPhone', () => {
  it.each([
    ['', null],
    [null, null],
    ['01712345678', '+8801712345678'],
    ['01712-345678', '+8801712345678'],
    ['+8801712345678', '+8801712345678'],
    ['12345', '12345'],
  ])('normalizes %s', (input, expected) => {
    expect(toPhone({ value: input })).toBe(expected);
  });
});

describe('phone validation', () => {
  it.each([
    '01712345678',
    '01712-345678',
    '01 7123 45678',
    '+8801712345678',
    '+880 17-1234 5678',
  ])(
    'accepts %s',
    (input) => {
      const normalized = toPhone({ value: input });
      expect(PHONE_REGEX.test(normalized as string)).toBe(true);
      expect(PHONE_INPUT_REGEX.test(input)).toBe(true);
    },
  );

  it('rejects 12345', () => {
    const normalized = toPhone({ value: '12345' });
    expect(PHONE_REGEX.test(normalized as string)).toBe(false);
    expect(PHONE_INPUT_REGEX.test('12345')).toBe(false);
  });
});
