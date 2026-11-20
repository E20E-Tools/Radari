const SAFE_CODE = /^[A-Za-z0-9_.-]{1,40}$/;

/** Pulls only a short, safe provider error code from a JSON error body; never free text. */
export function providerErrorCode(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: { code?: unknown; type?: unknown } };
    for (const v of [j?.error?.code, j?.error?.type]) {
      const s = typeof v === "number" ? String(v) : v;
      if (typeof s === "string" && SAFE_CODE.test(s)) return s;
    }
  } catch {
    /* not JSON */
  }
  return "";
}

/** Usage-log code for a failed HTTP response: `http_<status>` plus an optional safe provider code. */
export function httpErrorLogCode(status: number, body: string): string {
  const code = providerErrorCode(body);
  return `http_${status}${code ? `:${code}` : ""}`;
}

/** Usage-log code for an in-stream error event: only a safe code, else `stream_error`. */
export function streamErrorLogCode(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { code?: unknown; type?: unknown };
    for (const v of [e.code, e.type]) {
      const s = typeof v === "number" ? String(v) : v;
      if (typeof s === "string" && SAFE_CODE.test(s)) return s;
    }
  }
  return "stream_error";
}
