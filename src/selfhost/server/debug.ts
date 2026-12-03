/**
 * Tech Radar self-hosted: optional error log for diagnosis. With SELFHOST_LOG_ERRORS=1 every
 * query, auth or storage result that carries an error is printed (whatever its HTTP status),
 * without values or tokens.
 */
export function logFailure(area: string, label: string, result: unknown) {
  if (process.env["SELFHOST_LOG_ERRORS"] !== "1") return;
  const r = result as {
    error?: { message?: string; code?: string } | string | null;
    status?: number;
  } | null;
  const e = r?.error;
  if (!e) return;
  const msg = typeof e === "string" ? e : `${e.code ?? ""} ${e.message ?? ""}`.trim();
  console.warn(`[selfhost:${area}] ${label} -> ${r?.status ?? "?"} ${msg}`);
}
