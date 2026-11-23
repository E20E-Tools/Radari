import { historyDay } from "./history-date";
import type { RadarItem } from "./radar-types";

export interface HistoryPeriod {
  year: number;
  month: number | null;
  week: number | null;
}
const iso = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
export const monthDays = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

export function historyPeriodRange(period: HistoryPeriod, today: string) {
  const { year, month, week } = period;
  const startDay = month && week ? (week - 1) * 7 + 1 : 1;
  const endDay = month ? Math.min(week ? week * 7 : 31, monthDays(year, month)) : 31;
  return {
    start: iso(year, month ?? 1, startDay),
    end: [iso(year, month ?? 12, endDay), today].sort()[0] ?? today,
  };
}

export function historyWeeks(year: number, month: number, today: string) {
  return Array.from({ length: Math.ceil(monthDays(year, month) / 7) }, (_, i) => ({
    value: i + 1,
    start: i * 7 + 1,
    end: Math.min((i + 1) * 7, monthDays(year, month)),
  })).filter((week) => iso(year, month, week.start) <= today);
}

export function historyYears(items: RadarItem[], today: string) {
  const current = Number(today.slice(0, 4));
  const recorded = items.flatMap((item) =>
    item.history
      .map((entry) => historyDay(entry.date))
      .filter((d): d is string => d !== null)
      .map((d) => Number(d.slice(0, 4)))
      .filter((year) => year >= 1900 && year <= current),
  );
  const first = Math.min(current, ...recorded);
  return Array.from({ length: current - first + 1 }, (_, i) => current - i);
}
