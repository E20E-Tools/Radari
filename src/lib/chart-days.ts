/**
 * Every day of a range as a series, with 0 for days that have no data, oldest first.
 * Charts drawn from "days that had events" alone stretch one busy day across the whole width.
 */
export function fillDays(
  daily: { day: string; count: number }[],
  days: number,
  today: Date = new Date(),
): { day: string; count: number }[] {
  const byDay = new Map(daily.map((d) => [d.day.slice(0, 10), d.count]));
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const n = Math.max(1, Math.min(366, Math.round(days)));
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, count: byDay.get(day) ?? 0 };
  });
}
