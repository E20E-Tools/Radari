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
