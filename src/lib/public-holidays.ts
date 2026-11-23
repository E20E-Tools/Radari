import type { PublicHoliday } from "./request-sla";

export interface HolidayGroup {
  name: string;
  days: PublicHoliday[];
}

const DAY = 86_400_000;
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** Groups consecutive days that share a name (one Eid = one row); input in any order. */
export function groupHolidays(holidays: readonly PublicHoliday[]): HolidayGroup[] {
  const sorted = [...holidays].sort((a, b) => a.day.localeCompare(b.day));
  const groups: HolidayGroup[] = [];
  for (const h of sorted) {
    const last = groups.at(-1);
    const prev = last?.days.at(-1);
    if (last && prev && last.name === h.name && dayMs(h.day) - dayMs(prev.day) === DAY) {
      last.days.push(h);
    } else {
      groups.push({ name: h.name, days: [h] });
    }
  }
  return groups;
}

/** Days ahead the calendar should reach; the next year's dates are announced well before. */
export const HOLIDAY_HORIZON_DAYS = 180;

/**
 * Whether the calendar reaches far enough ahead. `lastDay` is the latest listed date (or null);
 * `short` is true when nothing is listed beyond today plus the horizon.
 */
export function holidayCoverage(
  holidays: readonly PublicHoliday[],
  today: string,
  horizon = HOLIDAY_HORIZON_DAYS,
): { lastDay: string | null; short: boolean } {
  const lastDay = holidays.reduce<string | null>((m, h) => (!m || h.day > m ? h.day : m), null);
  const limit = new Date(dayMs(today) + horizon * DAY).toISOString().slice(0, 10);
  return { lastDay, short: !lastDay || lastDay < limit };
}

const CSV_HEADER = "date,name";
const csvCell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

/** CSV with a date,name header; names starting with a formula character are prefixed with '. */
export function holidaysToCsv(holidays: readonly PublicHoliday[]): string {
  const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
  return (
    [CSV_HEADER, ...holidays.map((h) => `${h.day},${csvCell(safe(h.name))}`)].join("\n") + "\n"
  );
}

export interface HolidayCsvResult {
  rows: PublicHoliday[];
  /** 1-based line numbers that were not a valid date,name row (header and blank lines excluded). */
  invalid: number[];
}

/** Reads date,name rows (header optional, quotes allowed); later rows win for the same date. */
export function parseHolidayCsv(text: string): HolidayCsvResult {
  const byDay = new Map<string, PublicHoliday>();
  const invalid: number[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || (i === 0 && line.toLowerCase().replaceAll(" ", "") === CSV_HEADER)) return;
    const m = /^(\d{4}-\d{2}-\d{2})\s*,\s*(?:"((?:[^"]|"")*)"|(.*))$/.exec(line);
    const day = m?.[1];
    const name = (m?.[2]?.replaceAll('""', '"') ?? m?.[3] ?? "")
      .trim()
      .replace(/^'(?=[=+\-@])/, "");
    const valid =
      !!day &&
      !Number.isNaN(dayMs(day)) &&
      new Date(dayMs(day)).toISOString().slice(0, 10) === day &&
      name.length > 0 &&
      name.length <= 80;
    if (!valid) invalid.push(i + 1);
    else byDay.set(day!, { day: day!, name });
  });
  return { rows: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)), invalid };
}

/**
 * Listed holidays (Friday/Saturday excluded, they are off anyway) between a stage start and its
 * due date, grouped by name, for "moved by N days for Eid al-Fitr" notes.
 */
export function holidaysWithin(
  holidays: readonly PublicHoliday[],
  from: string | number | Date,
  to: string | number | Date,
): HolidayGroup[] {
  const riyadh = (v: string | number | Date) =>
    new Date(new Date(v).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
  const a = riyadh(from);
  const b = riyadh(to);
  const days = holidays.filter((h) => {
    if (h.day <= a || h.day > b) return false;
    const wd = new Date(dayMs(h.day)).getUTCDay();
    return wd !== 5 && wd !== 6;
  });
  return groupHolidays(days);
}
