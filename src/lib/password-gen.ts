/** Strong random password for admin-set passwords (browser crypto; never stored or logged). */
const SETS = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "!@#$%^&*-_=+?"];
export function strongPassword(length = 16): string {
  const n = Math.max(12, Math.min(64, length));
  const all = SETS.join("");
  const pick = (s: string) => {
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    return s[(r[0] ?? 0) % s.length] ?? "x";
  };
  const chars = SETS.map(pick);
  while (chars.length < n) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    const j = (r[0] ?? 0) % (i + 1);
    const tmp = chars[i] as string;
    chars[i] = chars[j] as string;
    chars[j] = tmp;
  }
  return chars.join("");
}
/** Delete needs the exact account email typed back (case-insensitive, trimmed). */
export function deleteConfirmed(typed: string | null | undefined, email: string): boolean {
  return (typed ?? "").trim().toLowerCase() === email.trim().toLowerCase() && email.trim() !== "";
}
