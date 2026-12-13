import { normalizePhone } from './phone';

describe('normalizePhone', () => {
  it.each([
    ['0911223344', '+251911223344'],
    ['+251911223344', '+251911223344'],
    ['251911223344', '+251911223344'],
    ['911223344', '+251911223344'],
    ['0711223344', '+251711223344'],
    [' 091 122 3344 ', '+251911223344'],
    ['091-122-3344', '+251911223344'],
    ['(+251) 91 122 3344', '+251911223344'],
  ])('normalizes %p to %p', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    '',
    'abc',
    '091122334',
    '09112233445',
    '0811223344',
    '+1 202 555 0100',
    '++251911223344',
  ])('rejects %p', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});
