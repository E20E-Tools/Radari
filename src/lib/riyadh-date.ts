/**
 * The organisation's calendar day (Asia/Riyadh, UTC+3 all year, no daylight saving) as YYYY-MM-DD.
 * The database computes "today" the same way (`now() AT TIME ZONE 'Asia/Riyadh'`), so screens,
 * jobs and SQL agree on what is overdue or due (review 2026-11-27 L6). Use it for business dates
 * only; daily hash salts and rate-limit windows stay on the UTC day on purpose.
 */
export const RIYADH_OFFSET_MS = 3 * 3_600_000;

export function riyadhToday(now: Date = new Date()): string {
  return new Date(now.getTime() + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
}
