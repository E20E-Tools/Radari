export type ApiScope = "read" | "sync";
export async function hashApiKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function hasApiScope(scopes: readonly string[], scope: ApiScope): boolean {
  return scopes.includes(scope);
}
export function isKeyExpired(expiresAt: string | null, now = Date.now()): boolean {
  return (
    expiresAt !== null && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= now)
  );
}
export function generateApiKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return (
    "rk_" +
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")
  );
}
