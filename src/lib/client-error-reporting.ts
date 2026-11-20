type ReportOptions = {
  mechanism?: "manual" | "onerror" | "unhandledrejection" | "react_error_boundary";
  handled?: boolean;
  severity?: "error" | "warning" | "info";
};

type ClientEvents = {
  track?: (event: string, properties?: Record<string, unknown>) => string | null;
  captureException?: (
    error: unknown,
    context?: Record<string, unknown>,
    options?: ReportOptions,
  ) => void;
};

declare global {
  interface Window {
    __lovableEvents?: ClientEvents;
    __lovableReportRuntimeError?: (payload: {
      message: string;
      stack?: string;
      filename?: string;
    }) => void;
  }
}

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

export function reportClientError(error: unknown, context: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  sendClientError("boundary", error);
  window.__lovableEvents?.captureException?.(
    error,
    {
      source: "react_error_boundary",
      route: window.location.pathname,
      ...context,
    },
    {
      mechanism: "react_error_boundary",
      handled: false,
      severity: "error",
    },
  );
  // Prod React does not rethrow boundary-caught errors to window.onerror, so the
  // host preview's telemetry never sees them. Forward to the host reporting hook,
  // which is present only inside the editor preview.
  // Loaders and server fns commonly throw a raw Response; String(it) is the
  // opaque "[object Response]", so pull out the status and URL instead.
  const message =
    error instanceof Response
      ? `Response ${error.status}${error.url ? ` at ${error.url}` : ""}`
      : error instanceof Error
        ? error.message
        : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  window.__lovableReportRuntimeError?.({
    message,
    ...(stack !== undefined && { stack }),
    filename: window.location.pathname,
  });
}
