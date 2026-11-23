/**
 * Movement-history dates come in two shapes: month-only `YYYY-MM` (the original import) and
 * `YYYY-MM-DD` (every move recorded since). Readers that need a day use the first of the month
 * for month-only dates, so old entries are never silently dropped.
 */
export function historyDay(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec((value ?? "").trim());
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3] ?? "01"}`;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day ? day : null;
}
