import { publicRecordStatus, type StatusDateMap } from "./item-status";
import { csvCell } from "./search";
import { neutralizeFormula } from "./item-field-rules";

/** One spreadsheet cell: arrays joined, objects as JSON, formulas neutralized. */
export function exportCell(value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(exportCell).join("; ");
  const s = typeof value === "object" ? JSON.stringify(value) : String(value);
  return neutralizeFormula(s).text;
}

/** Legacy Arabic fields (…Ar / …_ar) are never exported; the stored values are untouched. */
const isArabicKey = (k: string) => /(?:Ar|_ar)$/.test(k);
const withoutArabic = (v: unknown): unknown =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).filter(([k]) => !isArabicKey(k)))
    : v;

/** Full DB columns plus every top-level JSON item field, with no public allowlist. */
/** The "status" column shows the displayed status (item-status.ts); the raw "data" column is as stored minus legacy Arabic keys. */
export function fullCsv(rows: Record<string, unknown>[], dates?: StatusDateMap): string {
  const records = rows.map(({ data, ...columns }) => {
    const flat = {
      ...columns,
      ...(data && typeof data === "object" ? data : {}),
    } as Record<string, unknown>;
    return {
      ...(dates ? publicRecordStatus(flat, dates) : flat),
      data: withoutArabic(data),
    } as Record<string, unknown>;
  });
  const headers = [...new Set(records.flatMap(Object.keys))].filter((k) => !isArabicKey(k)).sort();
  return `\uFEFF${headers.map(csvCell).join(",")}\n${records.map((r) => headers.map((k) => csvCell(exportCell(r[k]))).join(",")).join("\n")}\n`;
}
