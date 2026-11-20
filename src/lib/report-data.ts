import type { Category, RadarItem } from "./radar-types";
import { RINGS } from "./radar-types";
import { REPORT_FIELDS, inReportDateRange, type ReportField } from "./report-filters";

export const REPORT_PARTS = ["radar", "technologies", "summary", "timeline", "activity"] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];
export type ReportTable = { name: string; headers: string[]; rows: (string | number)[][] };
export interface ReportActivity {
  created_at: string;
  email: string | null;
  action: string;
  target: string | null;
  details: string | null;
  source?: string;
  outcome?: string;
  trusted?: boolean;
  tx_id?: number | null;
}

export function reportTables(
  parts: ReportPart[],
  items: RadarItem[],
  categories: Category[],
  activity: ReportActivity[],
  options: { fields?: ReportField[]; historyFrom?: string; historyTo?: string } = {},
): ReportTable[] {
  const label = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  const tables: ReportTable[] = [];
  if (parts.includes("radar"))
    tables.push({
      name: "Radar locations",
      headers: ["Technology", "Quadrant", "Ring", "X (manual)", "Y (manual)"],
      rows: items.map((i) => [
        i.name,
        label(i.quadrant),
        i.ring,
        i.pos?.x ?? "Auto",
        i.pos?.y ?? "Auto",
      ]),
    });
  if (parts.includes("technologies"))
    tables.push({
      name: "Technologies",
      headers: REPORT_FIELDS.filter(([key]) => !options.fields || options.fields.includes(key)).map(
        ([, title]) => title,
      ),
      rows: items.map((item) =>
        REPORT_FIELDS.filter(([key]) => !options.fields || options.fields.includes(key)).map(
          ([key]) =>
            key === "quadrant"
              ? label(item.quadrant)
              : key === "tags"
                ? item.tags.join(", ")
                : String(item[key] ?? ""),
        ),
      ),
    });
  if (parts.includes("summary"))
    tables.push({
      name: "Quadrant summary",
      headers: ["Quadrant", ...RINGS, "Total"],
      rows: categories.map((c) => [
        c.name,
        ...RINGS.map((r) => items.filter((i) => i.quadrant === c.id && i.ring === r).length),
        items.filter((i) => i.quadrant === c.id).length,
      ]),
    });
  if (parts.includes("timeline"))
    tables.push({
      name: "History",
      headers: ["Date", "Technology", "Quadrant", "Ring", "Note"],
      rows: items
        .flatMap((i) =>
          i.history
            .filter(
              (h) =>
                (!options.historyFrom && !options.historyTo) ||
                inReportDateRange(h.date, options.historyFrom ?? "", options.historyTo ?? ""),
            )
            .map((h) => [h.date, i.name, label(i.quadrant), h.ring, h.note]),
        )
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    });
  if (parts.includes("activity"))
    tables.push({
      name: "Admin activity",
      headers: [
        "Time",
        "User",
        "Action",
        "Target",
        "Details",
        "Source",
        "Outcome",
        "Trusted",
        "Correlation",
      ],
      rows: activity.map((r) => [
        r.created_at,
        r.email ?? "",
        r.action,
        r.target ?? "",
        r.details ?? "",
        r.source ?? "",
        r.outcome ?? "",
        r.trusted === undefined ? "" : String(r.trusted),
        r.tx_id ?? "",
      ]),
    });
  return tables;
}
