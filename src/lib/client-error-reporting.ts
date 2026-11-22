const MAX_REPORTS_PER_PAGE = 10;
const sent = new Set<string>();

/**
 * Sends a browser error to the app's own monitoring endpoint. Capped per page load and deduped;
 * the server redacts, rate limits and marks it untrusted. Failures are ignored on purpose:
 * the original error still reaches the console and boundary UI.
 */
export function sendClientError(
  kind: "error" | "unhandledrejection" | "boundary",
  error: unknown,
): void {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  const message =
    error instanceof Response
      ? `Response ${error.status}`
      : error instanceof Error
        ? `${error.name}: ${error.message}`
        : typeof error === "string"
          ? error
          : "Non-error value thrown";
  const key = `${kind}|${message.slice(0, 200)}`;
  if (sent.has(key) || sent.size >= MAX_REPORTS_PER_PAGE) return;
  sent.add(key);
  const stack = error instanceof Error && error.stack ? error.stack.slice(0, 8000) : undefined;
  try {
    void fetch("/api/public/client-error", {
      method: "POST",
      keepalive: true,
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind,
        message: message.slice(0, 2000),
        ...(stack ? { stack } : {}),
        route: window.location.pathname.slice(0, 300),
      }),
    }).catch(() => undefined);
  } catch {
    // monitoring must never break the page
  }
}

let installed = false;
/** Global listeners for uncaught errors and unhandled rejections (client only, once). */
export function installGlobalErrorReporting(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => {
    if (e.error || e.message) sendClientError("error", e.error ?? e.message);
  });
  window.addEventListener("unhandledrejection", (e) =>
    sendClientError("unhandledrejection", e.reason),
  );
}

export function reportClientError(error: unknown, _context: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  sendClientError("boundary", error);
}
