/**
 * The rules a password must meet, shared by the sign-up form, the server that makes the account, and the administrator's script.
 * Returns the first rule it breaks, so the reader sees one clear reason at a time; null when the password is acceptable.
 */
export type PasswordProblem = 'tooShort' | 'tooLong' | 'needsLetter' | 'needsDigit' | 'containsName' | 'tooCommon';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Passwords that show up in every leaked list. Compared in lower case, so `Password1` is caught by `password1`. */
const COMMON = new Set([
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'iloveyou', 'qwerty123', 'qwertyuiop', 'letmein123',
  'welcome123', 'monkey1234', 'dragon1234', 'football1', 'baseball1', 'abc123abc1', '1234567890', '0123456789', '1111111111',
  'administrator', 'stockyinvest', 'stocky2026', 'stocky12345', 'changeme123', 'trustno1234', 'sunshine123', 'princess123',
]);

export function passwordProblem(password: string, about: { email?: string; name?: string } = {}): PasswordProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'tooShort';
  if (password.length > PASSWORD_MAX_LENGTH) return 'tooLong';
  if (!/\p{L}/u.test(password)) return 'needsLetter';
  if (!/\d/.test(password)) return 'needsDigit';

  const lower = password.toLowerCase();
  // The part of the address before the @ and the name are easy to guess, so a password built from them is refused.
  // A `+tag` in the address (`ann+shop@x.com`) is not part of the name, so it is left out.
  const parts = [about.email?.split('@')[0]?.split('+')[0], about.name]
    .map((part) => part?.trim().toLowerCase() ?? '')
    .filter((part) => part.length >= 4);
  if (parts.some((part) => lower.includes(part))) return 'containsName';

  if (COMMON.has(lower)) return 'tooCommon';
  return null;
}
