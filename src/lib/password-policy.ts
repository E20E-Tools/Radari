/** Admin-set password rule, shared by the Users screen and the staff server functions. */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 72;

const COMMON = new Set([
  "password1234",
  "password12345",
  "123456789012",
  "qwertyuiop12",
  "qwerty123456",
  "iloveyou1234",
  "admin1234567",
  "welcome12345",
  "letmein12345",
  "changeme1234",
  "passw0rd1234",
  "abc123456789",
  "111111111111",
  "000000000000",
  "123123123123",
  "p@ssw0rd1234",
  "administrator",
  "qwertyuiopas",
  "1q2w3e4r5t6y",
  "password!234",
]);

/** Null when acceptable, otherwise the reason shown to the admin. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH)
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (pw.length > MAX_PASSWORD_LENGTH)
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  const lower = pw.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(pw))
    return "This password is too common. Choose another or use Generate.";
  return null;
}
