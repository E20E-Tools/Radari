/** Request-local CSP tokens: never reuse one across responses or cache HTML. */
export function createPageNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** Wildcard used only when no backend URL is configured (keeps self-hosted setups working). */
export const FALLBACK_BACKEND_CONNECT = "https://*.supabase.co wss://*.supabase.co";

function configuredBackendUrl(): string | undefined {
  const env = typeof process !== "undefined" ? process.env : undefined;
  // connect-src governs the browser, so the browser-facing URL wins over the server-side one.
  return (
    env?.["VITE_SUPABASE_URL"] ||
    env?.["SUPABASE_URL"] ||
    (import.meta as { env?: Record<string, string | undefined> }).env?.["VITE_SUPABASE_URL"] ||
    undefined
  );
}

/** connect-src sources for the backend: https + wss of the configured host only. */
export function backendConnectSources(url: string | undefined = configuredBackendUrl()): string {
  if (!url) return FALLBACK_BACKEND_CONNECT;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return FALLBACK_BACKEND_CONNECT;
    const ws = u.protocol === "https:" ? "wss:" : "ws:";
    return `${u.protocol}//${u.host} ${ws}//${u.host}`;
  } catch {
    return FALLBACK_BACKEND_CONNECT;
  }
}

/** Origin (scheme://host[:port]) of the configured backend, or null when unset or invalid. */
export function backendOrigin(url: string | undefined = configuredBackendUrl()): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** img-src sources for the backend's file storage: its origin only (wildcard when unconfigured). */
export function backendImageSources(url: string | undefined = configuredBackendUrl()): string {
  return backendOrigin(url) ?? "https://*.supabase.co";
}

export function pageCsp(
  nonce: string,
  embed = false,
  backendUrl: string | undefined = configuredBackendUrl(),
): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) throw new Error("Invalid CSP nonce");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    "script-src-attr 'none'",
    // Web fonts are served by the site itself (public/fonts/), so no font origin is allowed.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    // Images come from the site itself or the backend's file storage only; Home builder images are
    // limited to the same sources on save (homeImageAllowed, review 2026-12-04 S-4).
    `img-src 'self' data: blob: ${backendImageSources(backendUrl)}`,
    `connect-src 'self' blob: data: ${backendConnectSources(backendUrl)}`,
    embed ? "frame-ancestors *" : "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
