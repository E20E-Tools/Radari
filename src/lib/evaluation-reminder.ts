export const DEFAULT_STALE_DAYS = 180;
export function validateStaleDays(value: number): boolean {
  return Number.isInteger(value) && value >= 30 && value <= 730;
}
export function reminderKey(userId: string, month: string): string {
  return `evaluation:${month}:${userId}`;
}
export function riyadhDate(now: Date): string {
  return new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10);
}
/** Saudi working week Sunday–Thursday, skipping listed public holidays (YYYY-MM-DD); mirrors the SQL job. */
export function firstWorkingDay(month: string, holidays: readonly string[] = []): string {
  const off = new Set(holidays);
  const day = new Date(`${month}-01T00:00:00Z`);
  const iso = () => day.toISOString().slice(0, 10);
  while ([5, 6].includes(day.getUTCDay()) || off.has(iso())) day.setUTCDate(day.getUTCDate() + 1);
  return iso();
}
export function isEvaluationStale(
  due: string | null,
  lastActivity: string | null,
  today: string,
  days = DEFAULT_STALE_DAYS,
): boolean {
  if (!validateStaleDays(days)) return false;
  if (due && due < today) return true;
  return (
    !!lastActivity &&
    Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastActivity}T00:00:00Z`) >= days * 86400000
  );
}
export interface ReminderPerson {
  id: string;
  role: "admin" | "editor" | "viewer";
  suspended: boolean;
  quadrants: string[];
}
export function resolveReminderRecipients(
  owner: string | null,
  quadrant: string,
  people: ReminderPerson[],
): string[] {
  const active = people.filter((p) => !p.suspended);
  if (owner) return active.some((p) => p.id === owner) ? [owner] : [];
  const editors = active.filter((p) => p.role === "editor" && p.quadrants.includes(quadrant));
  return [
    ...new Set(
      (editors.length ? editors : active.filter((p) => p.role === "admin")).map((p) => p.id),
    ),
  ].sort();
}
