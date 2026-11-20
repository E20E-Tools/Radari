/** Request-local CSP tokens: never reuse one across responses or cache HTML. */
export function createPageNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** Lovable editor origins allowed to frame the editor-only preview hosts. */
export const PREVIEW_FRAME_ANCESTORS = "https://lovable.dev https://*.lovable.dev";

/**
 * Editor preview hosts only (never the published or custom domains): the Lovable editor shows them
 * inside a frame, so they may be framed by the editor origins and nothing else.
 */
export function isEditorPreviewHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    /^id-preview--[a-z0-9-]+\.lovable\.app$/.test(h) || /^[a-z0-9-]+\.lovableproject\.com$/.test(h)
  );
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

export function pageCsp(
  nonce: string,
  embed = false,
  previewFrame = false,
  backendUrl: string | undefined = configuredBackendUrl(),
): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) throw new Error("Invalid CSP nonce");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' blob: data: ${backendConnectSources(backendUrl)}`,
    embed
      ? "frame-ancestors *"
      : previewFrame
        ? `frame-ancestors 'self' ${PREVIEW_FRAME_ANCESTORS}`
        : "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
