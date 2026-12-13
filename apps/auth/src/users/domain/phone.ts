/**
 * Normalizes an Ethiopian mobile number to E.164 (`+2519XXXXXXXX` / `+2517XXXXXXXX`).
 * Accepts 09…, 07…, 9…, 7…, 251… and +251… with spaces, dashes or brackets.
 * Returns null for anything else. The same function is used for seeding and login,
 * so stored numbers and typed numbers always compare equal.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if ((trimmed.match(/\+/g) ?? []).length > 1) return null;
  if (trimmed.includes('+') && !trimmed.replace(/[\s()-]/g, '').startsWith('+'))
    return null;

  const digits = trimmed.replace(/[\s()+-]/g, '');
  if (!/^\d+$/.test(digits)) return null;

  let national: string;
  if (digits.startsWith('251') && digits.length === 12)
    national = digits.slice(3);
  else if (digits.startsWith('0') && digits.length === 10)
    national = digits.slice(1);
  else if (digits.length === 9) national = digits;
  else return null;

  return /^[79]\d{8}$/.test(national) ? `+251${national}` : null;
}
